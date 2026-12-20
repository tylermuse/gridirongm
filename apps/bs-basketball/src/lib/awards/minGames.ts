/**
 * How many games a player needs to qualify for a season award.
 *
 * A full fictional season is 82 games and asks for 50 (20 for a rookie). A
 * real-season league opens with the results so far imported as SCORES ONLY
 * (see lib/stats/statBasis.ts): nobody has a box score for those games, so a
 * player's games played only count from the first simmed game. Holding such a
 * league to a flat 50 would leave a player room to miss a handful of games at
 * most. Instead the bar keeps the same share (50/82, 20/82) of the games this
 * season can give a player a box score: the regular-season games already
 * played with one, plus the regular-season games still to play. A full
 * fictional season therefore still asks for exactly 50 and 20, and a league
 * whose teams have 58 box-score games asks for 35 and 14.
 *
 * Teams in an imported season have played slightly different numbers of real
 * games, so their box-score totals differ by a game or two. The league uses the
 * median team's total, so one odd team (a short real schedule, a commissioner
 * edit) cannot move everyone's bar.
 *
 * The bar is fixed for the whole season (it counts games still to come), so a
 * league's award eligibility does not shift as the season goes on. Everything
 * is derived from `league.games` at read time; nothing is stored.
 *
 * Every season-award rule (MVP and the engine's other awards, All-League,
 * All-Defensive, All-Rookie) reads its bar from here, so the awards page, the
 * ceremony, the recap and the season history agree.
 */

import type { BaseGameResult, BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';
import { hasBoxScore } from '../stats/statBasis';

type GameResult = BaseGameResult<BasketballStats>;
type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** A full fictional regular season. */
export const FULL_SEASON_GAMES = 82;
/** Games a player needs over a full season to win a season award. */
export const FULL_SEASON_MIN_GAMES = 50;
/** Games a first-year player needs over a full season for All-Rookie. */
export const FULL_SEASON_MIN_ROOKIE_GAMES = 20;

export interface AwardMinGames {
  /** The median team's box-score games this season (played + still to play). */
  seasonStatGames: number;
  /** Games needed for MVP / DPOY / ROY / 6MOY / MIP, All-League, All-Defensive. */
  minGames: number;
  /** Games a rookie needs for All-Rookie. */
  minRookieGames: number;
}

function isPlayoffGame(g: GameResult): boolean {
  return !!(g.sportData as { isPlayoff?: boolean } | undefined)?.isPlayoff;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * The regular-season games a typical team can have a box score for this
 * season: played games with a box score plus games not yet played. Score-only
 * games (an imported real season's results so far) do not count.
 */
export function seasonStatGames(league: LeagueState): number {
  const perTeam = new Map<string, number>();
  for (const t of league.teams) perTeam.set(t.id, 0);
  const bump = (id: string) => { if (perTeam.has(id)) perTeam.set(id, (perTeam.get(id) ?? 0) + 1); };
  for (const g of league.games as GameResult[]) {
    if (isPlayoffGame(g)) continue;
    const counts = g.status === 'played' ? hasBoxScore(g) : true;
    if (!counts) continue;
    bump(g.homeTeamId);
    bump(g.awayTeamId);
  }
  return median([...perTeam.values()]);
}

/**
 * The bar for a season with `games` box-score games a team, keeping the full
 * season's 50/82 and 20/82. Never below 1, so a season with no box scores at
 * all qualifies nobody rather than everybody.
 */
export function scaledMinGames(games: number): { minGames: number; minRookieGames: number } {
  const scale = (full: number) => Math.max(1, Math.round((Math.max(0, games) * full) / FULL_SEASON_GAMES));
  return { minGames: scale(FULL_SEASON_MIN_GAMES), minRookieGames: scale(FULL_SEASON_MIN_ROOKIE_GAMES) };
}

/** The award eligibility bar for this league's current season. */
export function awardMinGames(league: LeagueState): AwardMinGames {
  const games = seasonStatGames(league);
  return { seasonStatGames: games, ...scaledMinGames(games) };
}
