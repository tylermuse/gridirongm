/**
 * Farewells: who counts as a franchise great when he retires, and what his
 * farewell screen says (Player Arcs).
 *
 * Pure and derived from the save, like ./records. The only thing stored is
 * the list of farewells the user has not answered yet (`pendingFarewells`).
 */

import type { LeagueState, Player, PlayerStats } from '@/types';
import { allLeagueScore } from './awards';
import { seasonLine } from './gmStorylines';
import { careerRecords } from './records';

export type FarewellState = Pick<LeagueState, 'season' | 'players' | 'teams' | 'champions'>;

/* ─── Tunables ─── */

/** This many seasons with the team makes a franchise great on its own. */
export const GREAT_SEASONS = 5;
/** A top-3 spot on a franchise career board counts once he has been here this long. */
export const GREAT_BOARD_SEASONS = 3;
/** A title counts for a player who appeared in at least this many games that season. */
export const GREAT_TITLE_GAMES = 8;
const BOARD_TOP = 3;

export interface FarewellSummary {
  playerId: string;
  name: string;
  position: string;
  age: number;
  jerseyNumber: number | null;
  /** Seasons with the team. For a player the team drafted and never let go this is his whole career, including seasons from before the save. */
  seasons: number;
  /** First and last season with the team that the save has stats for. */
  firstSeason: number | null;
  lastSeason: number | null;
  /** Games and stat line with the team, from the seasons the save has. */
  games: number;
  careerLine: string | null;
  /** True when he was here before the save began, so the line above is not his whole time with the team. */
  lineIsPartial: boolean;
  bestSeason: { season: number; line: string } | null;
  /** Awards won in seasons he played for the team, newest first. */
  awards: { award: string; season: number }[];
  /** Seasons the team won the title with him playing a real part. */
  rings: number[];
  /** Franchise career boards he is in the top three of. */
  boards: { label: string; rank: number; value: number }[];
  /** Why he is a franchise great, in words. Empty when he is not. */
  reasons: string[];
  qualifies: boolean;
  /** His number is already retired by the team (his or someone else's). */
  numberRetired: boolean;
}

interface TeamLine { season: number; stats: PlayerStats }

/** The seasons a player has stats for with one team: the logged ones plus the one in progress. */
export function teamLines(player: Player, teamId: string, season: number): TeamLine[] {
  const out: TeamLine[] = [];
  let currentLogged = false;
  for (const e of player.seasonLog ?? []) {
    if (!e?.stats) continue;
    if (e.season === season) currentLogged = true;
    if (e.teamId === teamId && e.stats.gamesPlayed > 0) out.push({ season: e.season, stats: e.stats });
  }
  if (!currentLogged && player.stats?.gamesPlayed > 0 && (player.seasonTeamId ?? player.teamId) === teamId) {
    out.push({ season, stats: player.stats });
  }
  return out.sort((a, b) => a.season - b.season);
}

/** Drafted by the team and never acquired any other way: his whole career was here. */
function careerLong(player: Player, teamId: string): boolean {
  return player.draftTeamId === teamId && (player.acquiredVia == null || player.acquiredVia === 'draft' || player.acquiredVia === 'initial');
}

/** He has played for this team: now, in a season the save has, or as its own draft pick. */
export function playedForTeam(player: Player, teamId: string, season: number): boolean {
  return player.teamId === teamId || player.draftTeamId === teamId || teamLines(player, teamId, season).length > 0;
}

function sum(lines: TeamLine[]): PlayerStats | null {
  if (!lines.length) return null;
  const total: Record<string, number> = {};
  for (const l of lines) {
    for (const [k, v] of Object.entries(l.stats)) {
      if (typeof v === 'number') total[k] = (total[k] ?? 0) + v;
    }
  }
  return total as unknown as PlayerStats;
}

