/**
 * The user's next game, played live (docs/college/NEXT-BUILD.md step 20b).
 *
 * No React here. `liveGameSetup` dresses both teams exactly as the week sim
 * would, `createLiveSession` hands the game out one play at a time (watched
 * from the play-by-play engine, or called snap by snap through the Live Coach
 * engine), and its `outcome` is what `simWeek` records in place of a quick sim
 * of that game. So the season's numbers are the numbers the player watched.
 */
import {
  deriveScoringPlaysFromEvents, livePlayerStatsAtEvent, simulatePlayByPlay, type PlayEvent,
} from '@bs/sport-football/sim/playByPlay';
import { createLiveCoachEngine, type LiveCoachEngine, type LiveEngineState } from '@bs/sport-football/sim/liveCoachEngine';
import type { DefensiveLook } from '@bs/sport-football/sim/defensiveLooks';
import type { PlayCallType } from '@bs/sport-football/sim/playCall';
import { COLLEGE_RULES, type RuleSet } from '@bs/sport-football/sim/ruleSet';
import type { PlayerStats, ScoringPlay, SimTeam } from '@bs/sport-football/types';
import { withRandom, type Rng } from './random';
import { NEUTRAL_RULES, dressedRoster, healWeek, type DressedRoster } from './simWeek';
import { REGULAR_SEASON_WEEKS, type CollegePlayer, type Game, type LeagueState, type Program } from './types';

/** A game played live: what `simWeek` records for it instead of simulating it. */
export interface LiveOutcome {
  gameId: string;
  homeScore: number;
  awayScore: number;
  playerStats: Record<string, Partial<PlayerStats>>;
  scoringPlays: ScoringPlay[];
}

export interface LiveSetup {
  game: Game;
  week: number;
  season: number;
  homeProgram: Program;
  awayProgram: Program;
  home: DressedRoster;
  away: DressedRoster;
  homeTeam: SimTeam;
  awayTeam: SimTeam;
  userSide: 'home' | 'away';
  rules: RuleSet;
}

/** The user's game in the week about to be played, with both teams dressed as the week sim dresses them. Null on an open week or outside the regular season. */
export function liveGameSetup(state: LeagueState): LiveSetup | null {
  const { meta } = state;
  if ((meta.phase !== 'preseason' && meta.phase !== 'regular') || meta.week >= REGULAR_SEASON_WEEKS) return null;
  const week = meta.week + 1;
  const me = meta.userProgramId;
  const game = state.games.find(g => g.season === meta.season && g.week === week && !g.played && (g.homeId === me || g.awayId === me));
  if (!game) return null;
  // The same week of healing simWeek applies before it dresses anyone.
  const playersById = week > 1 ? healWeek(state.players).playersById : new Map(state.players.map(p => [p.id, p] as [string, CollegePlayer]));
  const programs = new Map(state.programs.map(p => [p.id, p]));
  const homeProgram = programs.get(game.homeId), awayProgram = programs.get(game.awayId);
  if (!homeProgram || !awayProgram) return null;
  const home = dressedRoster(homeProgram, playersById), away = dressedRoster(awayProgram, playersById);
  const team = (p: Program, d: DressedRoster): SimTeam => ({ id: p.id, abbreviation: p.abbreviation, depthChart: d.depthChart, baseFormation: p.baseFormation });
  return {
    game, week, season: meta.season, homeProgram, awayProgram, home, away,
    homeTeam: team(homeProgram, home), awayTeam: team(awayProgram, away),
    userSide: game.homeId === me ? 'home' : 'away',
    rules: game.neutral ? NEUTRAL_RULES : COLLEGE_RULES,
  };
}

/**
 * Plays that start with a snap from scrimmage. The watched sim stamps these with the situation before the snap, which
 * is where the Live Coach engine can take over. Kickoffs, tries and the breaks between quarters are stamped otherwise
 * (a kickoff carries the kicking team as its possession), so the hand-off waits for the next one of these.
 */
