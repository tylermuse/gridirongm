/**
 * Pregame Show — Marcus Cole + Tony Blaze break down a matchup before kickoff.
 *
 * The show itself (`generateTemplatedPregame`) and the player half of its fact sheet live in
 * @bs/sport-football/sim/pregameShow, shared with BS College Football. This file is the BS Football half:
 * `buildPregameFacts` is the only place that reads rosters/teams.
 */

import type { Player, PlayoffMatchup, Team } from '@/types';
import { buildMatchupMetrics, rankForMetric } from './matchupRanks';
import { HOME_FIELD_OVR, pregamePlayerFacts, type PregameFacts, type PregameTeamFacts } from '@bs/sport-football/sim/pregameShow';

export * from '@bs/sport-football/sim/pregameShow';

function teamFacts(
  team: Team,
  roster: Player[],
  teams: Team[],
  allPlayers: Player[],
  metrics: ReturnType<typeof buildMatchupMetrics>,
): PregameTeamFacts {
  const r = team.record;
  const gp = r.wins + r.losses + r.ties;
  const m = (key: string) => metrics.find(x => x.key === key)!;
  const ranks = gp > 0 ? {
    ppg: rankForMetric(team, m('ppg'), teams),
    passYpg: rankForMetric(team, m('passypg'), teams),
    rushYpg: rankForMetric(team, m('rushypg'), teams),
    ptsAllowed: rankForMetric(team, m('pa'), teams),
  } : null;

  return {
    id: team.id,
    city: team.city,
    name: team.name,
    abbr: team.abbreviation,
    record: r.ties > 0 ? `${r.wins}-${r.losses}-${r.ties}` : `${r.wins}-${r.losses}`,
    wins: r.wins,
    losses: r.losses,
    streak: r.streak,
    playoffRun: [],
    gamesPlayed: gp,
    ppg: gp > 0 ? Math.round((r.pointsFor / gp) * 10) / 10 : 0,
    papg: gp > 0 ? Math.round((r.pointsAgainst / gp) * 10) / 10 : 0,
    ranks,
    ...pregamePlayerFacts(team, roster, allPlayers),
  };
}

const PLAYOFF_ROUND: Record<number, string> = { 1: 'Wild Card', 2: 'Divisional Round', 3: 'Conference Championship', 4: 'Championship' };

/**
 * The team's record only covers the regular season, and so does its streak.
 * In the playoffs, fold in the games it has already won this postseason:
 * list them, and count them toward the streak (a playoff team that's still
 * alive has won every playoff game it played).
 */
export function playoffAdjusted(f: PregameTeamFacts, gameId: string, bracket: PlayoffMatchup[] | null | undefined, teams: Team[]): PregameTeamFacts {
  const won = (bracket ?? [])
    .filter(m => m.id !== gameId && m.winnerId === f.id && (m.homeTeamId === f.id || m.awayTeamId === f.id))
    .sort((a, b) => a.round - b.round);
  if (won.length === 0) return f;
  const playoffRun = won.map(m => {
    const home = m.homeTeamId === f.id;
    const opp = teams.find(t => t.id === (home ? m.awayTeamId : m.homeTeamId));
    const us = (home ? m.homeScore : m.awayScore) ?? 0;
    const them = (home ? m.awayScore : m.homeScore) ?? 0;
    return `${PLAYOFF_ROUND[m.round] ?? 'Playoffs'}: beat ${opp ? `${opp.city} ${opp.name}` : 'their opponent'} ${us}-${them}`;
  });
  return { ...f, playoffRun, streak: won.length + Math.max(0, f.streak) };
}

export function buildPregameFacts(args: {
  gameId: string;
  season: number;
  week: number;
  isPlayoff: boolean;
  homeTeam: Team;
  awayTeam: Team;
  homePlayers: Player[];
  awayPlayers: Player[];
  /** Whole league, for ranks. */
  teams: Team[];
  players: Player[];
  /** The bracket, for what each team has already won this postseason. */
  playoffBracket?: PlayoffMatchup[] | null;
}): PregameFacts {
  const metrics = buildMatchupMetrics(args.players);
  const withRun = (f: PregameTeamFacts) => playoffAdjusted(f, args.gameId, args.playoffBracket, args.teams);
  const home = withRun(teamFacts(args.homeTeam, args.homePlayers, args.teams, args.players, metrics));
  const away = withRun(teamFacts(args.awayTeam, args.awayPlayers, args.teams, args.players, metrics));
  return {
    gameId: args.gameId,
    season: args.season,
    week: args.week,
    isPlayoff: args.isPlayoff,
    leagueSize: args.teams.length,
    home,
    away,
    homeEdge: Math.round((home.starterOvr - away.starterOvr + HOME_FIELD_OVR) * 10) / 10,
  };
}
