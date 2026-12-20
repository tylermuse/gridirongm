/**
 * Team leaders + league-rank context (spec 2.3 + 2.0).
 *
 * Per-category team leaders (with an Age·OVR·POT meta line) and the league rank
 * of a team's headline stats (PPG, Opp PPG, differential) among all teams.
 * Pure derivation from box scores + records; nothing persisted.
 */

import { regularSeasonStatsByPlayer } from '../stats/seasonStats';
import { computeLeagueStatRanks, type StatCategory } from '../stats/leagueRank';
import { leagueStatBasis } from '../stats/statBasis';
import type { BasketballPlayer, BasketballTeam, BasketballStats } from '@bs/sport-basketball';
import type { BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings } from '@bs/sport-basketball';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

export interface RankedStat { value: number; rank: number; of: number }

function teamPpg(t: BasketballTeam): number {
  const gp = t.record.wins + t.record.losses + (t.record.otherResults ?? 0);
  return gp > 0 ? t.record.pointsFor / gp : 0;
}
function teamOppPpg(t: BasketballTeam): number {
  const gp = t.record.wins + t.record.losses + (t.record.otherResults ?? 0);
  return gp > 0 ? t.record.pointsAgainst / gp : 0;
}

/** 1 = best. `lowerIsBetter` ranks ascending (used for points allowed). */
function rankOf(values: number[], value: number, lowerIsBetter = false): number {
  const sorted = [...values].sort((a, b) => (lowerIsBetter ? a - b : b - a));
  return sorted.indexOf(value) + 1;
}

export interface TeamStatRanks {
  ppg: RankedStat; oppPpg: RankedStat; diff: RankedStat;
  /** Box-score stats, per game that HAS a box score. `rank` is 0 (unranked)
   *  while the team has no such game; `of` counts the teams that do. */
  rpg: RankedStat; apg: RankedStat; spg: RankedStat; bpg: RankedStat;
  /** The divisor behind rpg/apg/spg/bpg for this team. */
  statGames: number;
}

export function teamStatRanks(league: LeagueState, team: BasketballTeam): TeamStatRanks {
  const teams = league.teams as BasketballTeam[];
  const of = teams.length;
  const ppgs = teams.map(teamPpg);
  const oppPpgs = teams.map(teamOppPpg);
  const diffs = teams.map(t => teamPpg(t) - teamOppPpg(t));
  const ppg = teamPpg(team), oppPpg = teamOppPpg(team), diff = ppg - oppPpg;

  // Team rebounds/assists/etc. aren't on team.record — aggregate from box
  // scores, and divide by the games that have one. Real results imported as
  // scores only count on the record but carry no player lines, so the record's
  // games would understate every one of these.
  const stats = regularSeasonStatsByPlayer(league);
  const basis = leagueStatBasis(league);
  const statGamesOf = (t: BasketballTeam) => basis.statGames.get(t.id) ?? 0;
  const perGameTeam = (t: BasketballTeam, pick: (s: BasketballStats) => number): number => {
    let tot = 0;
    for (const id of t.playerIds) { const s = stats.get(id as never); if (s) tot += pick(s); }
    const gp = statGamesOf(t);
    return gp > 0 ? tot / gp : 0;
  };
  // Like with like: only teams that have box-score games are ranked.
  const rankedTeams = teams.filter(t => statGamesOf(t) > 0);
  const ranked = (pick: (s: BasketballStats) => number): RankedStat => {
    const v = perGameTeam(team, pick);
    if (statGamesOf(team) === 0) return { value: 0, rank: 0, of: rankedTeams.length };
    const vals = rankedTeams.map(t => perGameTeam(t, pick));
    return { value: v, rank: rankOf(vals, v), of: rankedTeams.length };
  };

  return {
    ppg: { value: ppg, rank: rankOf(ppgs, ppg), of },
    oppPpg: { value: oppPpg, rank: rankOf(oppPpgs, oppPpg, true), of },
    diff: { value: diff, rank: rankOf(diffs, diff), of },
    rpg: ranked(s => s.totalRebounds),
    apg: ranked(s => s.assists),
    spg: ranked(s => s.steals),
    bpg: ranked(s => s.blocks),
    statGames: statGamesOf(team),
  };
}

export interface LeaderLine {
  category: string;
  player: BasketballPlayer;
  value: number;
  unit: string;
  meta: string;
  /** League rank for this stat (1 = leader), or null if unranked / unqualified. */
  rank: number | null;
  /** Qualified-player denominator for the rank. */
  of: number;
}

function metaOf(p: BasketballPlayer): string {
  const pot = p.development?.potential ?? p.ratings.overall;
  return `Age ${p.age} · OVR ${p.ratings.overall} · POT ${pot}`;
}

/** The user team's leader in each headline category, with a meta line. */
export function teamLeaders(league: LeagueState, team: BasketballTeam): LeaderLine[] {
  const stats = regularSeasonStatsByPlayer(league);
  const players = league.players as Record<string, BasketballPlayer>;
  const roster = team.playerIds.map(id => players[id]).filter((p): p is BasketballPlayer => !!p);

  const best = (perGame: (s: BasketballStats) => number): { player: BasketballPlayer; value: number } | null => {
    let top: { player: BasketballPlayer; value: number } | null = null;
    for (const p of roster) {
      const s = stats.get(p.id as never);
      if (!s || s.gamesPlayed === 0) continue;
      const v = perGame(s);
      if (!top || v > top.value) top = { player: p, value: v };
    }
    return top;
  };

  const ranks = computeLeagueStatRanks(league);
  const out: LeaderLine[] = [];
  const add = (category: string, unit: string, cat: StatCategory, pick: (s: BasketballStats) => number) => {
    const b = best(pick);
    if (b) out.push({ category, player: b.player, value: b.value, unit, meta: metaOf(b.player), rank: ranks.rank(b.player.id, cat), of: ranks.of });
  };
  add('Points', 'PPG', 'ppg', s => s.points / s.gamesPlayed);
  add('Rebounds', 'RPG', 'rpg', s => s.totalRebounds / s.gamesPlayed);
  add('Assists', 'APG', 'apg', s => s.assists / s.gamesPlayed);
  add('Defense', 'STK', 'stk', s => (s.steals + s.blocks) / s.gamesPlayed);
  return out;
}
