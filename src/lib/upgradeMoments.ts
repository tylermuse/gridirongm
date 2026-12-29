/**
 * The Premium offer at a high point: a title, a playoff berth, a finished
 * season. Until this, every in-app prompt to upgrade sat at a moment of
 * frustration (out of points, a locked button), and a player who never
 * scouted could play for months without seeing one.
 *
 * Rules, so it stays a nice moment and not a nag:
 *  - it waits for the celebration (the moment cards) to finish;
 *  - each trigger shows once per season;
 *  - at most one of these every COOLDOWN_DAYS on a device;
 *  - never on the game page, and never for Premium players (UpgradeOffer
 *    closes itself for them).
 *
 * Guests get a free account offer instead of the Premium one (2026-12-29).
 * They were 73% of the first 335 shows, none of which got a click: the offer
 * asked them to make an account and pay in the same breath. See highPointOffer.
 */
import type { PaywallSource } from '@bs/core/analytics/paywall';
import { MAX_DISMISSALS, type GuestBackupState } from '@bs/core/guest-backup';
import type { MomentCard } from './engine/momentQueue';

export type HighPoint = 'moment_champion' | 'moment_clinch' | 'season_complete';

export const COOLDOWN_DAYS = 7;
const KEY = 'bs_offer_moments';
const DAY_MS = 86_400_000;

type Seen = { last: number; keys: string[] };

/** The high point in a finished run of moment cards, biggest first. Replays don't count. */
export function highPointInRun(cards: MomentCard[]): { source: HighPoint; season: number } | null {
  const moments = cards.flatMap(c => (c.type === 'moment' ? [c.moment] : c.moments)).filter(m => !m.replay);
  const champion = moments.find(m => m.kind === 'champion');
  if (champion) return { source: 'moment_champion', season: champion.season };
  const clinch = moments.find(m => m.kind === 'clinch');
  if (clinch) return { source: 'moment_clinch', season: clinch.season };
  return null;
}

/**
 * What a free player is offered at a high point: Premium when signed in, a
 * free account when not, or nothing.
 *
 * Nothing for a guest at season end, because the season sign-up test
 * (seasonSignup.ts) already asks them then and a second ask would skew it.
 * Nothing for a guest who said "Not now" to an account in the last week or too
 * many times, or whose device has had an account before.
 */
export function highPointOffer(
  source: HighPoint,
  signedIn: boolean,
  guest: Pick<GuestBackupState, 'everSignedIn' | 'dismissals' | 'snoozeUntil'>,
  now: number = Date.now(),
): 'premium' | 'account' | null {
  if (signedIn) return 'premium';
  if (source === 'season_complete') return null;
  if (guest.everSignedIn || guest.dismissals >= MAX_DISMISSALS || now < guest.snoozeUntil) return null;
  return 'account';
}

type SeasonState = { season: number; userTeamId?: string | null; schedule?: unknown[] };

/** A season rolled over under the same team (not a league being created or loaded). */
export function seasonCompleted(prev: SeasonState, next: SeasonState): boolean {
  return !!prev.userTeamId && prev.userTeamId === next.userTeamId && !!prev.schedule?.length && next.season === prev.season + 1;
}

/** Whether this trigger may show now, given what this device has already seen. */
export function mayShow(seen: Seen | null, key: string, now: number): boolean {
  if (!seen) return true;
  if (seen.keys.includes(key)) return false;
  return now - seen.last >= COOLDOWN_DAYS * DAY_MS;
}

function readSeen(): Seen | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Seen> | null;
    return raw && typeof raw.last === 'number' && Array.isArray(raw.keys) ? { last: raw.last, keys: raw.keys } : null;
  } catch { return null; }
}

/**
 * Claim the slot for this trigger: true when the offer should open. Records it
 * so the same trigger, and anything else inside the cooldown, stays quiet.
 */
export function claimHighPoint(source: HighPoint, season: number, now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  if (/^\/game\//.test(window.location.pathname)) return false;
  const key = `${source}:${season}`;
  const seen = readSeen();
  if (!mayShow(seen, key, now)) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ last: now, keys: [...(seen?.keys ?? []), key].slice(-30) }));
  } catch { /* private mode: show it, it just may show again */ }
  return true;
}

export const HIGH_POINT_SOURCES: readonly PaywallSource[] = ['moment_champion', 'moment_clinch', 'season_complete'];
