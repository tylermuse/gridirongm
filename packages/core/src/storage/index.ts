/**
 * @bs/core/storage — IndexedDB persistence layer.
 *
 * Promoted from apps/web/src/lib/storage.ts during Sub-phase 1D.
 *
 * Replaces localStorage (5MB cap) with IndexedDB (hundreds of MB+) for game
 * save data. Uses the `idb` library for a clean Promise-based API.
 *
 * The game store's persist middleware reads with getItem and autosaves through
 * queueWrite (coalesced, see below); `idbStorage` is the raw string adapter.
 *
 * Browser-only — calling these from a Node/server context will throw or
 * be no-ops behind the `typeof window` guards.
 */

import { openDB, type IDBPDatabase } from 'idb';

const DB_NAME = 'gridironGM';
const DB_VERSION = 1;
const STORE_NAME = 'saves';

// Keys we migrate from localStorage → IndexedDB
const GAME_SAVE_KEYS = [
  'gridiron-gm-autosave',
  'gridiron-gm-save-1',
  'gridiron-gm-save-2',
];

let dbPromise: Promise<IDBPDatabase> | null = null;

/** Drop a connection that is no use any more, so the next call opens a new one.
 *  Only if it is still the current one: another call may have replaced it. */
function forgetDB(stale: Promise<IDBPDatabase>): void {
  if (dbPromise === stale) dbPromise = null;
}

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    const opening: Promise<IDBPDatabase> = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
      // The browser closed the connection (site data cleared, disk trouble).
      terminated: () => forgetDB(opening),
    });
    dbPromise = opening;
    // A failed open must not be the answer for the rest of the visit.
    opening.catch(() => forgetDB(opening));
  }
  return dbPromise;
}

/** Run one database call. Browsers can close the connection under a long-lived
 *  tab, and every call on it then throws InvalidStateError ("The database
 *  connection is closing"), so reopen and try once more. Any other error (a full
 *  store above all) goes straight to the caller. */
async function withDB<T>(run: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  const connection = getDB();
  const db = await connection;
  try {
    return await run(db);
  } catch (err) {
    if ((err as { name?: unknown } | null)?.name !== 'InvalidStateError') throw err;
    forgetDB(connection);
    return run(await getDB());
  }
}

// ---------------------------------------------------------------------------
// Core CRUD
// ---------------------------------------------------------------------------

export async function getItem(key: string): Promise<string | null> {
  const val = await withDB(db => db.get(STORE_NAME, key));
  return val ?? null;
}

/** Total roster size (teams + players) of a serialized persist payload, or 0 if
 *  it can't be parsed / isn't a game-save shape. Payload is `{state:{…}}` (persist
 *  middleware) or a raw state object. */
function rosterCount(serialized: string): number {
  try {
    const parsed = JSON.parse(serialized) as { state?: unknown } | Record<string, unknown>;
    const st = ((parsed as { state?: unknown }).state ?? parsed) as {
      teams?: unknown[];
      players?: unknown[];
    };
    const t = Array.isArray(st?.teams) ? st.teams.length : 0;
    const p = Array.isArray(st?.players) ? st.players.length : 0;
    return t + p;
  } catch {
    return 0;
  }
}

/** True when a serialized payload carries an EMPTY roster (both teams and players
 *  empty). Fast substring pre-check so a normal (non-empty) save never pays a
 *  full JSON.parse. */
function isEmptyRosterPayload(serialized: string): boolean {
  return serialized.includes('"teams":[]') && serialized.includes('"players":[]');
}

/** Guarded write of a serialized value. Shared by the public setItem and the
 *  coalesced autosave writer below. */
