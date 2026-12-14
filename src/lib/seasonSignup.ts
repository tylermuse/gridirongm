/**
 * Season-end sign-up test (from 2026-12-13): a guest who finishes a season gets
 * either a centered modal ('modal') or today's slim banner ('banner').
 *
 * Finished a season → signed up is the funnel's biggest leak (about 1,056 → 122
 * devices, Dec 3–13), and the banner, framed as backing up a save and hidden on
 * /game/*, gets a click on about 6% of shows. The modal pitches the account as
 * keeping the dynasty and playing it on any device (save slots follow the
 * account since #849), with the guest's own season on it.
 *
 * Assignment works like sim3dCapArm(): a localStorage arm, 50/50, set once.
 * Only guests (never signed in on this device) are enrolled, at their first
 * season_completed after this shipped. SEASON_SIGNUP_TEST = false stops new
 * enrolments; devices already in keep their arm.
 *
 * No React, so it can be unit tested and called from the store.
 */

import { readGuestBackupState } from './guestBackup';

/** Set to false to stop enrolling new guests. Enrolled devices keep their arm. */
export const SEASON_SIGNUP_TEST = true;

export type SeasonSignupArm = 'modal' | 'banner';

const ARM_KEY = 'bsgm.seasonSignup.arm';
/** Season (year) whose modal is waiting to be shown. */
const PENDING_KEY = 'bsgm.seasonSignup.pending';
/** Latest season whose modal was shown. */
const SHOWN_KEY = 'bsgm.seasonSignup.shown';

function get(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* private mode / storage full: the test just skips this device */
  }
}

/** This device's arm, or null when it is not in the test. Never assigns. */
export function seasonSignupArm(): SeasonSignupArm | null {
  const saved = get(ARM_KEY);
  return saved === 'modal' || saved === 'banner' ? saved : null;
}

/**
 * A fair coin that does not touch Math.random, so enrolling from the store
 * can't shift the sim's random sequence (seeded tests and calibration runs).
 */
function coin(): number {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  } catch {
    return Math.random();
  }
}

/** The arm for a guest finishing a season: the saved one, or a new 50/50 pick. */
export function enrollSeasonSignup(opts: { everSignedIn: boolean; random?: () => number }): SeasonSignupArm | null {
  const saved = seasonSignupArm();
  if (saved) return saved;
  if (!SEASON_SIGNUP_TEST || opts.everSignedIn) return null;
  const arm: SeasonSignupArm = (opts.random ?? coin)() < 0.5 ? 'modal' : 'banner';
  set(ARM_KEY, arm);
  // Read it back: if storage refused the write, the device is not in the test.
  return seasonSignupArm();
}

/**
 * Called when a season completes. Enrols a guest, and in the modal arm queues
 * that season's modal for the next non-game page. Returns the arm.
 */
export function noteSeasonCompletedForSignup(season: number, random?: () => number): SeasonSignupArm | null {
  const { everSignedIn } = readGuestBackupState();
  if (everSignedIn) return seasonSignupArm();
  const arm = enrollSeasonSignup({ everSignedIn, random });
  if (arm === 'modal' && Number.isFinite(season)) set(PENDING_KEY, String(season));
  return arm;
}

/** The season whose modal should show now, or null. Once per season. */
export function pendingSeasonSignupModal(): number | null {
  if (seasonSignupArm() !== 'modal') return null;
  const pending = Number(get(PENDING_KEY));
  if (!Number.isFinite(pending) || pending <= 0) return null;
  const shown = Number(get(SHOWN_KEY));
  if (Number.isFinite(shown) && shown >= pending) return null;
  return pending;
}

export function markSeasonSignupModalShown(season: number): void {
  set(SHOWN_KEY, String(season));
}
