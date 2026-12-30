/**
 * Plays one week of the regular season (docs/college/NEXT-BUILD.md step 8c).
 *
 * Pure: it reads a league and returns a patch. The patch holds stat lines for
 * the players who dressed, the week's games, the user's box score, the
 * standings of the programs that played, the players who got hurt or healed,
 * and the league's meta row. No other player row and no program row is in it.
 *
 * The dice are derived from the league's seed, the season and the week, so a
 * week plays out the same way every time it is simulated from the same league.
 */
import { simulateGame } from '@bs/sport-football/sim/simulate';
import { COLLEGE_RULES, type RuleSet } from '@bs/sport-football/sim/ruleSet';
import { POSITIONS, type GameResult, type Position } from '@bs/sport-football/types';
import { rngFor, withRandom, type Rng } from './random';
import { applyPatch, mergePatches } from './patch';
import { autoRecruit, recruitingWeek, userBoard, type WeekGame } from './recruiting';
import { INJURY_CHANCE_PER_GAME, INJURY_TYPES } from './tuning';
import {
  DRESSED_QUOTA, REGULAR_SEASON_WEEKS,
  type BoxScore, type CollegePlayer, type Game, type GameLeader, type GameTeamLine, type LeaguePatch, type LeagueState,
  type PlayerSeasonStats, type Program, type Standing,
} from './types';

export interface DressedRoster {
  players: CollegePlayer[];
  depthChart: Record<Position, string[]>;
}

const isHurt = (p: CollegePlayer) => !!p.injury && p.injury.weeksLeft > 0;

/**
 * The players a program dresses for a game: at each position the top of the
 * depth chart, healthy players first. Every sim call goes through this, so the
 * sim is never handed all 85.
 */
export function dressedRoster(program: Program, playersById: Map<string, CollegePlayer>): DressedRoster {
  const players: CollegePlayer[] = [];
  const depthChart = {} as Record<Position, string[]>;
  for (const position of POSITIONS) {
    const listed = (program.depthChart[position] ?? []).map(id => playersById.get(id)).filter((p): p is CollegePlayer => !!p && p.teamId === program.id);
    // If a position is so banged up that the healthy players run out, the least-hurt of the rest fill in.
    const group = [...listed.filter(p => !isHurt(p)), ...listed.filter(isHurt)].slice(0, DRESSED_QUOTA[position]);
    players.push(...group);
    depthChart[position] = group.map(p => p.id);
  }
  return { players, depthChart };
}

function teamLine(result: Pick<GameResult, 'playerStats'>, teamId: string, playersById: Map<string, CollegePlayer>): GameTeamLine {
  let passYards = 0, rushYards = 0, interceptions = 0;
  const best: Record<'pass' | 'rush' | 'rec', GameLeader | null> = { pass: null, rush: null, rec: null };
  const consider = (kind: 'pass' | 'rush' | 'rec', id: string, yards: number, tds: number) => {
    if (yards > 0 && (!best[kind] || yards > best[kind]![2])) best[kind] = [id, kind, yards, tds];
  };
  for (const [id, s] of Object.entries(result.playerStats)) {
    if (playersById.get(id)?.teamId !== teamId) continue;
    passYards += s.passYards ?? 0; rushYards += s.rushYards ?? 0; interceptions += s.interceptions ?? 0;
    consider('pass', id, s.passYards ?? 0, s.passTDs ?? 0);
    consider('rush', id, s.rushYards ?? 0, s.rushTDs ?? 0);
    consider('rec', id, s.receivingYards ?? 0, s.receivingTDs ?? 0);
  }
  return { passYards, rushYards, interceptions, leaders: [best.pass, best.rush, best.rec].filter((l): l is GameLeader => !!l) };
}

function rollInjury(rng: Rng): { type: string; weeksLeft: number } {
  const total = INJURY_TYPES.reduce((s, t) => s + t[3], 0);
  let r = rng() * total;
  const [type, least, most] = INJURY_TYPES.find(t => (r -= t[3]) < 0) ?? INJURY_TYPES[0];
  return { type, weeksLeft: least + Math.floor(rng() * (most - least + 1)) };
}

/** The same rules with no home edge, for neutral-site games. */
export const NEUTRAL_RULES: RuleSet = {
  ...COLLEGE_RULES, id: 'college-neutral',
  quickSim: { ...COLLEGE_RULES.quickSim, homeFieldRatingBonus: 0 },
  live: { ...COLLEGE_RULES.live, homeFieldRatingBonus: 0 },
};

