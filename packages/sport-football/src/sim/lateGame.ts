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
