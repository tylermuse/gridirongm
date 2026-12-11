/**
 * Football's save slots, following the player's account.
 *
 * The five "Save/Load" slots used to live only in the browser that saved them,
 * so a player who signed in on a second device saw that device's old leagues
 * and none of the ones they had just played. A slot is now the account's slot:
 * slot 3 on the laptop is slot 3 on the phone.
 *
 * Each slot is two cloud rows:
 *
 *   gridiron-gm-slot:<n>        the save, compressed (encodeSave). Megabytes;
 *                               downloaded only when the player taps Load.
 *   gridiron-gm-slot:<n>:meta   a few hundred bytes of JSON (SlotMeta): which
 *                               save it is, when it was saved, and the label.
 *                               All five are read in one request to draw the
 *                               panel. A deleted slot keeps a meta row marked
 *                               `deleted` so other devices stop showing it.
 *
 * The local copy stays where it always was (IndexedDB `gridiron-gm-save-<n>`,
 * its name in `-name`) and gains `-meta`, the SlotMeta it was saved or loaded
 * with. Two copies of a slot are the same save when their saveIds match;
 * otherwise the more recent savedAt wins (resolveSlot). A local slot from
 * before this shipped has no savedAt, so any copy already in the account wins
 * over it, and it is uploaded only where the account has nothing in that slot.
 * Nothing here deletes a local save the player did not delete: a local copy
 * that loses is hidden, and stays on disk until something is saved over it.
 *
 * Syncs on every signed-in device unless the player turned sync off there
 * (isCloudSyncAllowed). Signed out, everything is exactly as before.
 */

import {
  decodeSave,
  deleteCloudSave,
  encodeSave,
  isCloudSyncAllowed,
  isEncodedSave,
  isSignedIn,
  pullCloudSave,
  pullCloudSaves,
  pushCloudSave,
  type CloudSaveSlot,
} from '@bs/core/supabase/cloud-saves';
import { getItem, removeItem, setItem } from '@bs/core/storage';

export const SAVE_SLOT_NUMBERS = [1, 2, 3, 4, 5] as const;

export const localSlotKey = (n: number) => `gridiron-gm-save-${n}`;
const localNameKey = (n: number) => `gridiron-gm-save-${n}-name`;
const localMetaKey = (n: number) => `gridiron-gm-save-${n}-meta`;
export const cloudSlotKey = (n: number) => `gridiron-gm-slot:${n}` as CloudSaveSlot;
export const cloudMetaKey = (n: number) => `gridiron-gm-slot:${n}:meta` as CloudSaveSlot;

export interface SaveSummary {
  teamAbbr: string;
  season: number;
  wins: number;
  losses: number;
}

export interface SlotMeta extends SaveSummary {
  v: 1;
  /** Identifies one saved league; copies with the same id are the same save. */
  saveId: string | null;
  /** When it was saved (ms). 0 for a local slot saved before this shipped. */
  savedAt: number;
  name: string | null;
  deleted?: boolean;
}

export type SlotSource = 'local' | 'cloud' | 'empty';

export interface SlotView {
  slot: number;
  source: SlotSource;
  /** The copy shown; null when empty. */
  meta: SlotMeta | null;
  /** True when this device holds a copy the account is missing or has an older one of. */
  needsUpload: boolean;
}

/** 'synced': signed in and syncing. 'off': signed in, sync turned off on this device.
 *  'signed-out': not signed in. 'unavailable': signed in but the account could not be read. */
export type SlotAccountState = 'synced' | 'off' | 'signed-out' | 'unavailable';

// ---------------------------------------------------------------------------
// Pure pieces
// ---------------------------------------------------------------------------

/** Team, season and record of a serialized save, or null when it isn't one. */
export function summarizeSave(json: string): SaveSummary | null {
  try {
    const parsed = JSON.parse(json);
    const state = parsed?.state ?? parsed;
    if (!state || !Array.isArray(state.teams)) return null;
    const team = state.teams.find((t: { id: string }) => t.id === state.userTeamId);
    return {
      teamAbbr: team?.abbreviation ?? '???',
      season: typeof state.season === 'number' ? state.season : 1,
      wins: team?.record?.wins ?? 0,
      losses: team?.record?.losses ?? 0,
    };
  } catch {
    return null;
  }
}

