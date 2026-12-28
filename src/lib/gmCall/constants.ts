/**
 * Tunable numbers for GM calls, in one place (spec §5.2).
 */

/** Verdict bands on offeredValue / receivedValue, from the AI team's side.
 *  accept matches the trade engine's own 0.95 accept rule. */
export const VERDICT_BANDS = { accept: 0.95, close: 0.85, far: 0.6 } as const;

/** Patience lost per offer by verdict. */
export const PATIENCE_COST = { far: 1, insulting: 2 } as const;

/** At or below this many points of patience left, the tool says 'thin'. */
export const PATIENCE_THIN_AT = 1;

/** Off-topic turns allowed per call. The GM steers back after the first and
 *  hangs up on the second (Tyler, 2026-12-05: "have it hang up if the player
 *  is taking things off topic"). Counted by the client, so the call ends even
 *  if the model ignores the prompt rule. */
export const OFF_TOPIC_STRIKE_LIMIT = 2;

/** A user turn this short ("yeah", "hmm, okay") is never counted as off topic. */
export const OFF_TOPIC_MIN_WORDS = 5;

/**
 * How a position is said out loud. The GM reads its notes aloud, so nothing it
 * is given may hold an abbreviation: Tyler heard it say "R B" on a call
 * (2026-12-28).
 */
const SPOKEN_POSITIONS: Record<string, string> = {
  QB: 'quarterback', RB: 'running back', WR: 'wide receiver', TE: 'tight end', OL: 'offensive lineman',
  DL: 'defensive lineman', LB: 'linebacker', CB: 'cornerback', S: 'safety', K: 'kicker', P: 'punter',
  // Sub-positions, in case one ever reaches the GM.
  LT: 'left tackle', RT: 'right tackle', LG: 'left guard', RG: 'right guard', C: 'center', DE: 'defensive end',
  DT: 'defensive tackle', NT: 'nose tackle', MLB: 'middle linebacker', OLB: 'outside linebacker', FS: 'free safety', SS: 'strong safety',
};
export const spokenPosition = (code: string): string => SPOKEN_POSITIONS[code] ?? code;

/** Playback rate for the GM's voice on the Realtime API (audio.output.speed, 0.25 to 1.5).
 *  1.0 sounded slow to Tyler on a call (2026-12-28). The prompt also asks for a quick pace. */
export const GM_VOICE_SPEED = 1.1;
/** Speeds the admin test page offers, to pick one by ear. */
export const GM_VOICE_SPEEDS = [1, 1.1, 1.2, 1.3] as const;

/** Voices the Realtime API offers (checked 2026-12-05). */
export const GM_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'] as const;
export type GmVoice = (typeof GM_VOICES)[number];