/** Everyone who is hurt gets a week closer to playing. Returns the rows that changed and a lookup with them applied. */
export function healWeek(players: CollegePlayer[]): { changed: Map<string, CollegePlayer>; playersById: Map<string, CollegePlayer> } {
  const changed = new Map<string, CollegePlayer>();
  const playersById = new Map<string, CollegePlayer>();
  for (const p of players) {
    if (isHurt(p)) {
      const weeksLeft = p.injury!.weeksLeft - 1;
      const next: CollegePlayer = { ...p, injury: weeksLeft > 0 ? { ...p.injury!, weeksLeft } : null };
      changed.set(p.id, next);
      playersById.set(p.id, next);
    } else {
      playersById.set(p.id, p);
    }
  }
  return { changed, playersById };
}

export interface PlayedGames {
  games: Game[];
  boxScores: BoxScore[];
  playerSeasonStats: PlayerSeasonStats[];
  /** Players hurt in these games, added to (and returned with) the `changedPlayers` passed in. */
  players: CollegePlayer[];
}

/**
 * Plays a set of games, regular season or postseason: the one place a game is
 * simulated. Season stats are added up, each game gets its compact line, the
 * user's games keep a box score, and injuries are rolled.
 */
export function playGames(
  state: LeagueState, games: Game[], playersById: Map<string, CollegePlayer>, changedPlayers: Map<string, CollegePlayer>,
  dice: Rng, injuryDice: Rng,
  /** A game the player already played live (lib/league/liveGame.ts): recorded as played, not simulated. */
  live?: PlayedLive,
  /** Told each game's result as it is played (the live game page reads the week's other scores from this). */
  onResult?: (game: Game, result: Pick<PlayedLive, 'homeScore' | 'awayScore' | 'scoringPlays'>) => void,
): PlayedGames {
  const { meta } = state;
  const programsById = new Map(state.programs.map(p => [p.id, p]));
  const dressed = new Map<string, DressedRoster>();
  const dress = (id: string) => {
    let d = dressed.get(id);
    if (!d) { d = dressedRoster(programsById.get(id)!, playersById); dressed.set(id, d); }
    return d;
  };
  const statRows = new Map<string, PlayerSeasonStats>();
  for (const row of state.playerSeasonStats) if (row.season === meta.season) statRows.set(row.playerId, row);
  const changedStats = new Map<string, PlayerSeasonStats>();
  const played: Game[] = [];
  const boxScores: BoxScore[] = [];

  for (const game of games) {
    const home = dress(game.homeId), away = dress(game.awayId);
    // The shared sim draws from Math.random; lend it these dice.
    const result = live && live.gameId === game.id ? live : withRandom(dice, () => simulateGame(
      { id: game.id, week: game.week, season: meta.season, homeTeamId: game.homeId, awayTeamId: game.awayId, homeScore: 0, awayScore: 0, played: false, playerStats: {} },
      home.players, away.players, 0, 0, 0, false, false, undefined, home.depthChart, away.depthChart, game.neutral ? NEUTRAL_RULES : COLLEGE_RULES,
    ));
    onResult?.(game, result);
    for (const [playerId, line] of Object.entries(result.playerStats)) {
      const player = playersById.get(playerId);
      if (!player?.teamId) continue;
      const before = changedStats.get(playerId) ?? statRows.get(playerId);
      const row: PlayerSeasonStats = before ? { ...before } : { playerId, season: meta.season, teamId: player.teamId };
      const totals = row as unknown as Record<string, number>;
      for (const [stat, value] of Object.entries(line as Record<string, number>)) if (value) totals[stat] = (totals[stat] ?? 0) + value;
      changedStats.set(playerId, row);
    }
    played.push({
      ...game, played: true, homeScore: result.homeScore, awayScore: result.awayScore,
      home: teamLine(result, game.homeId, playersById), away: teamLine(result, game.awayId, playersById),
    });
    if (game.homeId === meta.userProgramId || game.awayId === meta.userProgramId) {
      boxScores.push({ id: game.id, season: meta.season, playerStats: result.playerStats, scoringPlays: result.scoringPlays ?? [] });
    }
    // The quick sim hurts nobody, so injuries are rolled here: once for each player who dressed and was healthy.
    for (const p of [...home.players, ...away.players]) {
      if (isHurt(p) || injuryDice() >= INJURY_CHANCE_PER_GAME) continue;
      const hurt = { ...p, injury: rollInjury(injuryDice) };
      changedPlayers.set(p.id, hurt);
      playersById.set(p.id, hurt);
    }
  }
  return { games: played, boxScores, playerSeasonStats: [...changedStats.values()], players: [...changedPlayers.values()] };
}

