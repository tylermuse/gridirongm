/**
 * Late-game play calling for an offense with no call from the user (the CPU, or the user's team on autoplay).
 *
 * Tyler 12/8: "1 minute left, down 7 or 3, and they run the ball from their own 25 instead of passing." A trailing
 * offense in the last two minutes is in its two-minute drill: it throws to gain yards and get out of bounds, whatever
 * timeouts it has left. Both engines (playByPlay.ts for simmed/watched games, liveCoachEngine.ts for games the user
 * coaches) read the same numbers here, so they can't drift apart again.
 */

export interface LateGameSituation {
  quarter: number;
  /** Seconds left in the quarter at the snap. */
  timeSecs: number;
  overtime?: boolean;
  /** Offense's score minus the defense's: < 0 = trailing. */
  scoreDiff: number;
  /** Yards from the offense's own goal line (0–100). */
  fieldPos: number;
}

/**
 * The most often a trailing offense may run late in the fourth quarter, or null when the clock doesn't change the
 * call. Callers cap their own run chance with it (Math.min) and keep their down-and-distance logic otherwise.
 *  - last 2:00, trailing: two-minute drill — 5% runs (a draw to keep the defense honest), except at the goal line,
 *    where a run is a real scoring play.
 *  - 2:00–5:00, trailing by 7+: 15%; trailing by 1–6: 30% (the comeback is pass-heavy but not desperate yet).
 */
export function lateGameMaxRunChance(s: LateGameSituation): number | null {
  if (s.quarter < 4 || s.overtime || s.scoreDiff >= 0) return null;
  const toGoal = 100 - s.fieldPos;
  if (s.timeSecs <= 120) return toGoal <= 3 ? 0.40 : 0.05;
  if (s.timeSecs <= 300) return s.scoreDiff <= -7 ? 0.15 : 0.30;
  return null;
}

/** In the two-minute drill (trailing, last 2:00 of the game) — no designed QB runs, which keep the clock running. */
export function inTwoMinuteDrill(s: LateGameSituation): boolean {
  return s.quarter >= 4 && !s.overtime && s.scoreDiff < 0 && s.timeSecs <= 120;
}

/**
 * Share of passes that go deep. More of them when time is short and the field is long — a field-goal team still
 * needs chunks, but the drill is mostly sideline throws.
 */
export function lateGameDeepShare(s: LateGameSituation, base: number): number {
  if (!inTwoMinuteDrill(s)) return base;
  const toGoal = 100 - s.fieldPos;
  if (toGoal <= 20) return Math.min(base, 0.15);
  return s.timeSecs <= 40 && toGoal > 40 ? 0.50 : Math.max(base, 0.35);
}

/** A Hail Mary is thrown from this far out (yards to the goal line). Closer in it is an ordinary throw to the end
 *  zone; farther out the ball can't get there. */
export const HAIL_MARY_MIN_TO_GOAL = 30;
export const HAIL_MARY_MAX_TO_GOAL = 60;
/** Seconds left at the snap for it to be the last play of the half: no throw leaves time for another. */
export const HAIL_MARY_MAX_SECS = 8;

/**
 * Whether the offense heaves one to the end zone: the final play of the second or fourth quarter, too far out to
 * throw a normal pass or (for the caller, who checks first) to kick.
 *  - end of the first half: any score, there is nothing to lose;
 *  - end of the game: only when a touchdown ties or wins it (down 1 to 8). Tied games go to overtime and a team
 *    that is ahead kneels.
 */
export function isHailMarySituation(s: LateGameSituation): boolean {
  if (s.overtime || s.timeSecs <= 0 || s.timeSecs > HAIL_MARY_MAX_SECS) return false;
  const toGoal = 100 - s.fieldPos;
  if (toGoal < HAIL_MARY_MIN_TO_GOAL || toGoal > HAIL_MARY_MAX_TO_GOAL) return false;
  if (s.quarter === 2) return true;
  return s.quarter === 4 && s.scoreDiff < 0 && s.scoreDiff >= -8;
}

/**
 * How a Hail Mary comes down. It is rarely caught: about 3% to 9% for a touchdown depending on the quarterback's arm
 * and how far he has to throw it (NFL Hail Marys land somewhere under one in ten), about one in eight is picked off,
 * and the rest fall incomplete.
 */
export function hailMaryOdds(qbThrowing: number, toGoal: number): { touchdown: number; interception: number } {
  const arm = (qbThrowing - 70) / 100 * 0.08;
  const distance = (HAIL_MARY_MAX_TO_GOAL - toGoal) / (HAIL_MARY_MAX_TO_GOAL - HAIL_MARY_MIN_TO_GOAL) * 0.03;
  return { touchdown: Math.min(0.09, Math.max(0.03, 0.04 + arm + distance)), interception: 0.12 };
}
