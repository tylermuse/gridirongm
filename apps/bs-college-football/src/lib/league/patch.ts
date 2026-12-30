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
  const without = <T,>(rows: T[], gone: string[] | undefined, key: (row: T) => string): T[] => {
    if (!gone?.length) return rows;
    const set = new Set(gone);
    return rows.filter(r => !set.has(key(r)));
  };
  const statKey = (s: { playerId: string; season: number }) => `${s.playerId}|${s.season}`;
  return {
    meta: patch.meta ?? state.meta,
    programs: upsert(state.programs, patch.programs, p => p.id),
    standings: upsert(state.standings, patch.standings, s => `${s.programId}|${s.season}`),
    players: without(upsert(state.players, patch.players, p => p.id), patch.deletePlayers, p => p.id),
    playerSeasonStats: without(upsert(state.playerSeasonStats, patch.playerSeasonStats, statKey), patch.deletePlayerStats?.map(statKey), statKey),
    games: without(upsert(state.games, patch.games, g => g.id), patch.deleteGames, g => g.id),
    boxScores: without(upsert(state.boxScores, patch.boxScores, b => b.id), patch.deleteBoxScores, b => b.id),
    history: upsert(state.history, patch.history, h => String(h.season)),
    recruits: without(upsert(state.recruits ?? [], patch.recruits, r => r.id), patch.deleteRecruits, r => r.id),
    boards: upsert(state.boards ?? [], patch.boards, b => b.programId),
  };
}

/** Two patches as one, the second winning where both touch a row. */
export function mergePatches(a: LeaguePatch, b: LeaguePatch): LeaguePatch {
  const rows = <T,>(x: T[] | undefined, y: T[] | undefined, key: (r: T) => string) => (x || y ? upsert(x ?? [], y, key) : undefined);
  const both = <T,>(x: T[] | undefined, y: T[] | undefined) => (x || y ? [...(x ?? []), ...(y ?? [])] : undefined);
  return {
    meta: b.meta ?? a.meta,
    programs: rows(a.programs, b.programs, p => p.id),
    standings: rows(a.standings, b.standings, s => `${s.programId}|${s.season}`),
    players: rows(a.players, b.players, p => p.id),
    playerSeasonStats: rows(a.playerSeasonStats, b.playerSeasonStats, s => `${s.playerId}|${s.season}`),
    games: rows(a.games, b.games, g => g.id),
    boxScores: rows(a.boxScores, b.boxScores, x => x.id),
    history: rows(a.history, b.history, h => String(h.season)),
    recruits: rows(a.recruits, b.recruits, r => r.id),
    boards: rows(a.boards, b.boards, x => x.programId),
    deleteRecruits: both(a.deleteRecruits, b.deleteRecruits),
    deletePlayers: both(a.deletePlayers, b.deletePlayers),
    deletePlayerStats: both(a.deletePlayerStats, b.deletePlayerStats),
    deleteGames: both(a.deleteGames, b.deleteGames),
    deleteBoxScores: both(a.deleteBoxScores, b.deleteBoxScores),
  };
}