async function writeValue(key: string, value: string): Promise<void> {
  // Save-wipe guard (vulcan832 — overnight full save loss): a silent auth-token
  // expiry or hydration failure can reset the store to its initial empty state.
  // Without this, the next autosave would then stomp a good save with empty
  // teams+players. Never let an empty-roster payload overwrite a save that still
  // has data — bail loudly instead. Fast-pathed on the substring so normal
  // writes skip both the parse and the extra read; the substrings can also
  // appear nested inside a real save, so confirm the incoming roster really is
  // empty before refusing the write.
  if (isEmptyRosterPayload(value) && rosterCount(value) === 0) {
    const existing = await withDB(db => db.get(STORE_NAME, key));
    if (typeof existing === 'string' && rosterCount(existing) > 0) {
      console.error(
        `[storage] Blocked an empty-roster write over a non-empty save ("${key}") — save-wipe guard. ` +
          `The in-memory store was empty (likely a failed load/auth refresh); keeping the existing save.`,
      );
      return;
    }
  }
  await withDB(db => db.put(STORE_NAME, value, key));
}

/** Write a serialized value. A direct write (or removeItem) supersedes any
 *  queued autosave for that key — e.g. loading a slot over the autosave right
 *  before a reload must not be stomped by the old in-memory league. */
export async function setItem(key: string, value: string): Promise<void> {
  pendingWrites.delete(key);
  await writeValue(key, value);
}

export async function removeItem(key: string): Promise<void> {
  pendingWrites.delete(key);
  await withDB(db => db.delete(STORE_NAME, key));
}

// ---------------------------------------------------------------------------
// Zustand-compatible storage adapter
// ---------------------------------------------------------------------------

/**
 * Drop-in replacement for Zustand persist's `createJSONStorage(() => localStorage)`.
 * Returns an object with getItem / setItem / removeItem that Zustand's persist
 * middleware expects. Values are stored as raw strings (Zustand handles JSON
 * serialization itself).
 */
export const idbStorage = {
  getItem,
  setItem,
  removeItem,
};

// ---------------------------------------------------------------------------
// Coalesced persist storage
// ---------------------------------------------------------------------------

/** The `{ state, version }` envelope zustand's persist middleware hands to a
 *  PersistStorage. Typed structurally so core doesn't depend on zustand. */
export interface PersistEnvelope<S = unknown> {
  state: S;
  version?: number;
}

const WRITE_DEBOUNCE_MS = 500;
const WRITE_MAX_WAIT_MS = 2000;

/** Turns a queued envelope into the string that is stored. */
export type EnvelopeSerializer = (envelope: PersistEnvelope) => string;

interface PendingWrite {
  envelope: PersistEnvelope;
  serialize: EnvelopeSerializer;
}

const pendingWrites = new Map<string, PendingWrite>();
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let firstPendingAt = 0;
let draining: Promise<void> | null = null;

// ---------------------------------------------------------------------------
// Write failures
// ---------------------------------------------------------------------------
// The browser can refuse a write (storage full, private window, blocked site
// data). A coalesced autosave has no caller to throw to, and a failure used to
// be logged and dropped: the game carried on as if it had saved, and the next
// reload brought back whatever write last landed. Keep the latest failure per
// key and tell listeners, so the game can warn the player and report it.

/** Why the most recent coalesced write for a key did not land. */
export interface WriteFailure {
  /** Error name, e.g. "QuotaExceededError". */
  name: string;
  message: string;
  /** Length of the serialized value (0 if serializing is what threw). */
  bytes: number;
}

type WriteResultListener = (key: string, failure: WriteFailure | null) => void;

const writeFailures = new Map<string, WriteFailure>();
const writeResultListeners = new Set<WriteResultListener>();

function settleWrite(key: string, failure: WriteFailure | null): void {
  const wasFailing = writeFailures.has(key);
  if (failure) writeFailures.set(key, failure);
  else writeFailures.delete(key);
  // Every failure is announced; a success only when it ends a failure.
  if (!failure && !wasFailing) return;
  writeResultListeners.forEach((listener) => {
    try {
      listener(key, failure);
    } catch (err) {
      console.error('[storage] write-result listener threw', err);
    }
  });
}

/** The failure of the latest coalesced write for `key`, or null if it landed
 *  (or nothing has been written yet). */
export function getWriteFailure(key: string): WriteFailure | null {
  return writeFailures.get(key) ?? null;
}

/** Hear about each failed coalesced write, and the write that recovers from
 *  one (failure = null). Returns the unsubscribe. */
export function onWriteResult(listener: WriteResultListener): () => void {
  writeResultListeners.add(listener);
  return () => {
    writeResultListeners.delete(listener);
  };
}

