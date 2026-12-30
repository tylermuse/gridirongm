/**
 * Live Coach Engine — a stateful, lazy simulator for real-time play calling.
 *
 * Unlike `simulatePlayByPlay()` which pre-computes the entire game upfront,
 * this engine generates one play at a time and accepts user play call
 * overrides. It produces `PlayEvent` objects that are visually compatible
 * with the existing live game playback UI.
 *
 * The play physics here are intentionally simpler than playByPlay.ts — we
 * favor responsiveness and clear cause-and-effect over the full feature set
 * (no penalties, no momentum, no McAfee Mode). Stats can be reconciled with
 * the regular sim later.
 */

import { COLLEGE_OT_SHOOTOUT_PERIOD, COLLEGE_OT_START, NFL_RULES, applyRatingRules, type RuleSet } from './ruleSet';
import type { SimPlayer as Player, SimTeam as Team, PlayerStats } from '../types';
import type { PlayEvent } from './playByPlay';
import { lineupDepthChart } from './lineup';
import { pickRusher, pickInterceptor, pickReceiver, pickSacker, pickTackler, pickPassDefender, tackleNote, PASS_BREAKUP_CHANCE } from './playByPlay';
import type { PlayCallType } from './playCall';
import { playerAvailable, fieldGoalMakeProbability, stripSackLossChance, catchFumbleLossChance } from './simulate';
import { getBestReturner } from './specialTeams';
import { hailMaryOdds, isHailMarySituation, lateGameDeepShare, lateGameMaxRunChance } from './lateGame';
import {
  CLOCK_STOPPED_TAIL, catchOutOfBoundsNote, oobRunoffSecs, oobStopsClockUntilSnap, rollCatchOutOfBounds, rollRunOutOfBounds,
  runOutOfBoundsNote, type OobSituation,
} from './outOfBounds';
import { resolveReturn, returnNote, returnSpotLabel, rollPickAirYards, rollReturn, type ReturnOutcome } from './returns';
import type { DefensiveScheme } from '../types';
import {
  lookModifier, pickDefensiveLook, pickOffensiveSet, NO_LOOK, TENDENCY_WINDOW, LOOK_INFO, LOOK_PLAYS,
  type CpuPlay, type DefensiveLook, type LookModifier, type LookPlay, type OffensiveSet,
} from './defensiveLooks';

/** The prefix a user-called snap's line starts with (the 3D sim reads the call from it: liveSim3d.ts). */
const CALL_LABELS: Record<LookPlay, string> = {
  run: '🏃 Run', pass_short: '🎯 Short Pass', pass_deep: '🚀 Deep Shot',
  qb_run: '⚡ QB Scramble', screen: '🛡️ Screen', play_action: '🎭 Play Action',
};

export interface LiveEngineState {
  quarter: number;
  timeSecs: number;
  possession: 'home' | 'away';
  fieldPos: number;        // yards from own end zone
  down: number;
  yardsToGo: number;
  homeScore: number;
  awayScore: number;
  isGameOver: boolean;
  twoMinWarningQ2Fired: boolean;
  twoMinWarningQ4Fired: boolean;
  overtime: boolean;
  /** When true, the engine is waiting for an XP/2PT choice after a user TD */
  awaitingXpChoice: boolean;
  /** When true, the engine is waiting for a kickoff choice (regular vs onside) */
  awaitingKickoffChoice: boolean;
  /** When true, the user chose to go for two and the engine is waiting for the play call (ball at the 3) */
  awaitingTwoPointCall?: boolean;
  /** When true, the CPU scored and is going for two: the next snap is its try from the 3, run as a real play (the user
   *  calls the defense on it when Call Defense is on) */
  cpuTwoPointTry?: boolean;
  /** Timeouts remaining per team per half */
  homeTimeouts: number;
  awayTimeouts: number;
  /** Seconds of post-play runoff owed to the next play. Zeroed out by a timeout
   *  so the next snap only burns play-time, not the between-plays clock runoff. */
  pendingRunoff?: number;
  /** Number of OT possessions that have completed. Overtime gives both teams a
   *  possession before sudden death; this counter enables that. Possessions
   *  alternate, so once it is >= 1 the team WITHOUT the ball has had its turn:
   *  a score that leaves one team ahead then ends the game on the spot. */
  otPossessionsCompleted?: number;
  /** Whether the team currently with the ball has snapped it at least once in OT
   *  (set at the snap, before the play is resolved). Used to avoid the initial
   *  OT kickoff's switchPossession accidentally counting as a "completed
   *  possession". */
  otPlayRunThisPossession?: boolean;
  /** The look the defense is showing for the user's next offensive snap (null when the user isn't calling a
   *  scrimmage play). The play-call menu shows it; the call is resolved against it. See defensiveLooks.ts. */
  defLook?: DefensiveLook | null;
  /** The set the CPU offense is lined up in for its next snap, when the user is calling the defense and the CPU is
   *  about to run a scrimmage play (null otherwise: defense calling off, the user has the ball, or a kick is coming).
   *  The defense menu shows it; the user's look is resolved against the play behind it. See defensiveLooks.ts. */
  offSet?: OffensiveSet | null;
  /** College overtime only (RuleSet live.overtime === 'college'): the period being played (1 is the first), who had
   *  the ball first in it, whose possession it is now, and the points the defense had when that possession began. */
  otPeriod?: number;
  otFirst?: 'home' | 'away';
  otOffense?: 'home' | 'away';
  otDefPoints?: number;
  /** College overtime: a score has ended the current possession (set where a kickoff would otherwise follow). */
  otPossessionOver?: boolean;
  /** True while the game is untimed (college overtime): there is no clock to show. */
  untimed?: boolean;
}

export interface LiveCoachOptions {
  /** Show a defensive look before each user snap and resolve the call against it. Default true. */
  defensiveLooks?: boolean;
  /** The CPU team's defensive scheme (its DC's, else its HC's): tilts which looks it shows. */
  opponentDefScheme?: DefensiveScheme | null;
  /** The user also calls the defense: the engine shows the CPU's set before each of its scrimmage snaps. Default false. */
  callDefense?: boolean;
}

export interface LiveCoachEngine {
  /** Run one play (or several if continuation like TD → XP → kickoff). Returns new events. */
  runOnePlay: (userCall?: PlayCallType, defCall?: DefensiveLook) => PlayEvent[];
  /** Turn defensive play calling on or off mid-game (see LiveCoachOptions.callDefense). */
  setCallDefense: (on: boolean) => void;
  /** Charge `side` a timeout between plays (used for defensive timeouts). */
  callTimeoutFor: (side: 'home' | 'away', elapsedRunoffSecs?: number) => PlayEvent[];
  /** True when the user team has the ball on offense AND it's a regular play (not kickoff/XP). */
  isUserOffense: () => boolean;
  isFinished: () => boolean;
  getState: () => LiveEngineState;
  /** Per-player stats the live engine accumulated for the plays IT generated
   *  after the live pivot. Merged onto the pre-pivot bucket stats in
   *  buildFinalGameResult so user-coached plays appear in the final box score
   *  (jslusser1945_25790 8/13: live-coached games recorded an empty box score). */
  getPlayerStats: () => Record<string, Partial<PlayerStats>>;
}

