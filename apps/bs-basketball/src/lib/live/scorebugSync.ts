/**
 * Court Cam scorebug sync — what the in-3D scorebug (public/court-cam/index.html)
 * should read for the viewer's current spot in the game.
 *
 * The sim only learns the score from the possessions it animates, so a jump
 * ("Skip to final →", "Next quarter ⏭", Max speed) used to leave the bug on
 * whatever it last pictured: 0–0 when the viewer skipped before the first
 * possession, while the clock (the one thing that was mirrored) read 4th 0:00.
 * The viewer now sends the score with the clock whenever the sim is between
 * possessions (components/live/LiveSim3D.tsx).
 *
 * Pure, relative imports only (tests/unit/hoops-scorebugSync.test.ts).
 */
import type { LiveEvent } from './playByPlay';

export interface ScorebugState {
  /** 1–4, 5+ = overtime */
  quarter: number;
  /** Seconds left in the period */
  clock: number;
  home: number;
  away: number;
  /** The viewer is at the final: the bug reads FINAL instead of a period and clock. */
  final: boolean;
}

export type ScorebugMessage =
  | { type: 'bsh:clock'; clock: number; quarter: number; final: boolean }
  | { type: 'bsh:score'; home: number; away: number };

type BugEvent = Pick<LiveEvent, 'quarter' | 'clock' | 'home' | 'away' | 'possIdx'>;

/** "8:42" → 522 */
export function clockSeconds(clock: string): number {
  const [m, s] = clock.split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
}

/**
 * The scorebug for a viewer that has revealed `cursor` events. Null before tip-off (the sim's setup covers that).
 *
 * Period and clock are the last revealed event's, the same as the viewer header. The score is the one at the END of
 * the possession that event belongs to: Court Cam plays a whole possession (putback, free throws) before the viewer
 * flashes through the rest of its events, so the bug already shows that score and must not run backwards. After a jump
 * the cursor sits on a period marker, or on the final, where the two are the same number.
 */
export function scorebugAt(events: readonly BugEvent[], cursor: number): ScorebugState | null {
  const shown = Math.min(cursor, events.length);
  if (shown <= 0) return null;
  const e = events[shown - 1];
  let end = e;
  if (e.possIdx != null) for (let i = shown; i < events.length && events[i].possIdx === e.possIdx; i++) end = events[i];
  return { quarter: e.quarter, clock: clockSeconds(e.clock), home: end.home, away: end.away, final: shown >= events.length };
}

/** The postMessage pair that puts `s` on the sim's scorebug. */
export function scorebugMessages(s: ScorebugState): ScorebugMessage[] {
  return [
    { type: 'bsh:clock', clock: s.clock, quarter: s.quarter, final: s.final },
    { type: 'bsh:score', home: s.home, away: s.away },
  ];
}

/** Stable key for a state (effects re-send only when it changes). */
export function scorebugKey(s: ScorebugState | null): string {
  return s ? `${s.quarter}:${s.clock}:${s.home}:${s.away}:${s.final ? 'F' : ''}` : '';
}
