/**
 * Big Moments: what the champion screen and its share image say.
 *
 * Pure. Built from the league as it stands right after the title game, for
 * the user's team only.
 */

import type { LeagueState, PlayerStats } from '@/types';

export interface ChampionPathStep {
  round: number;
  label: string;
  /** No game: the 1 seed sat out the Wild Card round. */
  bye: boolean;
  opponentAbbr?: string;
  opponentName?: string;
  userScore?: number;
  oppScore?: number;
}

export interface ChampionSummary {
  season: number;
  teamId: string;
  city: string;
  name: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  /** Regular-season record, "13-4" or "12-4-1". */
  record: string;
  path: ChampionPathStep[];
  mvp: { name: string; position: string; line: string } | null;
  /** Titles this team has won in this league, this one included. */
  titleCount: number;
  /** "Your 2nd title" / "Your first title". */
  titleLine: string;
}

export type ChampionState = Pick<
  LeagueState,
  'season' | 'userTeamId' | 'teams' | 'players' | 'schedule' | 'playoffBracket' | 'champions' | 'finalsMvpPlayerId'
>;

const ROUND_LABELS: Record<number, string> = {
  1: 'Wild Card',
  2: 'Divisional',
  3: 'Conference',
  4: 'Championship',
};

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** The two or three numbers that tell a player's title game, by what he did most. */
export function mvpStatLine(stats: Partial<PlayerStats> | undefined): string {
  if (!stats) return '';
  const n = (v: number | undefined) => v ?? 0;
  const parts: string[] = [];
  const td = (count: number) => `${count} TD${count === 1 ? '' : 's'}`;
  if (n(stats.passYards) >= 100) {
    parts.push(`${n(stats.passYards)} pass yds`, td(n(stats.passTDs)));
    if (n(stats.rushYards) >= 30) parts.push(`${n(stats.rushYards)} rush yds`);
  } else if (n(stats.rushYards) >= n(stats.receivingYards) && n(stats.rushYards) >= 40) {
    parts.push(`${n(stats.rushYards)} rush yds`, td(n(stats.rushTDs) + n(stats.receivingTDs)));
  } else if (n(stats.receivingYards) >= 40) {
    parts.push(`${n(stats.receivingYards)} rec yds`, td(n(stats.receivingTDs) + n(stats.rushTDs)));
  } else {
    if (n(stats.tackles)) parts.push(`${n(stats.tackles)} tackles`);
    if (n(stats.sacks)) parts.push(`${n(stats.sacks)} sack${n(stats.sacks) === 1 ? '' : 's'}`);
    if (n(stats.defensiveINTs)) parts.push(`${n(stats.defensiveINTs)} INT`);
  }
  return parts.join(', ');
}

/** Null unless the user's team holds this season's title. */
export function buildChampionSummary(state: ChampionState): ChampionSummary | null {
  const team = state.teams.find(t => t.id === state.userTeamId);
  if (!team) return null;
  if (!state.champions.some(c => c.season === state.season && c.teamId === team.id)) return null;

  const games = (state.playoffBracket ?? [])
    .filter(m => m.winnerId && (m.homeTeamId === team.id || m.awayTeamId === team.id))
    .sort((a, b) => a.round - b.round);

  const path: ChampionPathStep[] = [];
  if (games.length && games[0].round > 1) {
    path.push({ round: 1, label: ROUND_LABELS[1], bye: true });
  }
  for (const m of games) {
    const userIsHome = m.homeTeamId === team.id;
    const opp = state.teams.find(t => t.id === (userIsHome ? m.awayTeamId : m.homeTeamId));
    path.push({
      round: m.round,
      label: ROUND_LABELS[m.round] ?? `Round ${m.round}`,
      bye: false,
      opponentAbbr: opp?.abbreviation,
      opponentName: opp?.name,
      userScore: (userIsHome ? m.homeScore : m.awayScore) ?? undefined,
      oppScore: (userIsHome ? m.awayScore : m.homeScore) ?? undefined,
    });
  }

  const mvpPlayer = state.finalsMvpPlayerId ? state.players.find(p => p.id === state.finalsMvpPlayerId) : undefined;
  const titleGame = state.schedule.find(g => g.id === 'championship' && g.played && g.season === state.season);
  const mvp = mvpPlayer
    ? {
      name: `${mvpPlayer.firstName} ${mvpPlayer.lastName}`,
      position: mvpPlayer.position,
      line: mvpStatLine(titleGame?.playerStats[mvpPlayer.id]),
    }
    : null;

  const titleCount = state.champions.filter(c => c.teamId === team.id).length;
  const r = team.record;

  return {
    season: state.season,
    teamId: team.id,
    city: team.city,
    name: team.name,
    abbreviation: team.abbreviation,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    record: r.ties ? `${r.wins}-${r.losses}-${r.ties}` : `${r.wins}-${r.losses}`,
    path,
    mvp,
    titleCount,
    titleLine: titleCount <= 1 ? 'Your first title' : `Your ${ordinal(titleCount)} title`,
  };
}

/** One line per round for the share image and the screen: "Divisional  W 27-20 vs GB". */
export function pathLine(step: ChampionPathStep): string {
  if (step.bye) return 'Bye';
  return `W ${step.userScore ?? '?'}-${step.oppScore ?? '?'} vs ${step.opponentAbbr ?? '???'}`;
}
