/**
 * Team Spotlight: the highlights of the viewer's game.
 *
 * A finished game keeps its scoring log, not its play-by-play. But a score's
 * line says what the play was ("J. Sayin 34 yd pass to C. Tate", "27-yard
 * field goal"), and a score ends at a known spot (the goal line, the
 * uprights), so the snap can be worked back from it: a 34-yard touchdown was
 * snapped at the 34, a 27-yard field goal from the 10.
 *
 * This rebuilds that snap as a PlayEvent, which the 3D sim the live games use
 * already knows how to run. It is a re-enactment: who scored, how and from
 * where are the game's; the route and the blocking are the sim's. The same
 * approach as BS Football's show (src/lib/spotlight/showClip.ts).
 *
 * Pure and client-safe. Drawn by the player only: no part of the episode that
 * is sent to the writer.
 */
import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import type { ScoringPlay } from '@bs/sport-football/types';

export interface ShowClip {
  /** 1-based place in the game's scoring. */
  n: number;
  /** The viewer's program scored it. */
  ours: boolean;
  kind: 'td' | 'fg';
  quarter: number;
  /** The scoring line, cleaned for the screen. */
  caption: string;
  /** The score once it counted: [away, home]. */
  score: [number, number];
  /** How much it belongs in a short reel. */
  weight: number;
  event: PlayEvent;
}

/** The most replays one episode shows. */
export const MAX_CLIPS = 5;
/** About how long one replay runs on the show: the line-up, the play and the celebration. A kick is nearer four seconds, a long touchdown nearer nine. */
export const CLIP_SECONDS = 7;

/** Scores with nothing to work back from, or that the sim has no picture for (returns, defensive scores). */
const NO_SNAP = /intercept|pick[- ]?six|fumble|block|safety|punt|onside|muff/i;
const KICK_RETURN = /kick(off)? return/i;
const RUSH = /\byd rush\b|-yard rush|\bruns? it in\b|punches it in|crosses the goal line|stretches across|pylon|\bscrambl/i;
const PASS = /\bpass\b|\bhits\b|\bhauls in\b|\bgrab\b|\bthrow\b|\bfires\b|\bfinds\b| to [A-Z]\. /;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function kindOf(p: ScoringPlay): 'td' | 'fg' | null {
  if (/safety/i.test(p.description)) return null;
  if (/field goal/i.test(p.description)) return 'fg';
  return /touchdown|\byd (pass|rush)\b|XP/i.test(p.description) || p.points >= 6 ? 'td' : null;
}

/** How far the score was from, when its line says. */
function yardsIn(desc: string): number | null {
  const m = /(\d{1,3})[- ]?(?:yd|yard)/i.exec(desc);
  return m ? Number(m[1]) : null;
}

const captionOf = (desc: string) => desc
  .replace(/\s*\((?:XP|2-pt|two-point)[^)]*\)/gi, '')
  .replace(/[^\p{L}\p{N}\s.,'-]/gu, '')
  .replace(/^\s*touchdown[\s.,]*/i, '')
  .replace(/\s+/g, ' ').trim();

/**
 * Score `n` (1-based) of a game as the play the sim should run, or null when
 * it can't be pictured. Scores on the event are the engines' convention: the
 * score once the play's own points are on the board (the extra point is a
 * separate play, so a touchdown is +6).
 */
export function clipEventOf(plays: ScoringPlay[], n: number, homeId: string): PlayEvent | null {
  const p = plays[n - 1];
  const kind = p && kindOf(p);
  if (!p || !kind) return null;
  const returned = KICK_RETURN.test(p.description);
  if (!returned && NO_SNAP.test(p.description)) return null;
  const scorer: 'home' | 'away' = p.teamId === homeId ? 'home' : 'away';
  const before = plays[n - 2]?.score ?? [0, 0];
  const pre = { home: before[1], away: before[0] };
  const yards = yardsIn(p.description);
  const base = { id: n, description: p.description, quarter: p.quarter, timeStr: p.timeLeft ?? '7:30', isScoring: true };

  // A kickoff taken back: the kicking team has the ball on the event, and the engines credit the points after it.
  if (returned) {
    return { ...base, type: 'kickoff', possession: scorer === 'home' ? 'away' : 'home', fieldPos: 35, down: 1, yardsToGo: 10, yardsGained: 100, homeScore: pre.home, awayScore: pre.away };
  }
  const post = (pts: number) => ({ homeScore: pre.home + (scorer === 'home' ? pts : 0), awayScore: pre.away + (scorer === 'away' ? pts : 0) });

  if (kind === 'fg') {
    // The kick is 17 yards longer than the line of scrimmage (10 of end zone, 7 back to the hold).
    const toGoal = clamp((yards ?? 37) - 17, 1, 60);
    return { ...base, type: 'field_goal_good', possession: scorer, fieldPos: 100 - toGoal, down: 4, yardsToGo: Math.min(4, toGoal), yardsGained: 0, ...post(3) };
  }

  const rush = RUSH.test(p.description) || (!PASS.test(p.description) && (yards ?? 0) < 10);
  // No distance in the line ("crosses the goal line!"): a short one.
  const toGoal = clamp(yards ?? (rush ? 3 : 12), 1, 99);
  return { ...base, type: rush ? 'run' : 'pass_complete', possession: scorer, fieldPos: 100 - toGoal, down: 1, yardsToGo: Math.min(10, toGoal), yardsGained: toGoal, ...post(6) };
}

/** Every score of the game that can be replayed, in game order, each weighed for the reel. */
export function gameClips(plays: ScoringPlay[], homeId: string, me: string): ShowClip[] {
  // The score that put the winner ahead for good.
  let decider = -1, lead = 0;
  plays.forEach((p, i) => { const now = Math.sign(p.score[1] - p.score[0]); if (now !== lead) { lead = now; decider = now === 0 ? -1 : i; } });
  const clips: ShowClip[] = [];
  plays.forEach((p, i) => {
    const event = clipEventOf(plays, i + 1, homeId);
    const kind = kindOf(p);
    if (!event || !kind) return;
    const ours = p.teamId === me;
    // The viewer's touchdowns first, then the score that decided it, then long ones.
    const weight = (ours ? 3 : 0) + (kind === 'td' ? 2.5 : 0) + Math.min(2, (yardsIn(p.description) ?? 0) / 30) + (i === decider ? 2 : 0);
    clips.push({ n: i + 1, ours, kind, quarter: p.quarter, caption: captionOf(p.description), score: [p.score[0], p.score[1]], weight, event });
  });
  return clips;
}

/** The `count` replays most worth showing, in the order they happened. */
export function pickClips(clips: ShowClip[], count: number): ShowClip[] {
  const n = Math.max(0, Math.min(MAX_CLIPS, Math.floor(count)));
  return [...clips].sort((a, b) => b.weight - a.weight || a.n - b.n).slice(0, n).sort((a, b) => a.n - b.n);
}