/** A board label mid-sentence: "Total TDs" becomes "total TDs". */
export const boardWords = (label: string) => label.replace(/\b[A-Z][a-z]+/g, w => w.toLowerCase());
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What the farewell screen shows for one player and one team, or null when he never played for it. */
export function farewellSummary(state: FarewellState, playerId: string, teamId: string): FarewellSummary | null {
  const player = state.players.find(p => p.id === playerId);
  const team = state.teams.find(t => t.id === teamId);
  if (!player || !team) return null;
  const lines = teamLines(player, teamId, state.season);
  if (!lines.length && !playedForTeam(player, teamId, state.season)) return null;

  const whole = careerLong(player, teamId);
  // `experience` counts finished seasons, so a retiring player's last one is on top of it.
  const careerSeasons = (player.experience ?? 0) + (player.stats?.gamesPlayed > 0 ? 1 : 0);
  const seasons = whole ? Math.max(lines.length, careerSeasons) : lines.length;
  const total = sum(lines);
  const teamSeasons = new Set(lines.map(l => l.season));

  let best: TeamLine | null = null;
  let bestScore = -Infinity;
  for (const l of lines) {
    const score = allLeagueScore({ ...player, stats: l.stats });
    if (score > bestScore) { bestScore = score; best = l; }
  }
  const bestLine = best && lines.length > 1 ? seasonLine(player, best.stats) : null;

  const awards = (player.awards ?? [])
    .filter(a => teamSeasons.has(a.season))
    .sort((a, b) => b.season - a.season || a.award.localeCompare(b.award));
  const rings = state.champions
    .filter(c => c.teamId === teamId && (lines.find(l => l.season === c.season)?.stats.gamesPlayed ?? 0) >= GREAT_TITLE_GAMES)
    .map(c => c.season)
    .sort((a, b) => a - b);

  const boards = careerRecords(state.players, { currentSeason: state.season, teamId, limit: BOARD_TOP })
    .flatMap(board => {
      const rank = board.entries.findIndex(e => e.playerId === playerId);
      return rank >= 0 ? [{ label: board.label, rank: rank + 1, value: board.entries[rank].value }] : [];
    });

  const reasons: string[] = [];
  if (seasons >= GREAT_SEASONS) reasons.push(`${plural(seasons, 'season')} with the ${team.name}`);
  if (rings.length) reasons.push(rings.length === 1 ? `${rings[0]} champion` : `${rings.length}-time champion`);
  if (awards.some(a => a.award === 'MVP')) reasons.push('League MVP');
  if (seasons >= GREAT_BOARD_SEASONS && boards.length) {
    const top = [...boards].sort((a, b) => a.rank - b.rank)[0];
    reasons.push(top.rank === 1 ? `Franchise leader in ${boardWords(top.label)}` : `Top three in franchise ${boardWords(top.label)}`);
  }

  return {
    playerId,
    name: `${player.firstName} ${player.lastName}`,
    position: player.position,
    age: player.age,
    jerseyNumber: player.jerseyNumber ?? null,
    seasons,
    firstSeason: lines[0]?.season ?? null,
    lastSeason: lines[lines.length - 1]?.season ?? null,
    games: total?.gamesPlayed ?? 0,
    careerLine: total ? seasonLine(player, total) : null,
    lineIsPartial: whole && careerSeasons > lines.length,
    bestSeason: best && bestLine ? { season: best.season, line: bestLine } : null,
    awards,
    rings,
    boards,
    reasons,
    qualifies: reasons.length > 0,
    numberRetired: player.jerseyNumber != null && (team.retiredNumbers ?? []).some(r => r.number === player.jerseyNumber),
  };
}

/**
 * The players who just retired off a team and get a farewell: franchise
 * greats only, the longest-serving first. `retiredIds` are the players the
 * offseason just retired; `before` is the league before it did.
 */
export function farewellsFor(before: Player[], after: FarewellState, retiredIds: Iterable<string>, teamId: string | null | undefined): string[] {
  if (!teamId) return [];
  const wasOnTeam = new Set(before.filter(p => p.teamId === teamId).map(p => p.id));
  return [...retiredIds]
    .filter(id => wasOnTeam.has(id))
    .map(id => farewellSummary(after, id, teamId))
    .filter((s): s is FarewellSummary => !!s && s.qualifies)
    .sort((a, b) => b.seasons - a.seasons || b.reasons.length - a.reasons.length || a.playerId.localeCompare(b.playerId))
    .map(s => s.playerId);
}