const SNAPS = new Set<PlayEvent['type']>(['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'touchdown', 'punt', 'field_goal_good', 'field_goal_miss']);

const clockSecs = (timeStr: string) => {
  const [m, s] = timeStr.split(':');
  return (parseInt(m, 10) || 0) * 60 + (parseInt(s ?? '0', 10) || 0);
};

function mergeStats(base: Record<string, Partial<PlayerStats>>, extra: Record<string, Partial<PlayerStats>>): Record<string, Partial<PlayerStats>> {
  const out: Record<string, Partial<PlayerStats>> = {};
  for (const [id, line] of Object.entries(base)) out[id] = { ...line };
  for (const [id, line] of Object.entries(extra)) {
    const sum = { ...(out[id] ?? {}) } as Record<string, number>;
    for (const [stat, value] of Object.entries(line as Record<string, number>)) {
      if (typeof value === 'number' && stat !== 'gamesPlayed') sum[stat] = (sum[stat] ?? 0) + value;
    }
    sum.gamesPlayed = 1;
    out[id] = sum as Partial<PlayerStats>;
  }
  return out;
}

export interface LiveSession {
  /** The next play to show, or null when there is none to show yet (the game is over, or a call is needed first). */
  next(call?: PlayCallType, look?: DefensiveLook): PlayEvent | null;
  /** Live Coach is on and the next snap is the player's to call. */
  needsCall(): boolean;
  /** Call Defense is on and the other team is about to snap the ball: the player picks a look first. */
  needsDefenseCall(): boolean;
  /** The player has defensive play-calling switched on (it only asks while play-calling itself is on). */
  callingDefense(): boolean;
  setCallingDefense(on: boolean): void;
  /**
   * Charge the player's team a timeout between plays, while the Live Coach engine is running. `elapsedSecs` is how
   * much of the wait before the snap has already run off the clock. Returns the timeout's plays, already handed out
   * (none if it could not be called).
   */
  timeout(elapsedSecs?: number): PlayEvent[];
  /** Every play up to the start of the next quarter, or to the end of the game, with nobody calling. All handed out. */
  simQuarter(): PlayEvent[];
  /** The play that will be handed out next, when it is already made (the watched sim's next play, or a Live Coach play waiting). */
  peek(): PlayEvent | null;
  /** How many plays the game has, as far as that is known: the watched sim's whole game, or the plays made so far once Live Coach has it. */
  length(): number;
  /** The Live Coach engine's state, once it is running. */
  coachState(): LiveEngineState | null;
  /** Live Coach can be switched on now (not once a watched game has reached overtime or ended). */
  canCoach(): boolean;
  /** True once the Live Coach engine has taken the game over, whoever is calling the plays. */
  coaching(): boolean;
  /** The player has play-calling switched on (the engine calls its own plays while this is false). */
  calling(): boolean;
  /**
   * Switch play-calling on or off. The first switch on hands the game from the watched sim to the Live Coach engine
   * at the next snap from scrimmage: a kickoff or an extra point already on its way is still shown as it was.
   */
  setCalling(on: boolean): void;
  finished(): boolean;
  /** Every play not yet handed out, with nobody calling. Ends the game. */
  drain(): PlayEvent[];
  /** The result to record. Only meaningful once `finished()`. */
  outcome(): LiveOutcome;
  /** The score, stats and scoring plays as of the last play handed out. */
  boxSoFar(): LiveOutcome;
}

/** `dice` drives every roll of the game, so the same league and week always watch the same game. */
export function createLiveSession(setup: LiveSetup, dice: Rng): LiveSession {
  const { home, away, homeTeam, awayTeam, rules, userSide, game } = setup;
  const pre = withRandom(dice, () => simulatePlayByPlay(homeTeam, awayTeam, home.players, away.players, false, false, undefined, undefined, rules));
  /** Next watched play to hand out. */
  let cursor = 0;
  let last: PlayEvent | null = null;
  let engine: LiveCoachEngine | null = null;
  /** How many watched plays stand; everything after is the Live Coach engine's. */
  let pivot = 0;
  let calling = false;
  let callingDefense = false;
  /** Live Coach plays made but not yet handed out. */
  const buffer: PlayEvent[] = [];
  const coached: PlayEvent[] = [];

  const engineOver = () => !!engine && engine.isFinished();
  const finished = () => (engine ? engineOver() && buffer.length === 0 : cursor >= pre.events.length);

  function needsCall(): boolean {
    if (!engine || !calling || buffer.length > 0 || engine.isFinished()) return false;
    const s = engine.getState();
    return !!(s.awaitingKickoffChoice || s.awaitingXpChoice || s.awaitingTwoPointCall) || (s.possession === userSide && !s.cpuTwoPointTry);
  }

  function needsDefenseCall(): boolean {
    if (!engine || !calling || !callingDefense || buffer.length > 0 || engine.isFinished()) return false;
    const s = engine.getState();
    return s.possession !== userSide && !!s.offSet && !s.awaitingXpChoice && !s.awaitingKickoffChoice && !s.awaitingTwoPointCall;
  }

  /** The engine shows the other team's set only while the player is calling the defense. */
  function syncDefense() {
    if (engine) withRandom(dice, () => engine!.setCallDefense(calling && callingDefense));
  }

  /** Run the engine until it has made a play, wants a call, or the game ends. */
  function produce(call?: PlayCallType, look?: DefensiveLook) {
    if (!engine) return;
    let first = true;
    for (let guard = 0; guard < 50 && buffer.length === 0 && !engine.isFinished(); guard++) {
      if (!first && (needsCall() || needsDefenseCall())) return;
      const made = withRandom(dice, () => engine!.runOnePlay(first ? call : undefined, first ? look : undefined));
      first = false;
      buffer.push(...made); coached.push(...made);
    }
  }

  /** Hand the game to the Live Coach engine as `seed`, the next watched snap, is about to be played. */
  function startEngine(seed: PlayEvent) {
    pivot = cursor;
    const secs = clockSecs(seed.timeStr);
    engine = createLiveCoachEngine(homeTeam, awayTeam, home.players, away.players, {
      quarter: seed.quarter, timeSecs: secs, possession: seed.possession, fieldPos: seed.fieldPos,
      down: Math.max(1, seed.down), yardsToGo: Math.max(1, seed.yardsToGo),
      homeScore: seed.homeScore, awayScore: seed.awayScore, isGameOver: false,
      twoMinWarningQ2Fired: seed.quarter > 2 || (seed.quarter === 2 && secs <= 120),
      twoMinWarningQ4Fired: seed.quarter > 4 || (seed.quarter === 4 && secs <= 120),
      overtime: false, awaitingXpChoice: false, awaitingKickoffChoice: false,
      homeTimeouts: seed.homeTimeouts ?? 3, awayTimeouts: seed.awayTimeouts ?? 3,
    }, userSide, false, { defensiveLooks: true, callDefense: calling && callingDefense }, rules);
  }

  /** A snap of regulation is still to come in the watched sim, for the engine to take over at. */
  /** With play-calling on and a snap from scrimmage up next in the watched sim, the engine takes over there. */
  function handOff() {
    const upNext = pre.events[cursor];
    if (!engine && calling && upNext && SNAPS.has(upNext.type) && upNext.quarter <= 4) startEngine(upNext);
  }
  const canCoach = () => !!engine || pre.events.slice(cursor).some(e => SNAPS.has(e.type) && e.quarter <= 4);

  return {
    next(call, look) {
      if (!engine) {
        const shown = pre.events[cursor];
        if (!shown) return null;
        cursor++; last = shown;
        handOff();
        return shown;
      }
      if (buffer.length === 0) {
        if ((needsCall() && !call) || (needsDefenseCall() && !look)) return null;
        produce(call, look);
      }
      const ev = buffer.shift() ?? null;
      if (ev) last = ev;
      return ev;
    },
    needsCall,
    needsDefenseCall,
    callingDefense: () => callingDefense,
    setCallingDefense(on) {
      callingDefense = on;
      syncDefense();
    },
    timeout(elapsedSecs = 0) {
      if (!engine || engine.isFinished() || buffer.length > 0) return [];
      const made = withRandom(dice, () => engine!.callTimeoutFor(userSide, elapsedSecs));
      coached.push(...made);
      if (made.length) last = made[made.length - 1];
      return made;
    },
    simQuarter() {
      const out: PlayEvent[] = [];
      if (!engine) {
        // The watched sim: through the first play of the next quarter (or the last play of the game).
        const quarter = last?.quarter ?? 1;
        let end = cursor;
        while (end < pre.events.length && pre.events[end].quarter <= quarter) end++;
        end = Math.min(pre.events.length, end + 1);
        out.push(...pre.events.slice(cursor, end));
        cursor = end;
        if (out.length) last = out[out.length - 1];
        handOff();
        return out;
      }
      // The Live Coach engine: it calls every snap itself until the quarter turns over or the game ends.
      out.push(...buffer.splice(0));
      const quarter = engine.getState().quarter;
      for (let guard = 0; guard < 500 && !engine.isFinished(); guard++) {
        const made = withRandom(dice, () => engine!.runOnePlay());
        coached.push(...made); out.push(...made);
        if (engine.getState().quarter > quarter) break;
      }
      if (out.length) last = out[out.length - 1];
      return out;
    },
    peek: () => (engine ? buffer[0] ?? null : pre.events[cursor] ?? null),
    length: () => (engine ? pivot + coached.length : pre.events.length),
    coachState: () => (engine ? engine.getState() : null),
    canCoach,
    coaching: () => !!engine,
    calling: () => calling,
    setCalling(on) {
      if (on && !canCoach()) return;
      calling = on;
      handOff();
      syncDefense();
    },
    finished,
    drain() {
      const out: PlayEvent[] = [];
      calling = false;
      syncDefense();
      if (!engine) { out.push(...pre.events.slice(cursor)); cursor = pre.events.length; }
      else {
        out.push(...buffer.splice(0));
        for (let guard = 0; guard < 4000 && !engine.isFinished(); guard++) {
          const made = withRandom(dice, () => engine!.runOnePlay());
          coached.push(...made); out.push(...made);
        }
      }
      if (out.length) last = out[out.length - 1];
      return out;
    },
    boxSoFar() {
      if (engine || cursor >= pre.events.length) return this.outcome();
      return {
        gameId: game.id, homeScore: last?.homeScore ?? 0, awayScore: last?.awayScore ?? 0,
        playerStats: last ? livePlayerStatsAtEvent(last, home.players, away.players) : {},
        scoringPlays: deriveScoringPlaysFromEvents(pre.events.slice(0, cursor), game.homeId, game.awayId),
      };
    },
    outcome() {
      if (!engine) {
        return {
          gameId: game.id, homeScore: pre.homeScore, awayScore: pre.awayScore, playerStats: pre.playerStats,
          scoringPlays: deriveScoringPlaysFromEvents(pre.events, game.homeId, game.awayId),
        };
      }
      const s = engine.getState();
      // Watched plays up to the switch, then the Live Coach engine's own: the watched sim's later plays never happened.
      const watched = pivot > 0 ? livePlayerStatsAtEvent(pre.events[pivot - 1], home.players, away.players) : {};
      const playerStats = mergeStats(watched, engine.getPlayerStats());
      // Everyone who dressed played, as in a watched or simulated game.
      for (const p of [...home.players, ...away.players]) if (!playerStats[p.id]) playerStats[p.id] = { gamesPlayed: 1 };
      return {
        gameId: game.id, homeScore: s.homeScore, awayScore: s.awayScore, playerStats,
        scoringPlays: deriveScoringPlaysFromEvents([...pre.events.slice(0, pivot), ...coached], game.homeId, game.awayId),
      };
    },
  };
}
