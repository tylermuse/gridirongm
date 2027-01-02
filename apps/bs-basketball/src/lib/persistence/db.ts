/**
 * IndexedDB persistence for BS Hoops leagues, via Dexie.
 *
 * Schema:
 *   leagues — full BaseLeagueState blobs, keyed by id. The id is a UUID
 *             generated at league creation; we keep a denormalized
 *             updatedAt for the load-screen list.
 *
 * Why Dexie + IndexedDB: the league state is large (30 teams × 15 players ×
 * ratings + 1230 game results), much bigger than what we'd want sitting in
 * localStorage. Dexie gives us a clean async API.
 *
 * Why no Supabase yet: 2C-2a ships local-only. Cloud sync arrives in a
 * later slice; the JSON blob shape is straightforward to mirror over.
 */

import Dexie, { type Table } from 'dexie';
import { trackEvent } from '@bs/core/analytics/track';
import type { BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';
import { repairRosterPositions } from './repair';
import { migrateSave } from './migrations';
import { scheduleLeagueCloudPush } from './cloud';

// ===========================================================================
// Types
// ===========================================================================

export type BasketballLeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

export interface LeagueSaveRow {
  id: string;
  displayName: string;
  currentSeason: number;
  currentPhase: string;
  teamCount: number;
  playerCount: number;
  updatedAt: number;
  /** JSON-serialized full league state. */
  state: string;
}

/** Summary fields for the load-screen list — avoids deserializing the full
 *  state blob until the user picks one. */
export interface LeagueSaveMeta {
  id: string;
  displayName: string;
  currentSeason: number;
  currentPhase: string;
  teamCount: number;
  playerCount: number;
  updatedAt: number;
}

// ===========================================================================
// Dexie schema
// ===========================================================================

class BasketballDb extends Dexie {
  leagues!: Table<LeagueSaveRow, string>;

  constructor() {
    super('bs-hoops');
    this.version(1).stores({
      // id is the primary key; updatedAt indexed for "Continue" (most recent).
      leagues: 'id, updatedAt, currentSeason',
    });
  }
}

// Singleton — module-scoped so all callers share the same connection.
let _db: BasketballDb | null = null;
function db(): BasketballDb {
  if (!_db) _db = new BasketballDb();
  return _db;
}

// ===========================================================================
// Public API
// ===========================================================================

// Saves in flight, so the service worker can hold an offline page load until
// they have landed (useOfflineShells → savesSettled).
const savesInFlight = new Set<Promise<unknown>>();
function trackSave<T>(write: Promise<T>): Promise<T> {
  savesInFlight.add(write);
  const done = () => { savesInFlight.delete(write); };
  write.then(done, done);
  return write;
}

/** Resolves once every league save that has started is on disk (or failed). */
export async function savesSettled(): Promise<void> {
  while (savesInFlight.size > 0) await Promise.allSettled([...savesInFlight]);
}

const FREE_SPACE_HELP =
  'Free some space on this device, or delete a league you no longer play under Switch / New League, then try again.';

/** The browser refused to write a league. `message` is plain text for the player:
 *  the action was held back because its save failed. */
export class LeagueSaveError extends Error {
  /** For an action that already changed the league on screen before saving it. */
  readonly appliedMessage: string;

  constructor(readonly storageFull: boolean, causeName: string) {
    super(storageFull
      ? `This browser is out of storage space, so that was not saved. ${FREE_SPACE_HELP}`
      : `This browser could not save your league, so that was not saved. Try again. (${causeName})`);
    this.name = 'LeagueSaveError';
    this.appliedMessage = storageFull
      ? `This browser is out of storage space, so your last change is not saved and will be lost if you reload. ${FREE_SPACE_HELP}`
      : `This browser could not save your league, so your last change will be lost if you reload. Try again. (${causeName})`;
  }
}

/** The error behind a failed write. When the store fills up as a transaction
 *  commits, Dexie reports an AbortError and keeps the real one in `inner`. */
function writeErrorCause(err: unknown): { name: string; message: string } {
  const chain: Array<{ name: string; message: string }> = [];
  let e = err as { name?: unknown; message?: unknown; inner?: unknown } | null | undefined;
  for (let depth = 0; e && depth < 5; depth++) {
    chain.push({ name: String(e.name ?? 'Error'), message: String(e.message ?? e) });
    e = e.inner as typeof e;
  }
  return chain.find(c => c.name === 'QuotaExceededError') ?? chain[0] ?? { name: 'Error', message: String(err) };
}

// Report the first failed save of this page load, like football's save_write_failed.
let saveFailureReported = false;

/** Persist a league. New leagues create a row; existing leagues overwrite.
 *  Throws LeagueSaveError when the browser refuses the write. */
export async function saveLeague(state: BasketballLeagueState): Promise<void> {
  const row: LeagueSaveRow = {
    id: state.id,
    displayName: state.displayName,
    currentSeason: state.currentSeason,
    currentPhase: state.currentPhase,
    teamCount: state.teams.length,
    playerCount: Object.keys(state.players).length,
    updatedAt: Date.now(),
    state: JSON.stringify(state),
  };
  try {
    await trackSave(db().leagues.put(row));
  } catch (err) {
    console.error('[bs-hoops] league save failed:', err);
    const cause = writeErrorCause(err);
    if (!saveFailureReported) {
      saveFailureReported = true;
      trackEvent('save_write_failed', {
        name: cause.name,
        message: cause.message.slice(0, 200),
        mb: Math.round(row.state.length / 1e5) / 10,
        season: state.currentSeason,
        phase: state.currentPhase,
      });
    }
    throw new LeagueSaveError(cause.name === 'QuotaExceededError', cause.name);
  }
  // Mirror to the user's account when Cloud Saves is on (debounced; no-op otherwise).
  scheduleLeagueCloudPush(row.state, {
    id: row.id, displayName: row.displayName, currentSeason: row.currentSeason,
    currentPhase: row.currentPhase, updatedAt: row.updatedAt,
  });
}

/**
 * Write a league pulled from the cloud into IndexedDB (overwrites a local copy
 * with the same id). Validates it parses and looks like a league first.
 * Returns the league id, or null when the payload is unusable.
 */
export async function importLeagueJson(json: string): Promise<string | null> {
  try {
    const parsed = JSON.parse(json) as BasketballLeagueState;
    if (!parsed?.id || !Array.isArray(parsed.teams) || !parsed.players) return null;
    await db().leagues.put({
      id: parsed.id,
      displayName: parsed.displayName,
      currentSeason: parsed.currentSeason,
      currentPhase: parsed.currentPhase,
      teamCount: parsed.teams.length,
      playerCount: Object.keys(parsed.players).length,
      updatedAt: Date.now(),
      state: json,
    });
    return parsed.id;
  } catch (err) {
    console.error('[bs-hoops] cloud import failed:', err);
    return null;
  }
}

/** Serialized state of a local league (for an immediate cloud push), or null. */
export async function getLeagueJson(id: string): Promise<{ json: string; meta: LeagueSaveMeta } | null> {
  const row = await db().leagues.get(id);
  if (!row) return null;
  const { state, ...meta } = row;
  return { json: state, meta };
}

/** Load a single league by id. Returns null if it doesn't exist or fails to parse. */
export async function loadLeague(id: string): Promise<BasketballLeagueState | null> {
  const row = await db().leagues.get(id);
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.state) as BasketballLeagueState;
    // Step the save forward through any schema migrations first…
    const { state: migrated, migrated: didMigrate } = migrateSave(parsed);
    if (didMigrate) console.warn('[bs-hoops] migrated save schema on load for', id);
    // …then heal any position left at 0 players by an older waiver bug —
    // idempotent, so it's a no-op for healthy saves.
    const { state, repaired } = repairRosterPositions(migrated);
    if (repaired) console.warn('[bs-hoops] repaired roster positions on load for', id);
    return state;
  } catch (err) {
    console.error('[bs-hoops] failed to parse league save:', err);
    return null;
  }
}

/** List all saved leagues, most-recent first. Returns metadata only. */
export async function listLeagues(): Promise<LeagueSaveMeta[]> {
  const rows = await db().leagues.orderBy('updatedAt').reverse().toArray();
  return rows.map(({ state: _state, ...meta }) => meta);
}

/** Most recent save — for the "Continue" button shortcut. */
export async function mostRecentLeague(): Promise<LeagueSaveMeta | null> {
  const all = await listLeagues();
  return all[0] ?? null;
}

/** Delete a single league. */
export async function deleteLeague(id: string): Promise<void> {
  await db().leagues.delete(id);
}

/** Rename a saved league (updates the stored displayName + the row meta). */
export async function renameLeague(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const row = await db().leagues.get(id);
  if (!row) return;
  let state = row.state;
  try {
    const parsed = JSON.parse(row.state) as BasketballLeagueState;
    parsed.displayName = trimmed;
    state = JSON.stringify(parsed);
  } catch { /* keep original state blob if it won't parse */ }
  await db().leagues.put({ ...row, displayName: trimmed, state });
}

/** Nuke all saves. Used by the settings page (later 2C slice). */
export async function clearAllLeagues(): Promise<void> {
  await db().leagues.clear();
}