/** Parse a SlotMeta written by this module; null for anything else. */
export function parseSlotMeta(raw: string | null | undefined): SlotMeta | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw);
    if (!m || m.v !== 1 || typeof m.savedAt !== 'number') return null;
    return {
      v: 1,
      saveId: typeof m.saveId === 'string' ? m.saveId : null,
      savedAt: m.savedAt,
      name: typeof m.name === 'string' && m.name ? m.name : null,
      teamAbbr: typeof m.teamAbbr === 'string' ? m.teamAbbr : '???',
      season: typeof m.season === 'number' ? m.season : 1,
      wins: typeof m.wins === 'number' ? m.wins : 0,
      losses: typeof m.losses === 'number' ? m.losses : 0,
      ...(m.deleted ? { deleted: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Which copy of one slot to show. `local` is this device's copy (null when the
 * slot is empty here), `cloud` the account's meta row (null when it has none).
 */
export function resolveSlot(slot: number, local: SlotMeta | null, cloud: SlotMeta | null): SlotView {
  if (!cloud) {
    return local
      ? { slot, source: 'local', meta: local, needsUpload: true }
      : { slot, source: 'empty', meta: null, needsUpload: false };
  }
  if (cloud.deleted) {
    // Deleted on another device: hide this copy unless it was saved after that.
    if (local && local.savedAt > cloud.savedAt) return { slot, source: 'local', meta: local, needsUpload: true };
    return { slot, source: 'empty', meta: null, needsUpload: false };
  }
  if (!local) return { slot, source: 'cloud', meta: cloud, needsUpload: false };
  if (local.saveId && local.saveId === cloud.saveId) {
    // The same save; the account's row carries renames made on other devices.
    return { slot, source: 'local', meta: { ...local, name: cloud.name ?? local.name }, needsUpload: false };
  }
  if (local.savedAt > cloud.savedAt) return { slot, source: 'local', meta: local, needsUpload: true };
  return { slot, source: 'cloud', meta: cloud, needsUpload: false };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function newSaveId(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  return `save-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** This device's copy of a slot as a SlotMeta, or null when the slot is empty here. */
async function readLocalMeta(n: number): Promise<SlotMeta | null> {
  const data = await getItem(localSlotKey(n)).catch(() => null);
  if (!data) return null;
  const name = (await getItem(localNameKey(n)).catch(() => null)) || null;
  const stored = parseSlotMeta(await getItem(localMetaKey(n)).catch(() => null));
  if (stored) return { ...stored, name, deleted: undefined };
  // Saved before slots synced: no id and no time, so any account copy wins.
  const summary = summarizeSave(data);
  if (!summary) return null;
  return { v: 1, saveId: null, savedAt: 0, name, ...summary };
}

async function accountState(): Promise<SlotAccountState> {
  if (!(await isSignedIn())) return 'signed-out';
  return isCloudSyncAllowed() ? 'synced' : 'off';
}

/**
 * Every slot as the player should see it on this device, merging the local
 * copies with the account's when signed in. Never throws.
 */
export async function listSlots(): Promise<{ account: SlotAccountState; slots: SlotView[] }> {
  const locals = await Promise.all(SAVE_SLOT_NUMBERS.map(n => readLocalMeta(n).catch(() => null)));
  const localOnly = () => SAVE_SLOT_NUMBERS.map((n, i) => resolveSlot(n, locals[i], null)).map(v => ({ ...v, needsUpload: false }));
  let account: SlotAccountState;
  try {
    account = await accountState();
  } catch {
    account = 'signed-out';
  }
  if (account !== 'synced') return { account, slots: localOnly() };
  const rows = await pullCloudSaves(SAVE_SLOT_NUMBERS.map(cloudMetaKey));
  if (!rows) return { account: 'unavailable', slots: localOnly() };
  const cloudBySlot = new Map(rows.map(r => [r.slot, parseSlotMeta(r.payload)]));
  return {
    account,
    slots: SAVE_SLOT_NUMBERS.map((n, i) => resolveSlot(n, locals[i], cloudBySlot.get(cloudMetaKey(n)) ?? null)),
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function pushMeta(n: number, meta: SlotMeta): Promise<boolean> {
  const res = await pushCloudSave(cloudMetaKey(n), JSON.stringify(meta), { allowUnset: true });
  return res.ok;
}

/**
 * Upload this device's copy of slot n to the account: the save first, then
 * the meta row that points at it, so the account never lists a save it does
 * not hold. A local slot from before this shipped is given an id here, and a
 * time of "now" only once the account has accepted it. Never throws.
 */
export async function uploadSlot(n: number): Promise<boolean> {
  try {
    if (!isCloudSyncAllowed()) return false;
    const data = await getItem(localSlotKey(n));
    const local = await readLocalMeta(n);
    if (!data || !local) return false;
    const meta: SlotMeta = { ...local, saveId: local.saveId ?? newSaveId(), savedAt: local.savedAt || Date.now() };
    const pushed = await pushCloudSave(cloudSlotKey(n), await encodeSave(data), { allowUnset: true });
    if (!pushed.ok) return false;
    if (!(await pushMeta(n, meta))) return false;
    await setItem(localMetaKey(n), JSON.stringify({ ...meta, name: null }));
    return true;
  } catch {
    return false;
  }
}

let uploading: Promise<void> | null = null;

/**
 * Upload every slot this device holds that the account is missing or has an
 * older copy of. One upload at a time (each can be megabytes) and one run at a
 * time per page. Fire-and-forget safe; never throws.
 */
export function uploadPendingSlots(views?: SlotView[]): Promise<void> {
  uploading ??= (async () => {
    try {
      const list = views ?? (await listSlots()).slots;
      for (const v of list) {
        if (v.needsUpload) await uploadSlot(v.slot);
      }
    } catch {
      /* best effort; the next visit tries again */
    } finally {
      uploading = null;
    }
  })();
  return uploading;
}

/**
 * Record that slot n now holds `data` (the caller has written it), and send it
 * to the account. Returns once the local bookkeeping is done; the upload runs
 * in the background.
 */
export async function markSlotSaved(n: number, data: string): Promise<void> {
  const summary = summarizeSave(data) ?? { teamAbbr: '???', season: 1, wins: 0, losses: 0 };
  const meta: SlotMeta = { v: 1, saveId: newSaveId(), savedAt: Date.now(), name: null, ...summary };
  await setItem(localMetaKey(n), JSON.stringify(meta));
  void uploadSlot(n);
}

/**
 * Bring the account's copy of slot n onto this device and return the save,
 * ready for the autosave key. Null when it could not be downloaded or is not a
 * save: the caller must leave the local save alone. Never throws.
 */
export async function downloadSlot(n: number, meta: SlotMeta): Promise<string | null> {
  try {
    const row = await pullCloudSave(cloudSlotKey(n));
    if (!row?.payload) return null;
    const json = await decodeSave(row.payload);
    if (isEncodedSave(json) || !/^\s*\{/.test(json) || !summarizeSave(json)) return null;
    await setItem(localSlotKey(n), json);
    await setItem(localMetaKey(n), JSON.stringify({ ...meta, name: null, deleted: undefined }));
    if (meta.name) await setItem(localNameKey(n), meta.name);
    else await removeItem(localNameKey(n));
    return json;
  } catch {
    return null;
  }
}

/**
 * Empty slot n here and, when syncing, on the account: the save row goes and
 * the meta row becomes a tombstone so other devices stop showing their copy.
 */
export async function deleteSlot(n: number, shown: SlotMeta | null): Promise<void> {
  await removeItem(localSlotKey(n));
  await removeItem(localNameKey(n));
  await removeItem(localMetaKey(n));
  try {
    if (!isCloudSyncAllowed() || !(await isSignedIn())) return;
    const tomb: SlotMeta = {
      ...(shown ?? { teamAbbr: '???', season: 1, wins: 0, losses: 0, name: null, saveId: null }),
      v: 1,
      savedAt: Date.now(),
      deleted: true,
    };
    if (await pushMeta(n, tomb)) await deleteCloudSave(cloudSlotKey(n));
  } catch {
    /* best effort */
  }
}

/**
 * Rename slot n. The name is stored locally and, when the slot shown is the
 * account's save, on its meta row so every device shows it.
 */
export async function renameSlot(n: number, name: string | null, view: SlotView): Promise<void> {
  if (name) await setItem(localNameKey(n), name);
  else await removeItem(localNameKey(n));
  try {
    if (!view.meta || view.needsUpload || !isCloudSyncAllowed() || !(await isSignedIn())) return;
    await pushMeta(n, { ...view.meta, name });
  } catch {
    /* best effort */
  }
}
