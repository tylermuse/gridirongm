/**
 * Which games a per-game number can honestly be divided by.
 *
 * A real-season league is created from the shipped roster file, which carries
 * the real results so far as SCORES ONLY (see lib/league/importSeason.ts):
 * those games are 'played' with a final score and an empty box score. Points
 * for and against live on `team.record` and cover every game. Rebounds,
 * assists, steals, blocks, shooting and every player line come from box
 * scores, so they only cover the games that have one.
 *
 * Dividing a box-score total by all games played understates it (a team that
 * is 24-3 after three simmed games read "RPG 5.4"). Everything here is derived
 * from `league.games` at read time. Nothing is stored, so any save works.
 */

import type { BaseGameResult, BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';

type GameResult = BaseGameResult<BasketballStats>;
type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** The empty-state line for cards that have no box-score numbers yet. True on
 *  a 0-0 team and on a 14-10 team whose games so far are real results. */
export const STATS_START_COPY = 'Stats start with your first game.';

/** True when the game carries at least one player line. */
export function hasBoxScore(g: Pick<GameResult, 'boxScores'>): boolean {
  const box = g.boxScores as Record<string, unknown> | undefined;
  if (!box) return false;
  for (const k in box) if (Object.prototype.hasOwnProperty.call(box, k)) return true;
  return false;
}

function isPlayoffGame(g: GameResult): boolean {
  return !!(g.sportData as { isPlayoff?: boolean } | undefined)?.isPlayoff;
}

function dayOfGame(g: GameResult): number | null {
  const d = (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason;
  return typeof d === 'number' && Number.isFinite(d) ? d : null;
}

export interface LeagueStatBasis {
  /** Regular-season games that have a box score, per team id. */
  statGames: Map<string, number>;
  /** Regular-season games played with a score but no box score, per team id. */
  scoreOnlyGames: Map<string, number>;
  /** The first day of the season that has box scores, or null when none do. */
  firstStatDay: number | null;
}

/** One pass over the schedule: the box-score basis for every team. */
export function leagueStatBasis(league: LeagueState): LeagueStatBasis {
  const statGames = new Map<string, number>();
  const scoreOnlyGames = new Map<string, number>();
  let firstStatDay: number | null = null;
  const bump = (m: Map<string, number>, id: string) => m.set(id, (m.get(id) ?? 0) + 1);

  for (const g of league.games as GameResult[]) {
    if (g.status !== 'played' || isPlayoffGame(g)) continue;
    if (hasBoxScore(g)) {
      bump(statGames, g.homeTeamId);
      bump(statGames, g.awayTeamId);
      const day = dayOfGame(g);
      if (day != null && (firstStatDay == null || day < firstStatDay)) firstStatDay = day;
    } else {
      bump(scoreOnlyGames, g.homeTeamId);
      bump(scoreOnlyGames, g.awayTeamId);
    }
  }
  return { statGames, scoreOnlyGames, firstStatDay };
}

/**
 * - `none`     no games played at all (0-0).
 * - `pending`  games played, none of them with a box score yet.
 * - `partial`  some games with a box score, some without.
 * - `full`     every game played has a box score (a normal league).
 */
export type StatBasisKind = 'none' | 'pending' | 'partial' | 'full';

export interface TeamStatBasis {
  kind: StatBasisKind;
  /** Games that have box scores: the divisor for every box-score per-game number. */
  statGames: number;
  /** Games with a score only. */
  scoreOnlyGames: number;
  /** The league's first day with box scores, set only while this team's
   *  numbers cover part of its season (`partial`). Null otherwise. */
  sinceDay: number | null;
}

export function teamStatBasis(
  league: LeagueState,
  teamId: string,
  basis: LeagueStatBasis = leagueStatBasis(league),
): TeamStatBasis {
  const statGames = basis.statGames.get(teamId) ?? 0;
  const scoreOnlyGames = basis.scoreOnlyGames.get(teamId) ?? 0;
  const kind: StatBasisKind = statGames === 0
    ? (scoreOnlyGames === 0 ? 'none' : 'pending')
    : (scoreOnlyGames === 0 ? 'full' : 'partial');
  return { kind, statGames, scoreOnlyGames, sinceDay: kind === 'partial' ? basis.firstStatDay : null };
}

/** "Since day 54" while a team's box-score numbers cover part of its season. */
export function sinceDayNote(b: TeamStatBasis): string | null {
  if (b.kind !== 'partial') return null;
  return b.sinceDay != null ? `Since day ${b.sinceDay}` : `Last ${b.statGames} game${b.statGames === 1 ? '' : 's'}`;
}

/** Average box-score games per team: the fair yardstick for "played enough
 *  games to qualify" rules, which compare against player games from box scores. */
export function averageStatGames(league: LeagueState, basis: LeagueStatBasis = leagueStatBasis(league)): number {
  const n = league.teams.length;
  if (n === 0) return 0;
  let total = 0;
  for (const t of league.teams) total += basis.statGames.get(t.id) ?? 0;
  return total / n;
}