async function runDrain(): Promise<void> {
  while (pendingWrites.size > 0) {
    const [key, { envelope, serialize }] = pendingWrites.entries().next().value as [string, PendingWrite];
    pendingWrites.delete(key);
    let bytes = 0;
    try {
      const value = serialize(envelope);
      bytes = value.length;
      await writeValue(key, value);
      settleWrite(key, null);
    } catch (err) {
      console.error(`[storage] Autosave write failed ("${key}")`, err);
      settleWrite(key, {
        name: err instanceof Error || err instanceof DOMException ? err.name : 'Error',
        message: err instanceof Error || err instanceof DOMException ? err.message : String(err),
        bytes,
      });
    }
  }
}

/** Start writing whatever is pending, one write at a time. Returns the running
 *  drain if one is already going (it picks up anything queued meanwhile). */
function drainWrites(): Promise<void> {
  if (!draining) {
    draining = runDrain().finally(() => {
      draining = null;
    });
  }
  return draining;
}

function scheduleDrain(): void {
  const now = Date.now();
  if (writeTimer) clearTimeout(writeTimer);
  else firstPendingAt = now;
  writeTimer = null;
  const wait = firstPendingAt + WRITE_MAX_WAIT_MS - now;
  if (wait <= 0) {
    // A long burst (Sim Season's week-by-week loop) keeps re-arming the
    // debounce and its own setTimeout(0) yields win the race against ours, so
    // past the max wait, write as soon as the current task finishes.
    queueMicrotask(() => void drainWrites());
    return;
  }
  writeTimer = setTimeout(() => {
    writeTimer = null;
    void drainWrites();
  }, Math.min(WRITE_DEBOUNCE_MS, wait));
}

/**
 * Write any pending autosave now and resolve once it — and any write already
 * in flight — has landed. Call before reading the autosave back out of
 * IndexedDB, before navigating away, and when the tab is hidden.
 */
export async function flushPendingWrites(): Promise<void> {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  while (draining || pendingWrites.size > 0) await drainWrites();
}

/**
 * Queue a zustand persist envelope for a coalesced write — call this from a
 * PersistStorage's setItem. The persist middleware calls setItem on every store
 * update, and a single sim fires several in a row; serializing and writing a
 * 10–20MB league each time piled up enough copies in memory to get the tab
 * killed on phones (Tyler 10/31: crash mid-sim → reload → "lost" progress).
 * Instead, keep only the latest envelope per key, serialize it once the burst
 * settles (at most WRITE_MAX_WAIT_MS later), and never have more than one write
 * in flight.
 *
 * `serialize` is how the envelope becomes the stored string (default
 * JSON.stringify). It runs once per write, when the write happens, never per
 * queued update, so a game can give its save a more compact form on disk
 * there. Whatever it returns must still parse as the `{ state: { teams,
 * players, … } }` JSON the save-wipe guard above reads.
 */
export function queueWrite(
  key: string,
  envelope: PersistEnvelope,
  serialize: EnvelopeSerializer = JSON.stringify,
): void {
  if (typeof indexedDB === 'undefined') return; // server render
  pendingWrites.set(key, { envelope, serialize });
  scheduleDrain();
}

// ---------------------------------------------------------------------------
// Migration: localStorage → IndexedDB (runs once)
// ---------------------------------------------------------------------------

const MIGRATION_FLAG = 'gridiron-gm-idb-migrated';

/**
 * If the user has save data in localStorage, copy it to IndexedDB then delete
 * from localStorage. Safe to call multiple times — the migration flag prevents
 * duplicate work.
 *
 * Returns true if a migration was performed.
 */
export async function migrateFromLocalStorage(): Promise<boolean> {
  // Already migrated
  if (typeof window === 'undefined') return false;
  if (localStorage.getItem(MIGRATION_FLAG)) return false;

  let migrated = false;

  for (const key of GAME_SAVE_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw) {
      await setItem(key, raw);
      localStorage.removeItem(key);
      migrated = true;
    }
  }

  // Set flag so we never re-run
  localStorage.setItem(MIGRATION_FLAG, '1');
  return migrated;
}
