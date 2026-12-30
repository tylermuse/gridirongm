/**
 * Cloud saves: a copy of each league on the signed-in player's account, in the
 * shared `cloud_saves` table (BUILD-SPEC decision 10). One row per league
 * (slot `bs-college:<leagueId>`, gzip + base64) and a small `bs-college:index`
 * row listing them, so another device can show what is there without
 * downloading every league. BS Hoops does the same under `bs-hoops:`.
 *
 * - This browser's database stays the source of truth. The cloud is a mirror.
 * - A signed-in player's leagues sync unless they turned it off on this device.
 * - A league is pushed a few seconds after its last change, so simming a whole
 *   season is one upload, and again when the page is hidden.
 * - Nothing here throws into the game: signed out, offline or over the size
 *   cap, the local save is unaffected.
 * - The conflict rule is BS Hoops's (CloudSavesPanel): nothing is ever merged,
 *   and the account copy never replaces a newer copy on this device without
 *   the player saying so.
 */
import { deleteCloudSave, isCloudSyncAllowed, pullCloudSave, pushCloudSave, type CloudSaveSlot } from '@bs/core/supabase/cloud-saves';
import { deleteLeague, listLeagues, loadLeague, saveLeague } from './db';
import { decodeLeague, encodeLeague } from './snapshot';
import type { LeagueMeta, LeagueState } from './types';

const INDEX_SLOT: CloudSaveSlot = 'bs-college:index';
const PUSH_DEBOUNCE_MS = 8000;
export const leagueSlot = (leagueId: string): CloudSaveSlot => `bs-college:${leagueId}`;

/** What the index row remembers about each synced league. */
export type CloudLeagueEntry = Pick<LeagueMeta, 'id' | 'name' | 'season' | 'week' | 'phase' | 'userProgramId' | 'updatedAt'>;

export type CopyStatus =
  /** Only on the account: offer to download it. */
  | 'account-only'
  /** The account copy was played more recently: offer it. */
  | 'account-newer'
  /** This device's copy is newer: replacing it needs a confirm. */
  | 'device-newer'
  | 'same';

/** The conflict rule, from each copy's last-played time. */
export function compareCopies(deviceUpdatedAt: number | undefined, accountUpdatedAt: number): CopyStatus {
  if (deviceUpdatedAt === undefined) return 'account-only';
  if (deviceUpdatedAt > accountUpdatedAt) return 'device-newer';
  return deviceUpdatedAt < accountUpdatedAt ? 'account-newer' : 'same';
}

export async function pullLeagueIndex(): Promise<CloudLeagueEntry[]> {
  const row = await pullCloudSave(INDEX_SLOT);
  if (!row?.payload) return [];
  try {
    const parsed: unknown = JSON.parse(row.payload);
    return Array.isArray(parsed) ? (parsed as CloudLeagueEntry[]).sort((a, b) => b.updatedAt - a.updatedAt) : [];
  } catch {
    return [];
  }
}

// One index write at a time: two leagues pushed together must not each overwrite the other's entry.
let indexQueue: Promise<unknown> = Promise.resolve();
function updateIndex(change: (entries: CloudLeagueEntry[]) => CloudLeagueEntry[]): Promise<{ ok: boolean; reason?: string }> {
  const run = indexQueue.then(async () => pushCloudSave(INDEX_SLOT, JSON.stringify(change(await pullLeagueIndex())), { allowUnset: true }));
  indexQueue = run.catch(() => undefined);
  return run;
}

/** Upload a league now. Never throws. */
export async function pushLeague(state: LeagueState): Promise<{ ok: boolean; reason?: string }> {
  try {
    const result = await pushCloudSave(leagueSlot(state.meta.id), await encodeLeague(state), { allowUnset: true });
    if (!result.ok) return result;
    const { id, name, season, week, phase, userProgramId, updatedAt } = state.meta;
    return await updateIndex(entries => [{ id, name, season, week, phase, userProgramId, updatedAt }, ...entries.filter(e => e.id !== id)]);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'unknown' };
  }
}

/**
 * Leagues on this device that the account does not have, or has an older copy of. A league the
 * account has a newer copy of is left alone: that one is the player's call (see compareCopies).
 */
export function leaguesToUpload(device: Pick<LeagueMeta, 'id' | 'updatedAt'>[], account: Pick<CloudLeagueEntry, 'id' | 'updatedAt'>[]): string[] {
  const onAccount = new Map(account.map(entry => [entry.id, entry.updatedAt]));
  return device.filter(meta => { const theirs = onAccount.get(meta.id); return theirs === undefined || meta.updatedAt > theirs; }).map(meta => meta.id);
}

/**
 * Upload every league the account is missing or behind on. Run once when a signed-in player opens the
 * home page, so leagues made before signing in, or never played since, are not left on one device.
 * Never throws; returns how many were uploaded.
 */
export async function pushUnsyncedLeagues(): Promise<number> {
  try {
    if (!isCloudSyncAllowed()) return 0;
    const ids = leaguesToUpload(await listLeagues(), await pullLeagueIndex());
    let uploaded = 0;
    for (const id of ids) {
      const league = await loadLeague(id);
      if (league && (await pushLeague(league)).ok) uploaded++;
    }
    return uploaded;
  } catch {
    return 0;
  }
}

const pending = new Map<string, LeagueState>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Called after every saved change. Uploads once the league has been quiet for a few seconds. */
export function scheduleLeaguePush(state: LeagueState, debounceMs = PUSH_DEBOUNCE_MS): void {
  try {
    if (typeof window === 'undefined' || !isCloudSyncAllowed()) return;
    const id = state.meta.id;
    pending.set(id, state);
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.set(id, setTimeout(() => void flushLeaguePushes(id), debounceMs));
  } catch {
    /* never disturb the local save */
  }
}

/** Upload anything still waiting, now: when the page is hidden, or in tests. */
export async function flushLeaguePushes(onlyId?: string): Promise<void> {
  const ids = onlyId ? [onlyId] : [...pending.keys()];
  await Promise.all(ids.map(async id => {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
    const state = pending.get(id);
    pending.delete(id);
    if (state) await pushLeague(state);
  }));
}

/** Drop a league's waiting upload (it was deleted or replaced on this device). */
export function cancelLeaguePush(leagueId: string): void {
  const timer = timers.get(leagueId);
  if (timer) clearTimeout(timer);
  timers.delete(leagueId);
  pending.delete(leagueId);
}

export async function pullLeague(leagueId: string): Promise<LeagueState | null> {
  try {
    const row = await pullCloudSave(leagueSlot(leagueId));
    return row?.payload ? await decodeLeague(row.payload) : null;
  } catch {
    return null;
  }
}

/** Replace this device's copy of a league with the account's. The caller has applied the conflict rule. */
export async function restoreLeague(leagueId: string): Promise<LeagueState | null> {
  const state = await pullLeague(leagueId);
  if (!state || state.meta.id !== leagueId) return null;
  cancelLeaguePush(leagueId);
  await deleteLeague(leagueId);
  await saveLeague(state);
  return state;
}

/** Take a league off the account. This device's copy is not touched. */
export async function removeCloudLeague(leagueId: string): Promise<boolean> {
  cancelLeaguePush(leagueId);
  const result = await deleteCloudSave(leagueSlot(leagueId));
  if (result.ok) await updateIndex(entries => entries.filter(e => e.id !== leagueId));
  return result.ok;
}
