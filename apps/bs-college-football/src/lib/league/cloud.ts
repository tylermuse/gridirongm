/**
 * Cloud save for a league: one row per league in the shared `cloud_saves`
 * table (slot `bs-college:<leagueId>`), plus a small `bs-college:index` row
 * listing the player's leagues (BUILD-SPEC decision 10). BS Hoops does the
 * same under `bs-hoops:`.
 *
 * Nothing calls this yet. It is here so the snapshot format and the slots are
 * settled before the UI grows a sync button; pushCloudSave itself refuses when
 * the player is signed out or the payload is over the cap.
 */
import { pullCloudSave, pushCloudSave, type CloudSaveSlot } from '@bs/core/supabase/cloud-saves';
import { decodeLeague, encodeLeague } from './snapshot';
import type { LeagueMeta, LeagueState } from './types';

const INDEX_SLOT: CloudSaveSlot = 'bs-college:index';
export const leagueSlot = (leagueId: string): CloudSaveSlot => `bs-college:${leagueId}`;

/** What the index row remembers about each synced league. */
export type CloudLeagueEntry = Pick<LeagueMeta, 'id' | 'name' | 'season' | 'week' | 'phase' | 'userProgramId' | 'updatedAt'>;

export async function pullLeagueIndex(): Promise<CloudLeagueEntry[]> {
  const row = await pullCloudSave(INDEX_SLOT);
  if (!row?.payload) return [];
  try {
    const parsed: unknown = JSON.parse(row.payload);
    return Array.isArray(parsed) ? (parsed as CloudLeagueEntry[]) : [];
  } catch {
    return [];
  }
}

export async function pushLeague(state: LeagueState): Promise<{ ok: boolean; reason?: string }> {
  const result = await pushCloudSave(leagueSlot(state.meta.id), await encodeLeague(state));
  if (!result.ok) return result;
  const { id, name, season, week, phase, userProgramId, updatedAt } = state.meta;
  const index = (await pullLeagueIndex()).filter(e => e.id !== id);
  index.unshift({ id, name, season, week, phase, userProgramId, updatedAt });
  return pushCloudSave(INDEX_SLOT, JSON.stringify(index));
}

export async function pullLeague(leagueId: string): Promise<LeagueState | null> {
  const row = await pullCloudSave(leagueSlot(leagueId));
  return row?.payload ? decodeLeague(row.payload) : null;
}
