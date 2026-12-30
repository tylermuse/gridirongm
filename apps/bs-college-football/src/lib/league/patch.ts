/**
 * Applies a LeaguePatch to a league in memory. The same patch goes to
 * saveChanges, so after both the league on screen and the league on disk are
 * the same. Pure: the league passed in is not modified.
 */
import type { LeaguePatch, LeagueState } from './types';

/** Rows from `changed` replace the rows of `rows` with the same key; new keys are appended. */
function upsert<T>(rows: T[], changed: T[] | undefined, key: (row: T) => string): T[] {
  if (!changed?.length) return rows;
  const byKey = new Map(changed.map(r => [key(r), r]));
  const out = rows.map(r => {
    const k = key(r);
    const next = byKey.get(k);
    if (next) byKey.delete(k);
    return next ?? r;
  });
  out.push(...byKey.values());
  return out;
}

export function applyPatch(state: LeagueState, patch: LeaguePatch): LeagueState {
  let players = upsert(state.players, patch.players, p => p.id);
  if (patch.deletePlayers?.length) {
    const gone = new Set(patch.deletePlayers);
    players = players.filter(p => !gone.has(p.id));
  }
  return {
    meta: patch.meta ?? state.meta,
    programs: upsert(state.programs, patch.programs, p => p.id),
    standings: upsert(state.standings, patch.standings, s => `${s.programId}|${s.season}`),
    players,
    playerSeasonStats: upsert(state.playerSeasonStats, patch.playerSeasonStats, s => `${s.playerId}|${s.season}`),
    games: upsert(state.games, patch.games, g => g.id),
    boxScores: upsert(state.boxScores, patch.boxScores, b => b.id),
  };
}

/** Two patches as one, the second winning where both touch a row. */
export function mergePatches(a: LeaguePatch, b: LeaguePatch): LeaguePatch {
  const rows = <T,>(x: T[] | undefined, y: T[] | undefined, key: (r: T) => string) => (x || y ? upsert(x ?? [], y, key) : undefined);
  return {
    meta: b.meta ?? a.meta,
    programs: rows(a.programs, b.programs, p => p.id),
    standings: rows(a.standings, b.standings, s => `${s.programId}|${s.season}`),
    players: rows(a.players, b.players, p => p.id),
    playerSeasonStats: rows(a.playerSeasonStats, b.playerSeasonStats, s => `${s.playerId}|${s.season}`),
    games: rows(a.games, b.games, g => g.id),
    boxScores: rows(a.boxScores, b.boxScores, x => x.id),
    deletePlayers: a.deletePlayers || b.deletePlayers ? [...(a.deletePlayers ?? []), ...(b.deletePlayers ?? [])] : undefined,
  };
}