/** What a game played live hands to the week sim. */
export interface PlayedLive {
  gameId: string;
  homeScore: number;
  awayScore: number;
  playerStats: GameResult['playerStats'];
  scoringPlays?: GameResult['scoringPlays'];
}

export interface SimWeekResult {
  /** The rows to save and apply. */
  patch: LeaguePatch;
  week: number;
  /** The user's game this week, if they had one. */
  userGame: Game | null;
}

/** Null when there is no regular-season week left to play. */
export function simWeek(state: LeagueState, rng?: Rng, live?: PlayedLive): SimWeekResult | null {
  const { meta } = state;
  if ((meta.phase !== 'preseason' && meta.phase !== 'regular') || meta.week >= REGULAR_SEASON_WEEKS) return null;
  const week = meta.week + 1;
  const dice = rng ?? rngFor(meta.seed, meta.season, week, 'sim');
  // A week has passed since the last games (not before week 1: nobody is hurt yet).
  const { changed, playersById } = week > 1 ? healWeek(state.players) : { changed: new Map<string, CollegePlayer>(), playersById: new Map(state.players.map(p => [p.id, p])) };
  const games = state.games.filter(g => g.season === meta.season && g.week === week && !g.played);
  const result = playGames(state, games, playersById, changed, dice, rngFor(meta.seed, meta.season, week, 'injuries'), live);

  const standings = new Map<string, Standing>();
  for (const row of state.standings) if (row.season === meta.season) standings.set(row.programId, row);
  const changedStandings = new Map<string, Standing>();
  const record = (game: Game, programId: string, scored: number, allowed: number) => {
    const before = changedStandings.get(programId) ?? standings.get(programId)
      ?? { programId, season: meta.season, wins: 0, losses: 0, conferenceWins: 0, conferenceLosses: 0, pointsFor: 0, pointsAgainst: 0 };
    const won = scored > allowed;
    changedStandings.set(programId, {
      ...before,
      wins: before.wins + (won ? 1 : 0), losses: before.losses + (won ? 0 : 1),
      conferenceWins: before.conferenceWins + (game.conference && won ? 1 : 0),
      conferenceLosses: before.conferenceLosses + (game.conference && !won ? 1 : 0),
      pointsFor: before.pointsFor + scored, pointsAgainst: before.pointsAgainst + allowed,
    });
  };
  for (const g of result.games) { record(g, g.homeId, g.homeScore, g.awayScore); record(g, g.awayId, g.awayScore, g.homeScore); }

  const nextMeta = { ...meta, week, phase: week >= REGULAR_SEASON_WEEKS ? 'postseason' as const : 'regular' as const };
  // Recruiting: every program works its board once the games are in.
  const school = new Map(state.programs.map(p => [p.id, p.school]));
  const weekGames = new Map<string, WeekGame>();
  for (const g of result.games) {
    weekGames.set(g.homeId, { home: !g.neutral, won: g.homeScore > g.awayScore, opponent: school.get(g.awayId) ?? '' });
    weekGames.set(g.awayId, { home: false, won: g.awayScore > g.homeScore, opponent: school.get(g.homeId) ?? '' });
  }
  // The staff first spends what the coach left, if he has them on auto.
  const staff = userBoard(state).auto ? autoRecruit(state) : {};
  const recruiting = mergePatches(staff, recruitingWeek(userBoard(state).auto ? applyPatch(state, staff) : state, week, weekGames));
  return {
    week,
    userGame: result.games.find(g => g.homeId === meta.userProgramId || g.awayId === meta.userProgramId) ?? null,
    patch: {
      meta: nextMeta, games: result.games, boxScores: result.boxScores,
      standings: [...changedStandings.values()], playerSeasonStats: result.playerSeasonStats, players: result.players,
      recruits: recruiting.recruits, boards: recruiting.boards,
    },
  };
}
