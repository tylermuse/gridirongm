/**
 * A league as one JSON document, for the cloud save and for import / export.
 * Local storage never uses this: it writes rows (db.ts).
 *
 * The size that matters is the string that gets uploaded. encodeSave gzips and
 * then base64-encodes, which adds a third, and the 20 MB cap in
 * @bs/core/supabase/cloud-saves is checked against that string. Budget
 * (BUILD-SPEC section 10): under 5 MB after 10 seasons.
 */
import { decodeSave, encodeSave } from '@bs/core/supabase/cloud-saves';
import { migrateLeague } from './migrate';
import { SCHEMA_VERSION, type LeagueState } from './types';

export interface LeagueSnapshot extends LeagueState {
  format: 'bs-college-league';
  schemaVersion: number;
}

export function toSnapshotJson(state: LeagueState): string {
  const snapshot: LeagueSnapshot = { format: 'bs-college-league', schemaVersion: state.meta.schemaVersion, ...state };
  return JSON.stringify(snapshot);
}

export function fromSnapshotJson(json: string): LeagueState {
  const parsed = JSON.parse(json) as Partial<LeagueSnapshot>;
  if (parsed.format !== 'bs-college-league' || !parsed.meta || !Array.isArray(parsed.programs) || !Array.isArray(parsed.players)) {
    throw new Error('Not a BS College Football league file.');
  }
  if ((parsed.meta.schemaVersion ?? 0) > SCHEMA_VERSION) {
    throw new Error('This league was saved by a newer version of the game.');
  }
  const state: LeagueState = {
    meta: parsed.meta, programs: parsed.programs, standings: parsed.standings ?? [],
    players: parsed.players, playerSeasonStats: parsed.playerSeasonStats ?? [], games: parsed.games ?? [],
    boxScores: parsed.boxScores ?? [],
    history: parsed.history ?? [],
    recruits: parsed.recruits ?? [],
    boards: parsed.boards ?? [],
  };
  return migrateLeague(state)?.state ?? state;
}

/** The string that would be uploaded for this league (gzip, then base64). */
export function encodeLeague(state: LeagueState): Promise<string> {
  return encodeSave(toSnapshotJson(state));
}

export async function decodeLeague(payload: string): Promise<LeagueState> {
  return fromSnapshotJson(await decodeSave(payload));
}