// ── Helpers ──

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function gaussian(mean: number, std: number): number {
  const u = Math.max(1e-10, Math.random());
  return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function formatTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface KeyOff {
  qb: Player | null;
  rb: Player | null;
  wr1: Player | null;
  wr2: Player | null;
  te: Player | null;
  k: Player | null;
  // Position pools — used to rotate carries/targets across the depth chart
  // instead of piling everything on the single starter (RB2/WR3/etc. would
  // otherwise never touch the ball in a live-coached game — Tyler report:
  // "the same players seem to always make the same plays").
  rbs: Player[];
  wrs: Player[];
  tes: Player[];
}
interface KeyDef {
  dl1: Player | null;
  lb1: Player | null;
  cb1: Player | null;
  // Position pools — used to rotate sacks/INTs/tackles across the depth chart
  // instead of always crediting the single starting lineman/corner.
  dls: Player[];
  lbs: Player[];
  cbs: Player[];
  safeties: Player[];
}

// Order players at a position by the team's depth chart (the user's
// intended starter ordering) instead of creation order, then fall back
// to creation order for anyone not in the depth chart. Without this,
// the live-coach play descriptions and the key-player lookups credit
// whichever player happened to be created first — which on imported
// rosters is usually NOT the actual RB1.
function orderedAtPos(players: Player[], pos: string, depthChart?: Record<string, string[]>): Player[] {
  const available = players.filter(p => p.position === pos && playerAvailable(p));
  const order = depthChart?.[pos];
  if (!order || order.length === 0) return available;
  const idMap = new Map(available.map(p => [p.id, p]));
  const ordered: Player[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const p = idMap.get(id);
    if (p) { ordered.push(p); seen.add(id); }
  }
  for (const p of available) {
    if (!seen.has(p.id)) ordered.push(p);
  }
  return ordered;
}

function extractOff(players: Player[], depthChart?: Record<string, string[]>): KeyOff {
  const wrs = orderedAtPos(players, 'WR', depthChart);
  const rbs = orderedAtPos(players, 'RB', depthChart);
  const tes = orderedAtPos(players, 'TE', depthChart);
  return {
    qb: orderedAtPos(players, 'QB', depthChart)[0] ?? null,
    rb: rbs[0] ?? null,
    wr1: wrs[0] ?? null,
    wr2: wrs[1] ?? null,
    te: tes[0] ?? null,
    k: orderedAtPos(players, 'K', depthChart)[0] ?? null,
    rbs,
    wrs,
    tes,
  };
}

function extractDef(players: Player[], depthChart?: Record<string, string[]>): KeyDef {
  const dls = orderedAtPos(players, 'DL', depthChart);
  const lbs = orderedAtPos(players, 'LB', depthChart);
  const cbs = orderedAtPos(players, 'CB', depthChart);
  const safeties = orderedAtPos(players, 'S', depthChart);
  return {
    dl1: dls[0] ?? null,
    lb1: lbs[0] ?? null,
    cb1: cbs[0] ?? null,
    dls,
    lbs,
    cbs,
    safeties,
  };
}

function rating(p: Player | null, key: keyof Player['ratings'], fallback = 70): number {
  return p ? p.ratings[key] : fallback;
}

function nameOrFallback(p: Player | null, fallback: string): string {
  if (!p) return fallback;
  return `${p.firstName[0]}. ${p.lastName}`;
}

/** A fumble the OFFENSE recovers (about half of NFL fumbles): told in the play's own line, no change of possession.
 *  Same wording as the watch-live engine — the 3D sim reads the last offensive name after "FUMBLE!" as the recoverer. */
function keptFumbleTail(carrier: Player | null, pool: Player[]): string {
  const mates = pool.filter(p => p && p !== carrier);
  const rec = mates.length === 0 || Math.random() < 0.4 ? carrier : mates[Math.floor(Math.random() * mates.length)];
  const c = nameOrFallback(carrier, 'the ball carrier');
  if (!rec || rec === carrier) return ` FUMBLE! ${c} puts it on the ground — but falls right back on it. Offense keeps it.`;
  return ` FUMBLE! ${c} coughs it up — but ${nameOrFallback(rec, 'a teammate')} falls on it. Offense keeps it.`;
}

// ── Engine factory ──

export function createLiveCoachEngine(
  homeTeam: Team,
  awayTeam: Team,
  homePlayers: Player[],
  awayPlayers: Player[],
  initialState: LiveEngineState,
  /** Which side the user controls — needed to determine user TDs for XP choice */
  userSide: 'home' | 'away' = 'home',
  /** True for playoff games. A playoff game must produce a winner, so when an
   *  OT period expires still tied we start another sudden-death OT period
   *  instead of ending the game in a tie. Regular-season ties stand. */
  isPlayoff: boolean = false,
  opts: LiveCoachOptions = {},
  /** League rules for the live engines. Defaults to the NFL set, which is BS Football's behavior unchanged. */
  rules: RuleSet = NFL_RULES,
): LiveCoachEngine {
  const rule = rules.live;
  const collegeOT = rule.overtime === 'college';
  // Rating rules (RuleSet): the same stretch and home lift the quick sim applies. The NFL set returns the rosters as given.
  ({ home: homePlayers, away: awayPlayers } = applyRatingRules(homePlayers, awayPlayers, rule));
  const looksOn = opts.defensiveLooks !== false;
  /** The user's recent scrimmage calls, oldest first: the defense adjusts its looks to them. */
  const recentCalls: LookPlay[] = [];
  /** The user calls the defense too (see rollOffSet). */
  let callDefense = !!opts.callDefense;
  /** The play the CPU has already chosen for its next snap, behind the set it is showing. */
  let pendingCpuPlay: CpuPlay | null = null;
  // Lined up per game so each formation slot's player starts (lineup.ts).
  const homeDepth = lineupDepthChart(homeTeam, homePlayers);
  const awayDepth = lineupDepthChart(awayTeam, awayPlayers);
  const homeOff = extractOff(homePlayers, homeDepth);
  const awayOff = extractOff(awayPlayers, awayDepth);
  const homeDef = extractDef(homePlayers, homeDepth);
  const awayDef = extractDef(awayPlayers, awayDepth);

  const state: LiveEngineState = {
    ...initialState,
    awaitingXpChoice: initialState.awaitingXpChoice ?? false,
    awaitingKickoffChoice: initialState.awaitingKickoffChoice ?? false,
    awaitingTwoPointCall: initialState.awaitingTwoPointCall ?? false,
    cpuTwoPointTry: initialState.cpuTwoPointTry ?? false,
    homeTimeouts: initialState.homeTimeouts ?? 3,
    awayTimeouts: initialState.awayTimeouts ?? 3,
    pendingRunoff: initialState.pendingRunoff ?? 0,
    otPossessionsCompleted: initialState.otPossessionsCompleted ?? 0,
    otPlayRunThisPossession: initialState.otPlayRunThisPossession ?? false,
  };
  let nextEventId = 100000; // start high to avoid colliding with pre-computed event ids

  // Per-player stat accumulator for the plays this engine generates. Merged
  // onto the pre-pivot bucket stats in buildFinalGameResult so plays the user
  // actually coaches after the live pivot are reflected in the final box score.
  // Offense + defense are both tracked: sacks (on sack events), defensive INTs
  // (on picks), and tackles (on run stops + short completions) so live-coached
  // defenders show up in the box score and leaderboards the same as simmed ones
  // (diprionidian 2026-09-30: "defense stats are barely recorded when playing
  // vs simming").
  const playerStats: Record<string, Partial<PlayerStats>> = {};
  function bump(player: Player | null, updates: Partial<Record<keyof PlayerStats, number>>) {
    if (!player) return;
    const cur = (playerStats[player.id] ?? {}) as Record<string, number>;
    for (const key in updates) {
      const v = updates[key as keyof PlayerStats];
      if (typeof v === 'number') cur[key] = (cur[key] ?? 0) + v;
    }
    cur.gamesPlayed = 1;
    playerStats[player.id] = cur as Partial<PlayerStats>;
  }

  // ── Event constructor ──
  function makeEvent(
    type: PlayEvent['type'],
    description: string,
    yardsGained: number,
    isScoring: boolean,
    overrideFieldPos?: number,
  ): PlayEvent {
    return {
      id: nextEventId++,
      type,
      description,
      quarter: state.quarter,
      timeStr: inCollegeOT() ? '0:00' : formatTime(state.timeSecs),
      possession: state.possession,
      fieldPos: overrideFieldPos ?? state.fieldPos,
      down: state.down,
      yardsToGo: state.yardsToGo,
      yardsGained,
      homeScore: state.homeScore,
      awayScore: state.awayScore,
      isScoring,
    };
  }

  function offKey(): KeyOff { return state.possession === 'home' ? homeOff : awayOff; }
  function defKey(): KeyDef { return state.possession === 'home' ? awayDef : homeDef; }

  /** College overtime is being played: no clock, no kickoffs, possessions from the 25 (see startCollegeOtPeriod). */
  function inCollegeOT(): boolean { return collegeOT && state.overtime; }

  function advanceClock(secs: number) {
    if (inCollegeOT()) return;   // untimed
    state.timeSecs = Math.max(0, state.timeSecs - secs);
  }

  /** Record time for a play: the play-time portion always ticks; the runoff
   *  portion is stashed on state and deducted at the start of the next play,
   *  so a timeout between plays can cancel it. */
  function advancePlayClock(playSecs: number, runoffSecs: number) {
    advanceClock(playSecs);
    state.pendingRunoff = runoffSecs;
  }

  /** Snap to whistle on a run or a catch (the play-time part of advanceCarryClock). */
  const CARRY_PLAY_SECS = 5;
  /** The situation an out-of-bounds roll reads (outOfBounds.ts): the clock as the play ends, and the offense's margin. */
  function oobSituation(): OobSituation {
    const diff = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
    return { quarter: state.quarter, timeSecs: Math.max(0, state.timeSecs - CARRY_PLAY_SECS), overtime: state.overtime, scoreDiff: diff };
  }
  function oobStopsClock(): boolean {
    return oobStopsClockUntilSnap(state.quarter, Math.max(0, state.timeSecs - CARRY_PLAY_SECS), state.overtime);
  }
  /** The clock after a run or a catch that didn't score: the play ticks now and, in bounds, `runoffSecs` are owed to the
   *  next snap. Out of bounds the clock stops: nothing is owed in the last 2:00 of the half and the last 5:00 of the
   *  game, otherwise the runoff less the time it takes to spot the ball (outOfBounds.ts). */
  function advanceCarryClock(runoffSecs: number, oob: boolean) {
    advanceClock(CARRY_PLAY_SECS);
    state.pendingRunoff = oob ? oobRunoffSecs(runoffSecs, state.quarter, state.timeSecs, state.overtime) : runoffSecs;
  }

  function switchPossession(newFieldPos = 25) {
    // When possession changes during OT AND the leaving team actually ran a
    // play, they've completed a possession. Real NFL playoff OT requires both
    // teams to get at least one possession before sudden-death ending. Checking
    // otPlayRunThisPossession avoids counting the initial OT kickoff itself as
    // a completed possession — that first kickoff is just the OT start, not a
    // team finishing their turn.
    if (state.overtime && state.otPlayRunThisPossession) {
      state.otPossessionsCompleted = (state.otPossessionsCompleted ?? 0) + 1;
    }
    state.possession = state.possession === 'home' ? 'away' : 'home';
    state.fieldPos = newFieldPos;
    state.down = 1;
    state.yardsToGo = 10;
    state.otPlayRunThisPossession = false;
  }

  function addScore(points: number) {
    if (state.possession === 'home') state.homeScore += points;
    else state.awayScore += points;
  }

  /** Overtime: the offense is about to snap the ball, so this counts as its possession. Marked at the snap, not after
   *  the play: a score on the first snap of a possession kicks off (and changes possession) inside the play itself,
   *  and marking afterwards credited the snap to the team that had just received the ball instead. */
  function markOtSnap() {
    if (state.overtime) state.otPlayRunThisPossession = true;
  }

  /** Overtime: one team is ahead and the team WITHOUT the ball has already had its possession, so nothing is left to
   *  play for. (Possessions alternate, so one completed possession is the other team's.) */
  function otDecided(): boolean {
    // College: a team that is ahead has won once the defense has scored, or the team with the ball second has.
    if (inCollegeOT()) {
      return !state.isGameOver && state.homeScore !== state.awayScore &&
        (state.possession !== state.otOffense || state.otOffense !== state.otFirst);
    }
    return state.overtime && !state.isGameOver && state.homeScore !== state.awayScore && (state.otPossessionsCompleted ?? 0) >= 1;
  }

  /** What follows a score once its points are final (the try included). In overtime a score that decides the game ends
   *  it right there: nobody lines up to kick off to a team that has already lost. Otherwise the scoring team kicks off. */
  function kickoffOrEndGame(events: PlayEvent[]) {
    // College overtime has no kickoffs: the score ends the possession, and settleCollegeOt decides what comes next.
    if (inCollegeOT()) { state.otPossessionOver = true; return; }
    if (otDecided()) { endGame(events); return; }
    doKickoffEvents(events);
  }

  /** The overtime checks every snap ends with: a decided game is over, and a period that ran out tied is a tie (or, in
   *  the playoffs, another period). Kicks and punts end with it too — a missed tying field goal or a punt by the team
   *  that had to score used to hand the winner one more snap before the game ended. */
  function checkOvertimeEnd(events: PlayEvent[]) {
    if (!state.overtime || state.isGameOver) return;
    if (inCollegeOT()) return;   // settled after every snap by settleCollegeOt
    // A try the user still has to call is part of the touchdown before it: nothing is settled until it's run.
    if (state.awaitingXpChoice || state.awaitingTwoPointCall || state.cpuTwoPointTry) return;
    if (state.homeScore !== state.awayScore && (state.otPossessionsCompleted ?? 0) >= 2) endGame(events);
    else if (state.timeSecs <= 0 && state.homeScore === state.awayScore) endTiedOvertime(events);
  }

  function checkQuarterEnd(events: PlayEvent[]) {
    if (state.timeSecs > 0 || state.overtime) return;
    // A CPU touchdown as time runs out still gets its two-point try; the period ends after it (runCpuTwoPointPlay).
    if (state.cpuTwoPointTry) return;
    if (state.quarter === 2) {
      events.push(makeEvent('quarter_end', 'End of the second quarter.', 0, false));
      const ht = makeEvent('halftime', `Halftime — ${homeTeam.abbreviation} ${state.homeScore}, ${awayTeam.abbreviation} ${state.awayScore}.`, 0, false);
      // Snapshot (deep copy) so the Halftime Report shows first-half numbers
      // even when opened later in the game.
      ht.engineStatsSnap = Object.fromEntries(Object.entries(playerStats).map(([id, st]) => [id, { ...st }]));
      events.push(ht);
      state.quarter = 3;
      state.timeSecs = 900;
      state.twoMinWarningQ2Fired = false;
      // Reset timeouts for the second half
      state.homeTimeouts = 3;
      state.awayTimeouts = 3;
      // Second-half kickoff
      doKickoffEvents(events);
    } else if (state.quarter === 4) {
      events.push(makeEvent('quarter_end', 'End of the fourth quarter.', 0, false));
      if (state.homeScore === state.awayScore && collegeOT) {
        startCollegeOtPeriod(events, 1, Math.random() < 0.5 ? 'home' : 'away');
      } else if (state.homeScore === state.awayScore) {
        state.overtime = true;
        state.quarter = 5; // without this, OT events still label as Q4
        state.timeSecs = 600;
        state.otPossessionsCompleted = 0;
        events.push(makeEvent('overtime', 'Overtime — both teams get a possession.', 0, false));
        doKickoffEvents(events);
      } else {
        endGame(events);
      }
    } else {
      events.push(makeEvent('quarter_end', `End of Q${state.quarter}.`, 0, false));
      state.quarter += 1;
      state.timeSecs = 900;
    }
  }

  // ── College overtime ──
  const otherSide = (side: 'home' | 'away'): 'home' | 'away' => (side === 'home' ? 'away' : 'home');
  const pointsOf = (side: 'home' | 'away') => (side === 'home' ? state.homeScore : state.awayScore);
  const abbrOf = (side: 'home' | 'away') => (side === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation);

  /** Hand `side` the ball for its turn in the current period: first and 10 at the opponent's 25, or, from the third
   *  period, a single two-point play from the 3 (run as a real snap: the user calls it, or calls the defense on it). */
  function beginCollegeOtPossession(side: 'home' | 'away') {
    state.possession = side;
    state.fieldPos = COLLEGE_OT_START;
    state.down = 1;
    state.yardsToGo = 10;
    state.otOffense = side;
    state.otDefPoints = pointsOf(otherSide(side));
    state.otPossessionOver = false;
    state.pendingRunoff = 0;
    if ((state.otPeriod ?? 1) >= COLLEGE_OT_SHOOTOUT_PERIOD) {
      if (side === userSide) beginTwoPointTry(); else beginCpuTwoPointTry();
    }
  }

  /** Start overtime period `period` with `first` on offense. Both teams get the ball; nobody kicks off. */
  function startCollegeOtPeriod(events: PlayEvent[], period: number, first: 'home' | 'away') {
    state.overtime = true;
    state.untimed = true;
    state.quarter = 4 + period;
    state.timeSecs = 900;   // never shown or run down; only keeps the late-game clock rules out of overtime
    state.otPeriod = period;
    state.otFirst = first;
    // Nobody kicks off in overtime: drop a kickoff choice left waiting by a score on the last play of regulation.
    state.awaitingKickoffChoice = false;
    // One timeout each in the first and second period, then one for the rest of the game.
    if (period <= COLLEGE_OT_SHOOTOUT_PERIOD) { state.homeTimeouts = 1; state.awayTimeouts = 1; }
    state.possession = first;
    events.push(makeEvent('overtime', period === 1
      ? `Overtime! Each team gets the ball at the 25. ${abbrOf(first)} goes first.`
      : period >= COLLEGE_OT_SHOOTOUT_PERIOD
        ? `Overtime ${period}: one two-point play each from the 3. ${abbrOf(first)} goes first.`
        : `Overtime ${period}: each team gets the ball at the 25 again, and a touchdown must be followed by a two-point try. ${abbrOf(first)} goes first.`,
      0, false));
    beginCollegeOtPossession(first);
  }

  /** Run after every snap in college overtime: ends the game on a score by the defense, and when a possession is over
   *  hands the ball to the other team, ends the game, or starts the next period. */
  function settleCollegeOt(events: PlayEvent[]) {
    if (!inCollegeOT() || state.isGameOver) return;
    // A try still to be run is part of the touchdown before it.
    if (state.awaitingXpChoice || state.awaitingTwoPointCall || state.cpuTwoPointTry) return;
    const off = state.otOffense ?? state.possession;
    const def = otherSide(off);
    if (pointsOf(def) > (state.otDefPoints ?? pointsOf(def))) { endGame(events); return; }
    if (!state.otPossessionOver && state.possession === off) return;
    if (off === state.otFirst) { beginCollegeOtPossession(def); return; }
    if (state.homeScore !== state.awayScore) { endGame(events); return; }
    startCollegeOtPeriod(events, (state.otPeriod ?? 1) + 1, otherSide(state.otFirst ?? 'home'));
  }

  function endGame(events: PlayEvent[]) {
    if (state.isGameOver) return;
    state.isGameOver = true;
    events.push(makeEvent(
      'final',
      `Final Score — ${homeTeam.abbreviation} ${state.homeScore}, ${awayTeam.abbreviation} ${state.awayScore}.`,
      0,
      false,
    ));
  }

  // An OT period expired with the score still tied. In the regular season a
  // tie is a legitimate final; in the playoffs we must keep playing, so we
  // reset the OT clock and start another sudden-death period.
  function endTiedOvertime(events: PlayEvent[]) {
    if (!isPlayoff) {
      endGame(events);
      return;
    }
    state.timeSecs = 600;
    state.otPossessionsCompleted = 0;
    state.otPlayRunThisPossession = false;
    events.push(makeEvent('overtime', 'Still tied — another overtime period. Both teams get a possession.', 0, false));
    doKickoffEvents(events);
  }

  function doKickoffEvents(events: PlayEvent[]) {
    // Check if user should get the onside kick option:
    // - User's team is kicking (possession is about to switch TO opponent)
    // - Under 3 minutes in Q4 or OT
    // - User is trailing or tied
    const isUserKicking = state.possession === userSide;
    const isLate = (state.quarter >= 4 || state.overtime) && state.timeSecs <= 180;
    const userScore = userSide === 'home' ? state.homeScore : state.awayScore;
    const oppScore = userSide === 'home' ? state.awayScore : state.homeScore;
    const isTrailingOrTied = userScore <= oppScore;

    if (isUserKicking && isLate && isTrailingOrTied) {
      state.awaitingKickoffChoice = true;
      // Don't do the kickoff yet — wait for user's choice
      return;
    }

    regularKickoff(events);
    // Backstop only: a score that decides overtime ends the game before anyone kicks off (kickoffOrEndGame), so a
    // kickoff should never leave the game decided. If one ever does, end it here rather than on the next live play,
    // which handed the loser a phantom extra possession (the tail of the crypticer. OT bug).
    if (state.overtime && !state.isGameOver && state.homeScore !== state.awayScore && (state.otPossessionsCompleted ?? 0) >= 2) {
      endGame(events);
    }
  }

  /** A regular (non-onside) kickoff with a real result instead of a flat
   *  "fielded at the 25" every time (Tyler 10/27: "every single kickoff is
   *  returned to exactly the 25"). Mirrors the full sim's standard-mode return
   *  (18–35, scaled by the receiving team's best returner) and adds the
   *  current-rule touchback (~30%, ball at the 35) plus a rare return TD.
   *  Descriptions follow the wording liveSim3d.ts parses for the 3D sim:
   *  "returned to the N" / "touchback" / "return TOUCHDOWN". */
  function regularKickoff(events: PlayEvent[]) {
    const receivingRoster = state.possession === 'home' ? awayPlayers : homePlayers;
    if (Math.random() < 0.005) {
      // Return TD: logged on the kicking team's possession (the 3D sim credits
      // the other side), then the scoring team kicks off.
      const returner = getBestReturner(receivingRoster);
      const ev = makeEvent('kickoff', `Kick return TOUCHDOWN! ${nameOrFallback(returner, 'The returner')} takes it all the way back!`, 100, true);
      events.push(ev);
      applyReturn(events, ev, resolveReturn({ spot: 100, returnYards: 100 }));
      return;
    }
    if (Math.random() < 0.30) {
      events.push(makeEvent('kickoff', 'Kickoff sails into the end zone — touchback. Ball at the 35.', 0, false, 35));
      switchPossession(35);
      return;
    }
    const returner = getBestReturner(receivingRoster);
    const returnerRating = returner
      ? (returner.ratings.speed * 2 + returner.ratings.agility) / 3
      : 50;
    const baseReturn = 18 + Math.floor(Math.random() * 11); // 18–28
    const ratingBonus = Math.round(Math.max(0, (returnerRating - 50) / 50) * 7 * Math.random());
    const spot = Math.min(35, baseReturn + ratingBonus);
    // Fielded at the goal line and run out to the spot.
    const ev = makeEvent('kickoff', `Kickoff returned to the ${spot}${returner ? ` by ${nameOrFallback(returner, '')}` : ''}.`, 0, false, spot);
    events.push(ev);
    applyReturn(events, ev, resolveReturn({ spot: 100, returnYards: spot }));
  }

  /** A return that reached the end zone: 6 to the team that did NOT have the ball when the play was logged, and then
   *  that team's try, exactly as after an offensive touchdown — the user picks the kick or the two-point play, the CPU
   *  decides by the score (Tyler 12/23: a pick-six went straight to 7 and the kickoff, with no XP / 2-pt choice).
   *  Overtime: a return that puts its team ahead of a team that has already had the ball wins the game there and then —
   *  6, no try, no kickoff. Only the kickoff that opens overtime can be run back without ending it (the kicking team
   *  hasn't had the ball yet); that return is the scoring team's possession, and the other team gets its own. */
  function scoreReturnTouchdown(events: PlayEvent[], ev: PlayEvent) {
    switchPossession(35);   // the ball is now the scoring team's (overtime: this is what counts the possession that just ended)
    markOtSnap();
    ev.isScoring = true;
    ev.returnPoints = 6;
    // the play's line shows the score the return itself made: the six, not the try that follows it
    ev.homeScore = state.homeScore + (state.possession === 'home' ? 6 : 0);
    ev.awayScore = state.awayScore + (state.possession === 'away' ? 6 : 0);
    handleTouchdown(events, state.possession === userSide);
  }

  /** Stamp a return on the event that tells it, then hand the ball over at the spot returns.ts gave — or score it. */
  function applyReturn(events: PlayEvent[], ev: PlayEvent, out: ReturnOutcome) {
    ev.returnFrom = out.from;
    ev.returnYards = out.returnYards;
    ev.returnTo = out.fieldPos;
    if (out.result === 'touchdown') {
      scoreReturnTouchdown(events, ev);
      return;
    }
    switchPossession(clamp(out.fieldPos, 1, 99));
  }

  /** A turnover at `spot` (the offense's yard line where the ball was caught / recovered): rolls the return, tells it
   *  in the event's own line, and changes possession where the return ended. On a two-point try the ball is dead:
   *  the try just fails (the caller logs it and kicks off) and nothing changes hands. */
  function turnoverReturn(events: PlayEvent[], kind: 'interception' | 'fumble', ev: PlayEvent, spot: number) {
    if (twoPointTry) return;
    markOtSnap();
    const out = rollReturn(kind, spot);
    ev.description += returnNote(kind, out);
    applyReturn(events, ev, out);
  }

  function checkTwoMinWarning(events: PlayEvent[]) {
    // Project the clock including the runoff owed to the next play — if the
    // runoff would cross 2:00, the warning belongs to the play that just
    // ended, not to the snap that follows.
    const projectedTime = state.timeSecs - (state.pendingRunoff ?? 0);
    if (state.quarter === 2 && !state.twoMinWarningQ2Fired && projectedTime <= 120) {
      state.twoMinWarningQ2Fired = true;
      events.push(makeEvent('two_minute_warning', 'Two-minute warning.', 0, false));
    } else if (state.quarter === 4 && !state.twoMinWarningQ4Fired && projectedTime <= 120) {
      state.twoMinWarningQ4Fired = true;
      events.push(makeEvent('two_minute_warning', 'Two-minute warning in the fourth quarter!', 0, false));
    }
  }

  // ── Play execution ──

  /** A lost fumble at the current spot: logged as its own 'fumble' event right
   *  after the play (the same shape the watch-live engine uses, which is what
   *  the 3D sim and the booth key on), then the defense takes over there. */
  function loseFumble(events: PlayEvent[], desc: string, carrier: Player | null, forcer: Player | null) {
    const ev = makeEvent('fumble', desc, 0, false);
    events.push(ev);
    bump(carrier, { fumbles: 1 });
    bump(forcer, { forcedFumbles: 1 });
    turnoverReturn(events, 'fumble', ev, state.fieldPos);
    advancePlayClock(6, 0);
  }

  function runRunPlay(events: PlayEvent[], rusherOverride?: 'rb' | 'qb', callPrefix = '', mod: LookModifier = NO_LOOK) {
    const ok = offKey();
    const dk = defKey();
    const isQb = rusherOverride === 'qb' || (!rusherOverride && Math.random() < 0.10);
    const rusher = isQb ? ok.qb : (pickRusher(ok.rbs) ?? ok.rb);
    const skill = isQb
      ? rating(rusher, 'speed', 60) * 0.5 + rating(rusher, 'agility', 60) * 0.3 + rating(rusher, 'carrying', 50) * 0.2
      : rating(rusher, 'carrying', 70) * 0.5 + rating(rusher, 'speed', 70) * 0.3 + rating(rusher, 'agility', 70) * 0.2;
    const defStop = rating(dk.lb1, 'tackling', 70) * 0.5 + rating(dk.dl1, 'strength', 70) * 0.5;

    let yards = Math.round((skill - defStop) / 12 + gaussian(4, 3) + mod.yards);
    // Big run chance
    if (Math.random() < 0.06 * mod.bigPlayMult) yards += 8 + Math.floor(Math.random() * 12);
    yards = clamp(yards, -5, 60);

    // Goal line
    if (state.fieldPos >= 95 && Math.random() < 0.50) yards = 100 - state.fieldPos;

    const newPos = state.fieldPos + yards;
    const isTD = newPos >= 100;
    const finalYards = isTD ? 100 - state.fieldPos : yards;

    const name = nameOrFallback(rusher, 'the back');
    const prefix = callPrefix ? `${callPrefix} — ` : '';
    const desc = isTD
      ? `${prefix}${name} runs it in for a ${finalYards}-yard TOUCHDOWN!`
      : finalYards > 10
        ? `${prefix}${name} breaks free for ${finalYards} yards!`
        : finalYards > 0
          ? `${prefix}${name} runs for ${finalYards} yard${finalYards !== 1 ? 's' : ''}.`
          : finalYards === 0
            ? `${prefix}${name} stuffed at the line for no gain.`
            : `${prefix}${name} loses ${Math.abs(finalYards)} on the play.`;

    // Lost fumble on the carry — same ball-security odds as the watch-live engine — or one the offense falls on (about
    // as many again). Decided before the line is written, like whether he gets out of bounds (outOfBounds.ts): then
    // nobody makes the tackle and the clock stops.
    const carrying = rating(rusher, 'carrying', isQb ? 50 : 70);
    const fumbleChance = isQb
      ? clamp(0.018 - (carrying / 100) * 0.006, 0.005, 0.025)
      : clamp(0.015 - (carrying / 100) * 0.008, 0.003, 0.02);
    const keptRoll = !isTD && Math.random() < fumbleChance;
    const lostFumble = !isTD && Math.random() < fumbleChance;
    const keptFumble = keptRoll && !lostFumble;
    const oob = !isTD && !lostFumble && !keptFumble && !twoPointTry && rollRunOutOfBounds(finalYards, isQb, oobSituation());

    // A runner who isn't scoring got tackled — the line names the defender and
    // the box score credits him (same pick the watch-live engine makes).
    const tackler = isTD || oob ? null : pickTackler(dk, 'run');
    const tackleLine = tackler ? tackleNote(nameOrFallback(tackler, 'the defender'), finalYards) : '';
    const oobLine = oob ? runOutOfBoundsNote(oobStopsClock()) : '';
    events.push({
      ...makeEvent('run', desc + tackleLine + oobLine, finalYards, isTD),
      ...(tackleLine ? { defNote: tackleLine } : {}),
      ...(oob ? { outOfBounds: true } : {}),
    });
    bump(rusher, { rushAttempts: 1, rushYards: finalYards, rushTDs: isTD ? 1 : 0 });
    if (tackler) bump(tackler, { tackles: 1, tacklesForLoss: finalYards < 0 ? 1 : 0 });

    if (isTD) {
      handleTouchdown(events, state.possession === userSide);
    } else {
      state.fieldPos = clamp(newPos, 1, 99);
      state.yardsToGo -= finalYards;
      if (lostFumble) {
        const rec = pickTackler(dk, 'run') ?? tackler;
        loseFumble(events, `Fumble! ${name} has it punched out — recovered by ${nameOrFallback(rec, 'the defense')}!`, rusher, tackler);
        return;
      }
      if (keptFumble) {
        events[events.length - 1].description += keptFumbleTail(rusher, ok.tes);
        bump(rusher, { fumbles: 1 });
      }
      if (advanceDown() === 'turnover_on_downs') {
        handleTurnoverOnDowns(events);
        return;
      }
      advanceCarryClock(30, oob);
    }
  }

  /** 'play_action': a pass off a run fake. Thrown between a short pass and a deep shot; the QB turns his back to sell
   *  the fake, so he holds it longer (more sacks than a short pass). Its edge comes from the look (defensiveLooks.ts). */
  function runPassPlay(events: PlayEvent[], depth: 'short' | 'deep' | 'screen' | 'play_action' = 'short', callPrefix = '', mod: LookModifier = NO_LOOK) {
    const ok = offKey();
    const dk = defKey();
    const target = depth === 'screen'
      ? (pickRusher(ok.rbs) ?? ok.rb)
      : (pickReceiver(ok.wrs, ok.tes, ok.rbs) ?? ok.wr1);

    // Sack chance based on depth and pass rush
    const sackChance = (depth === 'deep' ? 0.10 : depth === 'play_action' ? 0.08 : depth === 'short' ? 0.05 : 0.02) * mod.sackMult;
    const prefix = callPrefix ? `${callPrefix} — ` : '';
    const pa = depth === 'play_action';
    if (Math.random() < sackChance) {
      const sackYards = -(3 + Math.floor(Math.random() * 5));
      const qbName = nameOrFallback(ok.qb, 'the QB');
      // Credit the sack to a pass rusher (DL-weighted, LBs contribute) so
      // live-coached sacks reach the box score + DPOY/sack leaderboards, and
      // name him in the line (the quarterback stays first: the booth and the
      // 3D sim read the passer from there).
      // Sacks are tracked separately from tackles here, matching the full sim
      // (which increments sacks, not tackles, on a sack) so simmed and
      // live-coached box scores stay consistent.
      const sacker = pickSacker(dk.dls, dk.lbs) ?? dk.dl1;
      const sackedBy = sacker ? ` by ${nameOrFallback(sacker, 'the rusher')}` : '';
      events.push(makeEvent('sack', `${prefix}${qbName}${pa ? ' comes out of the fake and' : ''} is sacked${sackedBy} for a loss of ${Math.abs(sackYards)}.`, sackYards, false));
      bump(sacker, { sacks: 1 });
      state.fieldPos = clamp(state.fieldPos + sackYards, 1, 99);
      state.yardsToGo -= sackYards;
      // Strip-sack (~6% of sacks at NFL rates).
      if (Math.random() < stripSackLossChance(ok.qb)) {
        const rec = pickSacker(dk.dls.filter(p => p !== sacker), dk.lbs.filter(p => p !== sacker)) ?? sacker;
        const sName = nameOrFallback(sacker, 'the rusher');
        loseFumble(events, rec && sacker && rec.id === sacker.id
          ? `Fumble! Strip-sack — ${sName} knocks it out of ${qbName}'s hands and it's recovered by ${sName} himself!`
          : `Fumble! Strip-sack — ${sName} knocks it out of ${qbName}'s hands, recovered by ${nameOrFallback(rec, 'the defense')}!`,
          ok.qb, sacker);
        return;
      }
      if (Math.random() < stripSackLossChance(ok.qb)) {   // the ball comes out but the offense falls on it
        events[events.length - 1].description += keptFumbleTail(ok.qb, ok.rbs);
        bump(ok.qb, { fumbles: 1 });
      }
      if (advanceDown() === 'turnover_on_downs') {
        handleTurnoverOnDowns(events);
        return;
      }
      advancePlayClock(5, 30);
      return;
    }

    // INT chance — higher for deep shots
    const intChance = (depth === 'deep' ? 0.06 : depth === 'play_action' ? 0.035 : depth === 'short' ? 0.025 : 0.015) * mod.intMult;
    if (Math.random() < intChance) {
      const qbName = nameOrFallback(ok.qb, 'the QB');
      const interceptor = pickInterceptor(dk.cbs, dk.safeties, dk.lbs) ?? dk.cb1;
      const cbName = nameOrFallback(interceptor, 'the corner');
      // The pick is caught where the called pass came down (line of scrimmage + air yards), and the defense's drive
      // starts where the return from THERE ended (returns.ts). It used to be one number rolled around the mirror of
      // the line of scrimmage, with no catch spot and no return, so the spot never matched the play that was shown.
      const pickSpot = state.fieldPos + rollPickAirYards(depth, 100 - state.fieldPos);
      const ev = makeEvent('interception', `${prefix}INTERCEPTED! ${cbName} picks off ${qbName}.`, 0, false);
      events.push(ev);
      bump(ok.qb, { passAttempts: 1, interceptions: 1 });
      bump(interceptor, { defensiveINTs: 1 });
      // In OT, the possession that just threw the INT actually ran a play: turnoverReturn marks it before switching —
      // otherwise otPossessionsCompleted never counts this turn and the OT end check can't fire after the opponent
      // scores. (crypticer. bug: game continued after the opponent scored following a user interception in OT.)
      turnoverReturn(events, 'interception', ev, pickSpot);
      advancePlayClock(8, 0);
      return;
    }

    // Completion check
    const compRate = clamp((depth === 'deep' ? 0.45 : depth === 'play_action' ? 0.58 : depth === 'short' ? 0.70 : 0.78) + mod.comp, 0.05, 0.95);
    const isComplete = Math.random() < compRate;

    if (isComplete) {
      let yards: number;
      if (depth === 'deep') yards = Math.round(15 + gaussian(8, 6) + mod.yards);
      else if (pa) yards = Math.round(11 + gaussian(3, 4) + mod.yards);
      else if (depth === 'short') yards = Math.round(7 + gaussian(2, 3) + mod.yards);
      else yards = Math.round(4 + gaussian(2, 2) + mod.yards); // screen
      yards = clamp(yards, 1, 75);

      // Big play
      if (Math.random() < 0.05 * mod.bigPlayMult) yards += 10 + Math.floor(Math.random() * 15);

      const newPos = state.fieldPos + yards;
      const isTD = newPos >= 100;
      const finalYards = isTD ? 100 - state.fieldPos : yards;

      const qbName = nameOrFallback(ok.qb, 'the QB');
      const recName = nameOrFallback(target, 'the receiver');
      const fake = pa ? ' sells the fake and' : '';
      const desc = isTD
        ? `${prefix}${qbName}${fake} hits ${recName} for a ${finalYards}-yard TOUCHDOWN!`
        : finalYards >= 20
          ? `${prefix}${qbName}${fake} fires deep to ${recName} — ${finalYards} yards!`
          : pa
            ? `${prefix}${qbName} sells the fake and finds ${recName} for ${finalYards} yard${finalYards !== 1 ? 's' : ''}.`
            : `${prefix}${qbName} completes to ${recName} for ${finalYards} yard${finalYards !== 1 ? 's' : ''}.`;

      // Fumble after the catch (~1 in 175 completions lost at NFL rates; about as many the offense falls on), and whether
      // he's run out of bounds (outOfBounds.ts) — both decided before the line is written.
      const catchLost = !isTD && Math.random() < catchFumbleLossChance(target);
      const catchKept = !isTD && !catchLost && Math.random() < catchFumbleLossChance(target);
      const oob = !isTD && !catchLost && !catchKept && !twoPointTry && rollCatchOutOfBounds(finalYards, depth, oobSituation());

      // Receiver brought down short of the end zone — name the tackler and credit him. Out of bounds, the man in
      // coverage shoves him out (the 3D sim pictures the corner driving on him) and gets the tackle.
      const tackler = isTD ? null : oob ? pickPassDefender(dk) : pickTackler(dk, 'pass');
      const tackleLine = !tackler ? '' : oob ? catchOutOfBoundsNote(nameOrFallback(tackler, 'the defender'))
        : tackleNote(nameOrFallback(tackler, 'the defender'), finalYards);
      const clockLine = oob && oobStopsClock() ? CLOCK_STOPPED_TAIL : '';
      events.push({
        ...makeEvent('pass_complete', desc + tackleLine + clockLine, finalYards, isTD),
        ...(tackleLine ? { defNote: tackleLine } : {}),
        ...(oob ? { outOfBounds: true } : {}),
      });
      bump(ok.qb, { passAttempts: 1, passCompletions: 1, passYards: finalYards, passTDs: isTD ? 1 : 0 });
      bump(target, { targets: 1, receptions: 1, receivingYards: finalYards, receivingTDs: isTD ? 1 : 0 });
      if (tackler) bump(tackler, { tackles: 1 });

      if (isTD) {
        handleTouchdown(events, state.possession === userSide);
      } else {
        state.fieldPos = clamp(newPos, 1, 99);
        state.yardsToGo -= finalYards;
        if (catchLost) {
          const rec = pickInterceptor(dk.cbs, dk.safeties, dk.lbs) ?? tackler;
          loseFumble(events, `Fumble! ${recName} has it punched out after the catch — recovered by ${nameOrFallback(rec, 'the defense')}!`, target, tackler);
          return;
        }
        if (catchKept) {
          events[events.length - 1].description += keptFumbleTail(target, [...ok.wrs, ...ok.tes]);
          bump(target, { fumbles: 1 });
        }
        if (advanceDown() === 'turnover_on_downs') {
          handleTurnoverOnDowns(events);
          return;
        }
        advanceCarryClock(23, oob);
      }
    } else {
      const qbName = nameOrFallback(ok.qb, 'the QB');
      const recName = nameOrFallback(target, 'the receiver');
      // Some incompletions are a defender's doing: name the man in coverage who broke it up (not on a screen, where
      // nobody is in coverage on the back).
      const breaker = depth !== 'screen' && Math.random() < PASS_BREAKUP_CHANCE ? pickPassDefender(dk) : null;
      const bName = nameOrFallback(breaker, 'the defender');
      const breakLine = !breaker ? '' : Math.random() < 0.5 ? ` is broken up by ${bName}.` : ` is knocked away by ${bName}.`;
      events.push({
        ...makeEvent('pass_incomplete', `${prefix}${pa ? `${qbName} fakes the handoff, but his` : `${qbName}'s`} pass to ${recName}${breakLine || ' falls incomplete.'}`, 0, false),
        ...(breakLine ? { defNote: breakLine } : {}),
      });
      bump(ok.qb, { passAttempts: 1 });
      bump(target, { targets: 1 });
      bump(breaker, { passDeflections: 1 });
      if (advanceDown() === 'turnover_on_downs') {
        handleTurnoverOnDowns(events);
        return;
      }
      advancePlayClock(6, 0); // clock stops on incomplete — no runoff
    }
  }

  /**
   * A Hail Mary: the last play of a half, heaved to the end zone from 30 to 60 yards out (lateGame.ts, shared with
   * the watch-live engine). Rarely caught, sometimes picked; an incompletion or a pick runs the clock out. A touchdown
   * is scored like any other here (the try and the kickoff follow).
   */
  function runHailMary(events: PlayEvent[]) {
    const ok = offKey();
    const dk = defKey();
    const toGoal = 100 - state.fieldPos;
    const odds = hailMaryOdds(rating(ok.qb, 'throwing', 70), toGoal);
    const target = pickReceiver(ok.wrs, ok.tes, []) ?? ok.wr1;
    const qbName = nameOrFallback(ok.qb, 'the QB');
    const recName = nameOrFallback(target, 'the receiver');
    const roll = Math.random();
    if (roll < odds.touchdown) {
      events.push(makeEvent('pass_complete', `🙏 HAIL MARY! ${qbName} heaves it deep to the end zone and ${recName} comes down with it — a ${toGoal}-yard TOUCHDOWN!`, toGoal, true));
      bump(ok.qb, { passAttempts: 1, passCompletions: 1, passYards: toGoal, passTDs: 1 });
      bump(target, { targets: 1, receptions: 1, receivingYards: toGoal, receivingTDs: 1 });
      handleTouchdown(events, state.possession === userSide);
      return;
    }
    if (roll < odds.touchdown + odds.interception) {
      const interceptor = pickInterceptor(dk.cbs, dk.safeties, []) ?? dk.cb1;
      const ev = makeEvent('interception', `🙏 Hail Mary! ${qbName} heaves it deep for the end zone — INTERCEPTED by ${nameOrFallback(interceptor, 'the corner')}.`, 0, false);
      events.push(ev);
      bump(ok.qb, { passAttempts: 1, interceptions: 1 });
      bump(interceptor, { defensiveINTs: 1 });
      // Caught in the end zone, a few yards deep.
      turnoverReturn(events, 'interception', ev, 100 + 1 + Math.floor(Math.random() * 6));
    } else {
      const breaker = Math.random() < 0.7 ? pickPassDefender(dk) : null;
      const breakLine = breaker ? ` is knocked away by ${nameOrFallback(breaker, 'the defender')}.` : '';
      events.push({
        ...makeEvent('pass_incomplete', `🙏 Hail Mary! ${qbName} heaves it deep for ${recName} in the end zone — the pass${breakLine || ' falls incomplete.'}`, 0, false),
        ...(breakLine ? { defNote: breakLine } : {}),
      });
      bump(ok.qb, { passAttempts: 1 });
      bump(target, { targets: 1 });
      bump(breaker, { passDeflections: 1 });
    }
    // The clock ran out while the ball was in the air.
    state.timeSecs = 0;
    state.pendingRunoff = 0;
  }

  function handleTouchdown(events: PlayEvent[], isUserTd = false) {
    if (twoPointTry) { twoPointTry = false; twoPointResolved = true;
      addScore(2);
      const qbName = nameOrFallback(offKey().qb, 'the QB');
      events.push(makeEvent('extra_point', `Two-point conversion is GOOD! ${qbName} and the offense punch it in.`, 0, false));
      kickoffOrEndGame(events);
      return;
    }
    addScore(6);
    // Overtime walk-off: the touchdown put its team ahead of a team that has already had the ball, so the game is over
    // as it crosses the goal line — no try, no kickoff (Tyler 12/2: Philadelphia scored after Dallas came up empty,
    // then kicked the extra point and lined up to kick off a game it had already won). A touchdown that still leaves
    // its team behind or level gets its try: that's what ties or wins it.
    const offenseLeads = state.possession === 'home' ? state.homeScore > state.awayScore : state.awayScore > state.homeScore;
    if (offenseLeads && otDecided()) {
      const td = events[events.length - 1];
      if (td) { td.homeScore = state.homeScore; td.awayScore = state.awayScore; }   // the winning play's line shows the final score
      endGame(events);
      return;
    }
    // College overtime, second period: a touchdown must be followed by a two-point try.
    if (inCollegeOT() && (state.otPeriod ?? 1) >= 2) {
      if (isUserTd) beginTwoPointTry(); else beginCpuTwoPointTry();
      return;
    }
    if (isUserTd) {
      // User scored — set flag so the engine pauses for XP/2PT choice
      state.awaitingXpChoice = true;
      // Don't do XP or kickoff yet — wait for user's call
    } else {
      // Opponent (CPU) scored — decide XP vs 2-point conversion using the same
      // situational logic as the full sim (playByPlay.ts). Previously the CPU
      // always kicked the XP on this path, so it never went for 2 when trailing
      // late (fishyboi0707 bug, Oct 30: CPU down 8 kicked XP with ~30s left).
      const scoreDiffAfterTD = state.possession === 'home'
        ? state.homeScore - state.awayScore
        : state.awayScore - state.homeScore;
      // Go for 2 when: down by 2 (ties it), down by 5 (makes it 3), down by 8+
      // late, or up by 1 late (go up 3).
      const goFor2 = scoreDiffAfterTD === -2 || scoreDiffAfterTD === -5 ||
        (scoreDiffAfterTD <= -8 && state.quarter >= 4) ||
        (scoreDiffAfterTD === 1 && state.quarter >= 4 && state.timeSecs <= 300);
      if (goFor2) {
        // A real snap from the 3, not a coin flip: the user calls the defense on it and the 3D sim plays it out
        // (Tyler 12/11: the CPU's try only showed up as a result line). The kickoff waits for the try.
        beginCpuTwoPointTry();
        return;
      } else {
        const k = offKey().k;
        const epGood = Math.random() < 0.95;
        if (epGood) addScore(1);
        bump(k, { extraPointAttempts: 1, extraPointsMade: epGood ? 1 : 0 });
        events.push(makeEvent('extra_point', epGood ? 'Extra point is GOOD.' : 'Extra point is no good!', 0, false));
      }
      kickoffOrEndGame(events);
    }
  }

  function runExtraPoint(events: PlayEvent[]) {
    const k = offKey().k;
    const epGood = Math.random() < 0.95;
    if (epGood) addScore(1);
    bump(k, { extraPointAttempts: 1, extraPointsMade: epGood ? 1 : 0 });
    events.push(makeEvent('extra_point', epGood ? 'Extra point is GOOD.' : 'Extra point is no good!', 0, false));
    state.awaitingXpChoice = false;
    kickoffOrEndGame(events);
  }

  /** Two-point try as a real snap: the user picks a play (run / pass / scramble / screen / play action) from the 3-yard line and the
   *  play engine decides it — a touchdown is +2, anything else is a failed try. The 3D sim animates it like any play. */
  let twoPointTry = false;
  let twoPointResolved = false;
  function beginTwoPointTry() {
    state.awaitingXpChoice = false;
    state.awaitingTwoPointCall = true;
    state.fieldPos = 97; state.down = 1; state.yardsToGo = 3;
  }
  function beginCpuTwoPointTry() {
    state.cpuTwoPointTry = true;
    state.fieldPos = 97; state.down = 1; state.yardsToGo = 3;
    state.pendingRunoff = 0;
  }
  /** The CPU's two-point snap. The play is the one its shown set came from (rollOffSet), and the user's defensive call
   *  bends it the same way it does on a scrimmage snap. Scoring and the kickoff work as on the user's try. */
  function runCpuTwoPointPlay(events: PlayEvent[], defCall: DefensiveLook | undefined) {
    state.cpuTwoPointTry = false;
    twoPointTry = true; twoPointResolved = false;
    const playType: CpuPlay = (state.offSet ? pendingCpuPlay : null) ?? pickAutoPlay(state.timeSecs);
    const calledLook = defCall ?? null;
    const shownSet = calledLook ? (state.offSet ?? null) : null;
    const mod = lookModifier(playType, calledLook);
    const prefix = '2-PT — ' + (calledLook ? `${LOOK_INFO[calledLook].icon} vs ${LOOK_INFO[calledLook].label}` : CALL_LABELS[playType]);
    const clockBefore = state.timeSecs;
    const snapIdx = events.length;
    if (playType === 'run') runRunPlay(events, undefined, prefix, mod);
    else if (playType === 'pass_deep') runPassPlay(events, 'deep', prefix, mod);
    else runPassPlay(events, 'short', prefix, mod);
    if (calledLook && events[snapIdx]) {
      events[snapIdx].userDefCall = calledLook;
      events[snapIdx].userDefEdge = mod.edge === 0 ? 0 : mod.edge > 0 ? -1 : 1;
      if (shownSet) events[snapIdx].offSet = shownSet;
    }
    state.timeSecs = clockBefore; state.pendingRunoff = 0;   // a try is untimed
    if (!twoPointResolved) {
      twoPointTry = false;
      const qbName = nameOrFallback(offKey().qb, 'the QB');
      events.push(makeEvent('extra_point', `Two-point conversion FAILS. ${qbName} and the offense come up short.`, 0, false));
      kickoffOrEndGame(events);
    }
    twoPointResolved = false;
    // the period the touchdown ran out (0:00) ends now that its try is done
    checkQuarterEnd(events);
    checkOvertimeEnd(events);
  }
  function runTwoPointPlay(events: PlayEvent[], userCall: PlayCallType | undefined) {
    state.awaitingTwoPointCall = false;
    twoPointTry = true; twoPointResolved = false;
    // The menu offers every scrimmage call here, Play Action included: a call this list didn't know used to become a coin-flip run or pass.
    const call: PlayCallType = (userCall && (LOOK_PLAYS as string[]).includes(userCall)) ? userCall : (Math.random() < 0.5 ? 'run' : 'pass_short');
    const prefix = '2-PT — ' + CALL_LABELS[call as LookPlay];
    const clockBefore = state.timeSecs;
    if (call === 'run') runRunPlay(events, 'rb', prefix);
    else if (call === 'qb_run') runRunPlay(events, 'qb', prefix);
    else if (call === 'pass_deep') runPassPlay(events, 'deep', prefix);
    else if (call === 'screen') runPassPlay(events, 'screen', prefix);
    else if (call === 'play_action') runPassPlay(events, 'play_action', prefix);
    else runPassPlay(events, 'short', prefix);
    state.timeSecs = clockBefore; state.pendingRunoff = 0;   // a try is untimed
    if (!twoPointResolved) {
      twoPointTry = false;
      const qbName = nameOrFallback(offKey().qb, 'the QB');
      events.push(makeEvent('extra_point', `Two-point conversion FAILS. ${qbName} and the offense come up short.`, 0, false));
      kickoffOrEndGame(events);
    }
    twoPointResolved = false;
  }

  /** Charge `side` a timeout (defaults to the offense). Returns false when
   *  that team has none left. Callers zero the pending runoff (stops the clock). */
  function callTimeout(events: PlayEvent[], side: 'home' | 'away' = state.possession): boolean {
    if (side === 'home' && state.homeTimeouts > 0) {
      state.homeTimeouts--;
      events.push(makeEvent('run', `⏱️ Timeout called by ${homeTeam.abbreviation}. (${state.homeTimeouts} remaining)`, 0, false));
      return true;
    }
    if (side === 'away' && state.awayTimeouts > 0) {
      state.awayTimeouts--;
      events.push(makeEvent('run', `⏱️ Timeout called by ${awayTeam.abbreviation}. (${state.awayTimeouts} remaining)`, 0, false));
      return true;
    }
    return false;
  }

  /** Timeout by a specific team between plays — e.g. the user on DEFENSE,
   *  which runOnePlay('timeout') can't express (it charges the offense).
   *  `elapsedRunoffSecs` is how much of the previous play's runoff already
   *  ticked off the on-screen clock before the call; that part is kept and the
   *  rest is cancelled, so the clock stops exactly where the user saw it. */
  function callTimeoutFor(side: 'home' | 'away', elapsedRunoffSecs = 0): PlayEvent[] {
    const events: PlayEvent[] = [];
    if (state.isGameOver || state.awaitingXpChoice || state.awaitingKickoffChoice) return events;
    const left = side === 'home' ? state.homeTimeouts : state.awayTimeouts;
    if (left <= 0) return events;
    const elapsed = Math.max(0, Math.min(Math.round(elapsedRunoffSecs), state.pendingRunoff ?? 0, state.timeSecs - 1));
    advanceClock(elapsed);
    state.pendingRunoff = 0;
    callTimeout(events, side);
    // The clock stopped, so what the CPU does next can change (a last-second kick becomes a play, or the reverse).
    state.offSet = rollOffSet(true);
    return events;
  }

  function runFieldGoal(events: PlayEvent[]) {
    const ok = offKey();
    const distance = (100 - state.fieldPos) + 17;
    const k = ok.k;
    const kickerRating = rating(k, 'kicking', 70);
    const good = Math.random() < fieldGoalMakeProbability(distance, kickerRating);
    bump(k, { fieldGoalAttempts: 1, fieldGoalsMade: good ? 1 : 0 });
    const kName = nameOrFallback(k, 'the kicker');
    if (good) {
      events.push(makeEvent('field_goal_good', `🏹 Field Goal — ${kName} drills the ${distance}-yarder! ✅`, 0, true));
      addScore(3);
      kickoffOrEndGame(events);   // overtime: a kick that decides the game ends it — no kickoff
    } else {
      events.push(makeEvent('field_goal_miss', `🏹 Field Goal — ${kName}'s ${distance}-yard attempt is no good.`, 0, false));
      const returnPos = Math.max(20, state.fieldPos);
      switchPossession(100 - returnPos);
    }
    advancePlayClock(15, 0);
  }

  function runPunt(events: PlayEvent[]) {
    let puntYards = clamp(Math.round(gaussian(43, 7)), 25, 65);
    const toGoal = 100 - state.fieldPos;
    // A punt that would reach the end zone: half are touchbacks, the rest are dropped inside the 10.
    const touchback = puntYards >= toGoal && Math.random() < 0.5;
    if (puntYards >= toGoal) puntYards = touchback ? toGoal : Math.max(1, toGoal - (3 + Math.floor(Math.random() * 7)));
    const receivingAbbr = state.possession === 'home' ? awayTeam.abbreviation : homeTeam.abbreviation;
    // Fair catch, a short return, or (rarely) all the way back. The wording is what liveSim3d.ts reads for the 3D sim.
    const out = rollReturn('punt', state.fieldPos + puntYards);
    const tail = out.result === 'touchback' ? `into the end zone, touchback. ${receivingAbbr} ball at the ${out.fieldPos}.`
      : out.result === 'touchdown' ? `${receivingAbbr} fields at their own ${out.from} — punt return TOUCHDOWN!`
      : `${receivingAbbr} fields at their own ${out.from}${out.returnYards > 0 ? `, returns to ${returnSpotLabel(out.fieldPos).replace('his own', 'the')}` : ', fair catch'}.`;
    const ev = makeEvent('punt', `🥾 Punt — ${puntYards} yards, ${tail}`, puntYards, false);
    events.push(ev);
    applyReturn(events, ev, out);
    advancePlayClock(15, 0);
  }

  /** Set when the snap in progress made a first down (read once per snap by runOnePlay). */
  let firstDownThisSnap = false;
  function advanceDown(): 'continue' | 'turnover_on_downs' {
    if (state.yardsToGo <= 0) {
      firstDownThisSnap = true;
      state.down = 1;
      state.yardsToGo = Math.min(10, 100 - state.fieldPos);
      return 'continue';
    } else {
      state.down++;
      if (state.down > 4) {
        // Turnover on downs — flip possession at the current spot
        return 'turnover_on_downs';
      }
      return 'continue';
    }
  }

  function handleTurnoverOnDowns(events: PlayEvent[]) {
    // Defense takes over at the exact spot — flip the field. The old `20` floor
    // (correct for kickoffs/punts) wrongly bumped a goal-line stand out to the
    // 20; a turnover on downs respects the actual line of scrimmage, so floor at
    // 1 only to keep the spot inside the field. (diprionidian: fail at the
    // opponent's 5 should give the defense the ball at their own 5, not the 20.)
    const newFieldPos = Math.max(1, 100 - state.fieldPos);
    events.push(makeEvent('run', 'Turnover on downs! The defense takes over.', 0, false));
    switchPossession(newFieldPos);
  }

  // ── Defensive look ──
  /** The look for the next snap, or null when the user isn't about to call a scrimmage play. */
  function rollLook(): DefensiveLook | null {
    if (!looksOn || state.isGameOver || state.possession !== userSide) return null;
    if (state.awaitingXpChoice || state.awaitingKickoffChoice || state.awaitingTwoPointCall) return null;
    const offScore = userSide === 'home' ? state.homeScore : state.awayScore;
    const defScore = userSide === 'home' ? state.awayScore : state.homeScore;
    return pickDefensiveLook({
      down: state.down, yardsToGo: state.yardsToGo, fieldPos: state.fieldPos,
      quarter: state.quarter, timeSecs: state.timeSecs, offenseLead: offScore - defScore,
      scheme: opts.opponentDefScheme, recentCalls,
    });
  }
  state.defLook = rollLook();

  // ── What the offense does when nobody calls its play ──
  /** A trailing CPU with the ball late in Q4 stops the clock after an in-bounds play (see runOnePlayInner). */
  function cpuOffenseStopsClock(): boolean {
    const cpuSide: 'home' | 'away' = userSide === 'home' ? 'away' : 'home';
    const cpuTimeouts = cpuSide === 'home' ? state.homeTimeouts : state.awayTimeouts;
    const cpuScore = cpuSide === 'home' ? state.homeScore : state.awayScore;
    const oppScore = cpuSide === 'home' ? state.awayScore : state.homeScore;
    const deficit = oppScore - cpuScore; // > 0 = CPU trailing
    return !state.overtime &&
      state.quarter === 4 &&
      state.timeSecs <= 120 &&
      (state.pendingRunoff ?? 0) > 0 && // only if there's clock to save
      state.possession === cpuSide &&   // the CPU (not the user) has the ball
      deficit > 0 && deficit <= 8 &&    // trailing by one score — must hurry
      cpuTimeouts > 0;
  }

  /** Kick, punt or run a play, for an offense with no call, with `timeSecs` on the clock at the snap. */
  function autoDecision(timeSecs: number): 'field_goal' | 'punt' | 'play' {
    // End-of-half / end-of-game field goal awareness for auto (CPU) decisions.
    // Ported from the sim engine (playByPlay.ts): when the clock is about to
    // expire and the possessing team is in FG range while tied or trailing,
    // kick the field goal instead of going for it or punting. Runs regardless
    // of down. (#1 voted football feature — AI 4th-down clock awareness.)
    const distanceToGoal = 100 - state.fieldPos;
    const fgDist = distanceToGoal + 17;
    const scoreDiff = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
    {
      const inFGRange = fgDist <= 58; // reasonable FG range
      const isEndOfHalf = state.quarter === 2 && timeSecs <= 10;
      const isEndOfGame = state.quarter >= 4 && timeSecs <= 10;
      const isLateAndClose = state.quarter >= 4 && timeSecs <= 30 && state.down >= 2;
      // At the end of the game a field goal only helps if it ties or wins: down 4+ the kick can't change the result,
      // so the offense has to throw for the end zone (Tyler 11/9: SF kicked a 53-yarder down 6 with 0:02 left).
      const fgTiesOrWins = scoreDiff >= -3 && scoreDiff <= 0;
      // Kick if: in range AND (half expiring, tied/trailing) OR (game on the line and the kick ties or wins it)
      if (inFGRange && (
        (isEndOfHalf && scoreDiff <= 0) ||
        ((isEndOfGame || isLateAndClose) && fgTiesOrWins)
      )) return 'field_goal';
    }
    if (state.down !== 4) return 'play';
    // Default AI 4th down logic
    // Trailing late (same rule as the watch-live engine): a kick that ties or wins is taken, otherwise the offense
    // goes for it — a field goal down 4+ or a punt with the clock running out just ends the game.
    const desperationGo = state.quarter >= 4 && scoreDiff < 0 && (
      timeSecs <= 180 ||
      (scoreDiff <= -8 && timeSecs <= 300) ||
      (scoreDiff <= -16 && timeSecs <= 600)
    );
    const smartFG = state.quarter >= 4 && scoreDiff >= -3 && scoreDiff <= 0 && fgDist <= 55;
    if (smartFG) return 'field_goal';
    // College overtime: nobody punts, and the only kick worth taking is the one above that ties or wins.
    if (inCollegeOT()) return 'play';
    // Overtime, behind, and the other team has had its possession: this drive is the game. A punt, or a kick that
    // doesn't tie it, ends the game on the spot, so the offense goes for it.
    const otMustScore = state.overtime && scoreDiff < 0 && (state.otPossessionsCompleted ?? 0) >= 1;
    if (state.yardsToGo <= 2 || desperationGo || otMustScore || (state.yardsToGo <= 4 && state.fieldPos >= 60)) return 'play';
    if (state.fieldPos >= 55 && fgDist <= 55) return 'field_goal';
    return 'punt';
  }

  /** The play an offense with no call runs, by down and distance. */
  function pickAutoPlay(timeSecs: number): CpuPlay {
    const isThirdLong = state.down === 3 && state.yardsToGo >= 7;
    const isShortYardage = state.yardsToGo <= 3;
    let passChance = isThirdLong ? 0.85 : isShortYardage ? 0.45 : 0.58;
    // Last snap of the game while trailing: it has to go to the end zone (a run or a checkdown just ends it).
    const offDiff = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
    const lastGasp = state.quarter >= 4 && !state.overtime && offDiff < 0 && timeSecs <= 12;
    if (lastGasp) return 100 - state.fieldPos > 12 ? 'pass_deep' : 'pass_short';
    // Trailing late: pass-heavy comeback, then the two-minute drill in the last 2:00 (lateGame.ts, shared with the
    // sim engine). Before this the CPU ran ~4 snaps in 10 with a minute left, down a score (Tyler 12/8).
    const late = { quarter: state.quarter, timeSecs, overtime: state.overtime, scoreDiff: offDiff, fieldPos: state.fieldPos };
    const lateMaxRun = lateGameMaxRunChance(late);
    if (lateMaxRun !== null) passChance = Math.max(passChance, 1 - lateMaxRun);
    return Math.random() < passChance
      ? (Math.random() < lateGameDeepShare(late, 0.25) ? 'pass_deep' : 'pass_short')
      : 'run';
  }

  // ── Calling the defense ──
  /**
   * The set the CPU shows for its next snap, or null when the user isn't about to call the defense: defense calling
   * is off, the user has the ball, or the CPU is going to kick, punt or run out of clock. The CPU's play is chosen here,
   * before the user answers, and kept in pendingCpuPlay; the set leans toward it (defensiveLooks.ts).
   * `keep`: the situation is the same snap as before (a timeout), so a play already chosen stands.
   */
  function rollOffSet(keep = false): OffensiveSet | null {
    const kept = keep ? pendingCpuPlay : null;
    pendingCpuPlay = null;
    if (!callDefense || state.isGameOver || state.possession === userSide) return null;
    if (state.awaitingXpChoice || state.awaitingKickoffChoice || state.awaitingTwoPointCall) return null;
    // The CPU's try is always a play, and it is untimed: no kick/punt decision, and a touchdown at 0:00 still gets it.
    if (state.cpuTwoPointTry) {
      if (kept && state.offSet) { pendingCpuPlay = kept; return state.offSet; }
      pendingCpuPlay = pickAutoPlay(state.timeSecs);
      return pickOffensiveSet(pendingCpuPlay);
    }
    const atSnap = cpuOffenseStopsClock() ? state.timeSecs : state.timeSecs - (state.pendingRunoff ?? 0);
    if (atSnap <= 0 || autoDecision(atSnap) !== 'play') return null;
    if (kept && state.offSet) { pendingCpuPlay = kept; return state.offSet; }
    pendingCpuPlay = pickAutoPlay(atSnap);
    return pickOffensiveSet(pendingCpuPlay);
  }
  state.offSet = rollOffSet();

  function setCallDefense(on: boolean) {
    if (on === callDefense) return;
    callDefense = on;
    state.offSet = rollOffSet();
  }

  // ── Main runOnePlay ──
  function runOnePlay(userCall?: PlayCallType, defCall?: DefensiveLook): PlayEvent[] {
    firstDownThisSnap = false;
    const before = { quarter: state.quarter, timeSecs: state.timeSecs, possession: state.possession };
    const events = runOnePlayInner(userCall, defCall);
    // First down inside the last two minutes of a half (RuleSet; never in the NFL set): the clock stops while the
    // chains move, so less runs off before the next snap.
    if (
      firstDownThisSnap && rule.firstDownStopsClockInside > 0 && !state.overtime && !state.isGameOver &&
      (before.quarter === 2 || before.quarter === 4) && state.quarter === before.quarter &&
      before.timeSecs <= rule.firstDownStopsClockInside && state.possession === before.possession
    ) {
      state.pendingRunoff = Math.max(0, (state.pendingRunoff ?? 0) - rule.firstDownStopSecs);
    }
    settleCollegeOt(events);
    // A timeout doesn't change what the defense is showing; anything else sets up a new snap.
    if (userCall !== 'timeout' || !state.defLook) state.defLook = rollLook();
    state.offSet = rollOffSet();
    return events;
  }

  function runOnePlayInner(userCall?: PlayCallType, defCall?: DefensiveLook): PlayEvent[] {
    const events: PlayEvent[] = [];
    if (state.isGameOver) return events;

    // Handle kickoff choice (regular vs onside) if awaiting
    if (state.awaitingKickoffChoice) {
      state.awaitingKickoffChoice = false;
      if (userCall === 'onside_kick') {
        // Onside kick: ~15% success rate in the NFL
        const recovered = Math.random() < 0.15;
        if (recovered) {
          events.push(makeEvent('kickoff', '🏈 ONSIDE KICK — RECOVERED! The kicking team has the ball!', 0, false, 45));
          state.fieldPos = 45; // Recovered around midfield
          state.down = 1;
          state.yardsToGo = 10;
          // Don't switch possession — kicking team keeps it
        } else {
          events.push(makeEvent('kickoff', '🏈 Onside kick attempt — not recovered. Opponent takes over with great field position.', 0, false, 45));
          switchPossession(55); // Opponent gets it near midfield
        }
        return events;
      } else {
        // Regular kickoff (default)
        regularKickoff(events);
        return events;
      }
    }

    // Handle XP/2PT choice first if awaiting
    if (state.awaitingXpChoice) {
      if (userCall === 'extra_point' as PlayCallType) {
        runExtraPoint(events);
        return events;
      } else if (userCall === 'two_point' as PlayCallType) {
        beginTwoPointTry();
        return events;   // the engine now waits for the play call
      } else if (!userCall) {
        // AI auto-picks XP
        runExtraPoint(events);
        return events;
      }
      // If user sent a different call while awaiting XP, default to XP
      runExtraPoint(events);
      return events;
    }

    // Two-point try: the next call is the play itself
    if (state.awaitingTwoPointCall) {
      runTwoPointPlay(events, userCall);
      return events;
    }
    if (state.cpuTwoPointTry) {
      runCpuTwoPointPlay(events, defCall);
      return events;
    }

    // Handle timeout call — stops the clock: cancels the post-play runoff owed
    // by the previous play so the next snap doesn't burn 30s of runoff time.
    if (userCall === 'timeout' as PlayCallType) {
      callTimeout(events);
      state.pendingRunoff = 0;
      return events;
    }

    // Explicit user calls fire FIRST, before the pending-runoff drain. A user
    // who clicks "Field Goal" with 4 seconds left expects the kick to happen
    // regardless of the between-plays runoff the engine tracked — previously
    // the runoff consumed the clock to 0 and the quarter ended without the
    // kick ever firing, which tofftanaut reported as "nothing happens, the
    // quarter just ends" (4/21). Zero the runoff since the play supersedes it.
    if (userCall === 'field_goal') {
      state.pendingRunoff = 0;
      markOtSnap();
      runFieldGoal(events);
      checkTwoMinWarning(events);
      checkQuarterEnd(events);
      checkOvertimeEnd(events);
      return events;
    }
    if (state.down === 4 && userCall === 'punt') {
      state.pendingRunoff = 0;
      markOtSnap();
      runPunt(events);
      checkTwoMinWarning(events);
      checkQuarterEnd(events);
      checkOvertimeEnd(events);
      return events;
    }

    // CPU auto-timeout: a trailing CPU defense late in Q4 burns its timeouts to
    // stop the clock when the user (on offense) is running it out — e.g. the
    // user kneeling with a lead. The engine knows the user's side, so the CPU is
    // the other team. Previously `callTimeout()` was only reachable via the user
    // (`userCall === 'timeout'`), so the CPU never called one. (yo46363.)
    // Fire between plays — before the pending runoff drains below — so zeroing
    // it actually preserves the clock for the next snap.
    {
      const cpuSide: 'home' | 'away' = userSide === 'home' ? 'away' : 'home';
      const cpuTimeouts = cpuSide === 'home' ? state.homeTimeouts : state.awayTimeouts;
      const cpuScore = cpuSide === 'home' ? state.homeScore : state.awayScore;
      const oppScore = cpuSide === 'home' ? state.awayScore : state.homeScore;
      if (
        !state.overtime &&
        state.quarter === 4 &&
        state.timeSecs <= 90 &&
        (state.pendingRunoff ?? 0) > 0 && // only if there's clock to save
        state.possession !== cpuSide &&   // the user (CPU's opponent) has the ball
        cpuScore <= oppScore &&           // CPU trailing or tied — never stop the clock while leading
        cpuTimeouts > 0
      ) {
        // callTimeout zeroes nothing by itself; zero the runoff here so the
        // drain below is a no-op and the between-plays clock is preserved.
        if (callTimeout(events, cpuSide)) {
          state.pendingRunoff = 0;
        }
      }
    }

    // CPU offensive 2-minute drill: a trailing CPU WITH the ball late in Q4 burns a
    // timeout to stop the clock after an in-bounds play, preserving time to keep
    // driving for the tying/go-ahead score. Complements the defensive clock-stop
    // above — together they give the CPU real 2-minute clock management instead of
    // letting the clock bleed out. (yo46363 — CPU never called timeouts on offense.)
    if (cpuOffenseStopsClock()) {
      const cpuSide: 'home' | 'away' = userSide === 'home' ? 'away' : 'home';
      if (callTimeout(events, cpuSide)) {
        state.pendingRunoff = 0;
      }
    }

    // Consume the runoff owed by the previous play before running this one.
    // A timeout would have zeroed this out.
    if ((state.pendingRunoff ?? 0) > 0) {
      // A play the user called while the clock still showed time always snaps: the offense hurries to the line and
      // gets it off with a second left, instead of the runoff ending the quarter with the call never run. With no
      // call (auto-sim, the CPU's snaps) the full runoff comes off and the clock can expire.
      const owed = state.pendingRunoff!;
      advanceClock(userCall && state.timeSecs > 0 ? Math.min(owed, state.timeSecs - 1) : owed);
      state.pendingRunoff = 0;
      checkTwoMinWarning(events);
      if (state.timeSecs <= 0) {
        checkQuarterEnd(events);
        return events;
      }
    }

    // No call from the user: the offense decides for itself whether to kick, punt or run a play (autoDecision).
    // Last play of a half, too far out for a normal throw: an offense with no call heaves it (a team in range that
    // needs three still kicks; a punt here would only end the half).
    const scoreDiffNow = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
    const hailMary = !userCall && isHailMarySituation({ quarter: state.quarter, timeSecs: state.timeSecs, overtime: state.overtime, scoreDiff: scoreDiffNow, fieldPos: state.fieldPos });
    if (!userCall) {
      const decision = autoDecision(state.timeSecs);
      if (decision !== 'play' && !(hailMary && decision === 'punt')) {
        markOtSnap();
        if (decision === 'field_goal') runFieldGoal(events);
        else runPunt(events);
        checkTwoMinWarning(events);
        checkQuarterEnd(events);
        checkOvertimeEnd(events);
        return events;
      }
    }

    // 'go_for_it' falls through to a normal play (default to pass_short)

    // Kneel — QB takes a knee, loses 1-2 yards, burns ~40 seconds
    if (userCall === 'kneel') {
      const qbName = nameOrFallback(offKey().qb, 'the QB');
      const loss = 1 + Math.floor(Math.random() * 2); // -1 or -2
      markOtSnap();
      events.push(makeEvent('run', `🧎 ${qbName} takes a knee.`, -loss, false));
      bump(offKey().qb, { rushAttempts: 1, rushYards: -loss });
      state.fieldPos = Math.max(1, state.fieldPos - loss);
      state.yardsToGo += loss;
      advancePlayClock(40, 0);
      advanceDown();
      checkTwoMinWarning(events);
      checkQuarterEnd(events);
      // OT end checks — sudden-death ending only after both teams completed a possession.
      checkOvertimeEnd(events);
      if (collegeOT && !state.overtime && !state.isGameOver && state.quarter === 4 && state.timeSecs <= 0 && state.homeScore === state.awayScore) {
        startCollegeOtPeriod(events, 1, Math.random() < 0.5 ? 'home' : 'away');
      } else if (!state.overtime && !state.isGameOver && state.quarter === 4 && state.timeSecs <= 0 && state.homeScore === state.awayScore) {
        state.overtime = true; state.timeSecs = 600; state.quarter = 5;
        state.otPossessionsCompleted = 0;
        events.push(makeEvent('overtime', 'Overtime — both teams get a possession.', 0, false));
        doKickoffEvents(events);
      }
      return events;
    }

    // Determine play type
    let playType: LookPlay;
    if (userCall && (LOOK_PLAYS as string[]).includes(userCall)) playType = userCall as LookPlay;
    else if (userCall === 'go_for_it') playType = 'pass_short'; // default for 'go for it'
    else {
      // No user call — pick by down/distance. A CPU snap the user is calling the defense on was chosen when its set
      // was shown (rollOffSet), so the set the user read is the set this play came out of.
      const shown = state.possession !== userSide && state.offSet ? pendingCpuPlay : null;
      playType = shown ?? pickAutoPlay(state.timeSecs);
    }

    // The user's defensive call counts on a CPU scrimmage snap only
    const calledLook = !userCall && defCall && state.possession !== userSide ? defCall : null;
    const shownSet = calledLook ? (state.offSet ?? null) : null;
    const callPrefix = userCall ? (CALL_LABELS[playType] ?? '')
      : calledLook ? `${LOOK_INFO[calledLook].icon} vs ${LOOK_INFO[calledLook].label}` : '';

    // Execute the play
    // a called Run always goes to the back: the 10% QB keeper made 'Run' play out as a QB scramble (that's its own call)
    // The look only counts on a snap the user called: CPU snaps and auto-simmed user snaps play out as before.
    const look = userCall && state.possession === userSide ? (state.defLook ?? null) : null;
    const mod = lookModifier(playType, look ?? calledLook);
    if (userCall) { recentCalls.push(playType); if (recentCalls.length > TENDENCY_WINDOW) recentCalls.shift(); }
    const snapIdx = events.length;
    markOtSnap();
    if (hailMary) runHailMary(events);
    else if (playType === 'run') runRunPlay(events, userCall === 'run' ? 'rb' : undefined, callPrefix, mod);
    else if (playType === 'qb_run') runRunPlay(events, 'qb', callPrefix, mod);
    else if (playType === 'pass_short') runPassPlay(events, 'short', callPrefix, mod);
    else if (playType === 'pass_deep') runPassPlay(events, 'deep', callPrefix, mod);
    else if (playType === 'play_action') runPassPlay(events, 'play_action', callPrefix, mod);
    else runPassPlay(events, 'screen', callPrefix, mod);
    if (look && events[snapIdx]) { events[snapIdx].defLook = look; events[snapIdx].lookEdge = mod.edge; }
    if (calledLook && events[snapIdx]) {
      // the table's edge is the offense's; from the user's sideline it is the other way round
      events[snapIdx].userDefCall = calledLook;
      events[snapIdx].userDefEdge = mod.edge === 0 ? 0 : mod.edge > 0 ? -1 : 1;
      if (shownSet) events[snapIdx].offSet = shownSet;
    }

    checkTwoMinWarning(events);
    checkQuarterEnd(events);

    // OT end check — a decided game is over; a period that expired tied is a regular-season tie or another playoff period.
    checkOvertimeEnd(events);

    // Safety: if Q4 is over with tied score and OT wasn't triggered, force it
    if (collegeOT && !state.overtime && !state.isGameOver && state.quarter === 4 && state.timeSecs <= 0 && state.homeScore === state.awayScore) {
      startCollegeOtPeriod(events, 1, Math.random() < 0.5 ? 'home' : 'away');
    } else if (!state.overtime && !state.isGameOver && state.quarter === 4 && state.timeSecs <= 0 && state.homeScore === state.awayScore) {
      state.overtime = true;
      state.timeSecs = 600;
      state.quarter = 5;
      state.otPossessionsCompleted = 0;
      events.push(makeEvent('overtime', 'Overtime — both teams get a possession.', 0, false));
      doKickoffEvents(events);
    }

    return events;
  }

  return {
    runOnePlay,
    setCallDefense,
    callTimeoutFor,
    isUserOffense: () => false, // caller knows; this is here for completeness
    isFinished: () => state.isGameOver,
    getState: () => ({ ...state }),
    getPlayerStats: () => playerStats,
  };
}
