/**
 * What the live game page shows around the game itself: the pregame show's fact
 * sheet, the two teams' national ranks, and the week's other scores.
 *
 * No React here, and nothing is saved: every function reads the league as it
 * stands before the week is played.
 */
import type { MatchupRankRow } from '@bs/sport-football/components/GameDayPanels';
import { HOME_FIELD_OVR, pregamePlayerFacts, type PregameFacts, type PregamePlayer, type PregameTeamFacts } from '@bs/sport-football/sim/pregameShow';
import { emptyStats, type PlayerStats } from '@bs/sport-football/types';
import type { LiveSetup } from './liveGame';
import { rngFor } from './random';
import { rankPrograms } from './rankings';
import { healWeek, playGames, type PlayedLive } from './simWeek';
import type { CollegePlayer, Game, LeagueState, Program } from './types';

/** A colour that reads on the page: a school's near-white primary gives way to its second colour. */
export function teamColor(p: Program): string {
  const lum = (hex: string) => (0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)) / 255;
  return lum(p.primaryColor) > 0.75 ? p.secondaryColor : p.primaryColor;
}

// ---------------------------------------------------------------------------
// The season so far, team by team
// ---------------------------------------------------------------------------

interface TeamNumbers {
  games: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  passYards: number;
  rushYards: number;
  /** Positive for wins in a row, negative for losses in a row. */
  streak: number;
}

function seasonNumbers(state: LeagueState): Map<string, TeamNumbers> {
  const out = new Map<string, TeamNumbers>();
  const row = (id: string) => {
    let n = out.get(id);
    if (!n) { n = { games: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, passYards: 0, rushYards: 0, streak: 0 }; out.set(id, n); }
    return n;
  };
  const played = state.games.filter(g => g.season === state.meta.season && g.played).sort((a, b) => a.week - b.week);
  for (const g of played) {
    for (const side of ['home', 'away'] as const) {
      const n = row(side === 'home' ? g.homeId : g.awayId);
      const scored = side === 'home' ? g.homeScore : g.awayScore, allowed = side === 'home' ? g.awayScore : g.homeScore;
      const won = scored > allowed;
      n.games++; n.pointsFor += scored; n.pointsAgainst += allowed;
      if (won) n.wins++; else n.losses++;
      n.streak = won ? Math.max(1, n.streak + 1) : Math.min(-1, n.streak - 1);
      n.passYards += g[side]?.passYards ?? 0; n.rushYards += g[side]?.rushYards ?? 0;
    }
  }
  return out;
}

/** The four categories BS Football's ranks card shows. */
const METRICS: { key: 'ppg' | 'passYpg' | 'rushYpg' | 'ptsAllowed'; label: string; lowerIsBetter?: boolean; value: (n: TeamNumbers) => number; digits: number }[] = [
  { key: 'ppg', label: 'PPG', value: n => n.pointsFor / n.games, digits: 1 },
  { key: 'passYpg', label: 'Pass Y/G', value: n => n.passYards / n.games, digits: 0 },
  { key: 'rushYpg', label: 'Rush Y/G', value: n => n.rushYards / n.games, digits: 0 },
  { key: 'ptsAllowed', label: 'Pts Allowed', lowerIsBetter: true, value: n => n.pointsAgainst / n.games, digits: 1 },
];

/** A team's place in one category among every team that has played (1 is best; ties share the better place). */
function rankIn(mine: TeamNumbers, metric: (typeof METRICS)[number], all: TeamNumbers[]): number {
  const value = metric.value(mine);
  let better = 0;
  for (const other of all) {
    if (other === mine) continue;
    const theirs = metric.value(other);
    if (metric.lowerIsBetter ? theirs < value : theirs > value) better++;
  }
  return better + 1;
}

/** The ranks card for the two teams. Null until both have played a game: a rank of nothing says nothing. */
export function matchupRanks(state: LeagueState, setup: LiveSetup): { rows: MatchupRankRow[]; teamCount: number } | null {
  const numbers = seasonNumbers(state);
  const home = numbers.get(setup.game.homeId), away = numbers.get(setup.game.awayId);
  if (!home || !away) return null;
  const all = [...numbers.values()];
  const side = (n: TeamNumbers, m: (typeof METRICS)[number]) => ({ rank: rankIn(n, m, all), text: m.value(n).toFixed(m.digits) });
  return { rows: METRICS.map(m => ({ key: m.key, label: m.label, away: side(away, m), home: side(home, m) })), teamCount: all.length };
}

// ---------------------------------------------------------------------------
// Pregame show
// ---------------------------------------------------------------------------

