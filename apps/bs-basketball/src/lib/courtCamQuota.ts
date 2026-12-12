/**
 * Weekly free Court Cam allowance — an A/B test, started 2026-12-12.
 *
 * Why: Court Cam (the live 3D game view) has been Premium-only, so free players never see the feature that sells
 * Premium. BS Football's Google traffic started converting once its 3D sim was free with a weekly cap
 * (src/lib/sim3dQuota.ts at the repo root, merged Nov 28 as PR #763). This tests the same idea on Hoops.
 *
 * How it works (client only — this is a conversion test, not a security boundary):
 * - A free device is put once, at random, in arm 'cap' (3 free Court Cam games a week) or 'control' (Court Cam stays
 *   Premium-only, as before). Note the control differs from Football's, whose control was unlimited free 3D.
 * - A game counts against the week once a quarter ends while Court Cam has been playing it. A game that only opens
 *   with Court Cam on doesn't burn the allowance. Re-opening a counted game is free.
 * - Never a mid-game cut-off: the check runs when a game opens. A game already counted, or opened with allowance
 *   left, plays out in Court Cam to the final buzzer.
 * - Weeks run Monday 00:00 to Sunday 23:59 in the browser's local time.
 *
 * Results: compare arms on court_cam_* events and subscriptions (cap_arm is on every event).
 * Set COURT_CAM_CAP_TEST to false to stop enrolling; devices already enrolled keep their arm so the read stays clean.
 * Set COURT_CAM_CAP_ENFORCE to false to make Court Cam Premium-only again for everyone without losing the arm labels.
 */
export const COURT_CAM_CAP_TEST = true;
export const COURT_CAM_CAP_ENFORCE = true;
export const COURT_CAM_WEEKLY_FREE_GAMES = 3;

const ARM_KEY = 'bsbb.courtCamCap.arm';
const WEEK_KEY = 'bsbb.courtCamCap.week';   // JSON { week: 'YYYY-MM-DD' (Monday), games: string[] }

export type CourtCamCapArm = 'cap' | 'control';

/** This device's test arm, assigning one if it's eligible; null = not in the test. Client only. */
export function courtCamCapArm(): CourtCamCapArm | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(ARM_KEY);
    if (saved === 'cap' || saved === 'control') return saved;
    if (!COURT_CAM_CAP_TEST) return null;
    const arm: CourtCamCapArm = Math.random() < 0.5 ? 'cap' : 'control';
    window.localStorage.setItem(ARM_KEY, arm);
    return arm;
  } catch { return null; }
}

/** Monday of the current local week, as YYYY-MM-DD. */
export function currentWeekKey(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Game ids counted against this week's allowance. Client only. */
export function countedGamesThisWeek(now: Date = new Date()): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(WEEK_KEY) || 'null') as { week?: string; games?: unknown } | null;
    if (!raw || raw.week !== currentWeekKey(now) || !Array.isArray(raw.games)) return [];
    return raw.games.filter((g): g is string => typeof g === 'string');
  } catch { return []; }
}

/** Count a game against this week. Idempotent per game id. Returns the week's count after the call. Client only. */
export function countGame(gameId: string, now: Date = new Date()): number {
  const games = countedGamesThisWeek(now);
  if (games.includes(gameId)) return games.length;
  const next = [...games, gameId];
  try { window.localStorage.setItem(WEEK_KEY, JSON.stringify({ week: currentWeekKey(now), games: next })); } catch { /* storage blocked */ }
  return next.length;
}

export interface CourtCamQuotaState {
  /** The weekly allowance applies to this device (cap arm, free, enforcement on). */
  capped: boolean;
  /** Games already counted this week. */
  used: number;
  /** Free Court Cam games left this week, never negative. */
  left: number;
  /** This game was already counted this week, so it stays watchable in Court Cam. */
  thisGameCounted: boolean;
  /** Court Cam is usable for this game. */
  allowed: boolean;
  /** Capped and out of games, and this game wasn't already counted. */
  blocked: boolean;
}

/** The allowance as it stands when a game opens. Pure apart from reading storage; client only. */
export function readCourtCamQuota(opts: { gameId: string; isPremium: boolean; arm: CourtCamCapArm | null }): CourtCamQuotaState {
  const capped = COURT_CAM_CAP_ENFORCE && opts.arm === 'cap' && !opts.isPremium;
  const games = countedGamesThisWeek();
  const used = games.length;
  const thisGameCounted = games.includes(opts.gameId);
  const left = Math.max(0, COURT_CAM_WEEKLY_FREE_GAMES - used);
  const blocked = capped && left === 0 && !thisGameCounted;
  return { capped, used, left, thisGameCounted, allowed: opts.isPremium || (capped && !blocked), blocked };
}