/** The fact sheet Marcus and Tony work from: both teams' records, ranks and leading players. */
export function collegePregameFacts(state: LeagueState, setup: LiveSetup): PregameFacts {
  const { meta } = state;
  const numbers = seasonNumbers(state);
  const all = [...numbers.values()];
  // Who is healthy this week: the same week of healing the live game was dressed with.
  const healed = setup.week > 1 ? healWeek(state.players).playersById : new Map(state.players.map(p => [p.id, p] as [string, CollegePlayer]));
  const lines = new Map(state.playerSeasonStats.filter(r => r.season === meta.season).map(r => [r.playerId, r]));
  const sheet = (p: CollegePlayer): PregamePlayer => ({
    id: p.id, firstName: p.firstName, lastName: p.lastName, position: p.position, injury: p.injury, ratings: p.ratings,
    stats: { ...emptyStats(), ...lines.get(p.id) } as PlayerStats,
  });
  const everyone: PregamePlayer[] = [];
  const rosters = new Map<string, PregamePlayer[]>();
  for (const p of healed.values()) {
    if (!p.teamId) continue;
    const s = sheet(p);
    everyone.push(s);
    if (p.teamId === setup.game.homeId || p.teamId === setup.game.awayId) rosters.set(p.teamId, [...(rosters.get(p.teamId) ?? []), s]);
  }
  const team = (program: Program, depthChart: LiveSetup['home']['depthChart']): PregameTeamFacts => {
    const n = numbers.get(program.id);
    const rank = (key: (typeof METRICS)[number]['key']) => rankIn(n!, METRICS.find(m => m.key === key)!, all);
    return {
      id: program.id, city: program.school, name: program.nickname, abbr: program.abbreviation,
      record: `${n?.wins ?? 0}-${n?.losses ?? 0}`, wins: n?.wins ?? 0, losses: n?.losses ?? 0, streak: n?.streak ?? 0,
      playoffRun: [], gamesPlayed: n?.games ?? 0,
      ppg: n ? Math.round((n.pointsFor / n.games) * 10) / 10 : 0,
      papg: n ? Math.round((n.pointsAgainst / n.games) * 10) / 10 : 0,
      ranks: n ? { ppg: rank('ppg'), passYpg: rank('passYpg'), rushYpg: rank('rushYpg'), ptsAllowed: rank('ptsAllowed') } : null,
      ...pregamePlayerFacts({ depthChart }, rosters.get(program.id) ?? [], everyone),
    };
  };
  const home = team(setup.homeProgram, setup.home.depthChart), away = team(setup.awayProgram, setup.away.depthChart);
  return {
    gameId: setup.game.id, season: setup.season, week: setup.week, isPlayoff: false,
    leagueSize: Math.max(1, all.length),
    home, away,
    homeEdge: Math.round((home.starterOvr - away.starterOvr + (setup.game.neutral ? 0 : HOME_FIELD_OVR)) * 10) / 10,
    scope: 'the country',
  };
}

// ---------------------------------------------------------------------------
// Around the league: the week's other games
// ---------------------------------------------------------------------------

/** One other game of the week: each side's score at the end of each quarter (the fourth is the final). */
export interface WeekScore {
  id: string;
  away: { abbr: string; color: string; byQuarter: number[] };
  home: { abbr: string; color: string; byQuarter: number[] };
  /** A game in the user's own conference. */
  highlight: boolean;
}

/** How many other games the page lists. */
const WEEK_SCORES_SHOWN = 16;

function byQuarter(game: Game, result: Pick<PlayedLive, 'homeScore' | 'awayScore' | 'scoringPlays'>): { home: number[]; away: number[] } {
  const home = [0, 0, 0, 0], away = [0, 0, 0, 0];
  for (const p of result.scoringPlays ?? []) {
    const q = Math.min(4, Math.max(1, p.quarter)) - 1;
    if (p.teamId === game.homeId) home[q] += p.points; else if (p.teamId === game.awayId) away[q] += p.points;
  }
  for (let i = 1; i < 4; i++) { home[i] += home[i - 1]; away[i] += away[i - 1]; }
  if (home[3] === result.homeScore && away[3] === result.awayScore) return { home, away };
  // The scoring summary does not add up to the final: spread the final evenly instead.
  const spread = (total: number) => [1, 2, 3, 4].map(q => (q === 4 ? total : Math.round((total * q) / 4)));
  return { home: spread(result.homeScore), away: spread(result.awayScore) };
}

/**
 * The scores the rest of the week will have, worked out before the week is played. It runs the week sim's own
 * game loop with the week sim's own dice, so these are the scores `simWeek` records once the live game is in.
 * Listed: the user's conference first, then the games with the best-ranked teams.
 */
export function weekScores(state: LeagueState, setup: LiveSetup): WeekScore[] {
  const { meta } = state;
  const week = setup.week;
  const { changed, playersById } = week > 1 ? healWeek(state.players) : { changed: new Map<string, CollegePlayer>(), playersById: new Map(state.players.map(p => [p.id, p])) };
  const games = state.games.filter(g => g.season === meta.season && g.week === week && !g.played);
  const results = new Map<string, { home: number[]; away: number[] }>();
  playGames(
    state, games, playersById, changed, rngFor(meta.seed, meta.season, week, 'sim'), rngFor(meta.seed, meta.season, week, 'injuries'),
    { gameId: setup.game.id, homeScore: 0, awayScore: 0, playerStats: {} },
    (game, result) => { if (game.id !== setup.game.id) results.set(game.id, byQuarter(game, result)); },
  );

  const programs = new Map(state.programs.map(p => [p.id, p]));
  const rank = rankPrograms(state).rank;
  const mine = (setup.userSide === 'home' ? setup.homeProgram : setup.awayProgram).conference;
  const place = (id: string) => rank.get(id) ?? 999;
  const side = (p: Program, scores: number[]) => ({ abbr: place(p.id) <= 25 ? `#${place(p.id)} ${p.abbreviation}` : p.abbreviation, color: teamColor(p), byQuarter: scores });
  const listed: (WeekScore & { best: number })[] = [];
  for (const g of games) {
    const r = results.get(g.id), home = programs.get(g.homeId), away = programs.get(g.awayId);
    if (!r || !home || !away) continue;
    const highlight = home.conference === mine || away.conference === mine;
    const best = Math.min(place(g.homeId), place(g.awayId));
    if (!highlight && best > 25) continue;
    listed.push({ id: g.id, away: side(away, r.away), home: side(home, r.home), highlight, best });
  }
  return listed
    .sort((a, b) => Number(b.highlight) - Number(a.highlight) || a.best - b.best)
    .slice(0, WEEK_SCORES_SHOWN)
    .map(({ id, away, home, highlight }) => ({ id, away, home, highlight }));
}
