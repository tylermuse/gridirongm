import type { SimPlayer as Player, PlayerStats, GameResult, SimTeam as Team } from '../types';
import { COLLEGE_OT_SHOOTOUT_PERIOD, COLLEGE_OT_START, NFL_RULES, applyRatingRules, type RuleSet } from './ruleSet';
import { computeQBTier, getQBTierModifier } from './qbTierPyramid';
import { fieldGoalMakeProbability, stripSackLossChance, catchFumbleLossChance, playerAvailable } from './simulate';
import { getBestReturner } from './specialTeams';
import { hailMaryOdds, inTwoMinuteDrill, isHailMarySituation, lateGameMaxRunChance } from './lateGame';
import { lineupDepthChart } from './lineup';
import { DEEP_PICK_SHARE, resolveReturn, returnNote, returnSpotLabel, rollPickAirYards, rollReturn, type ReturnOutcome } from './returns';
import {
  CLOCK_STOPPED_TAIL, OOB_PLAY_SECS, OOB_SPOT_SECS, catchOutOfBoundsNote, oobStopsClockUntilSnap, rollCatchOutOfBounds,
  rollRunOutOfBounds, runOutOfBoundsNote, type OobSituation,
} from './outOfBounds';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Defensive timeouts auto-called when trailing at end of half/game.
 *  Emitted as a play event so the UI can display "Defense calls timeout!"
 *  and so the play-by-play makes sense in context. */
export type PlayType =
  | 'kickoff'
  | 'run'
  | 'pass_complete'
  | 'pass_incomplete'
  | 'sack'
  | 'interception'
  | 'fumble'
  | 'punt'
  | 'field_goal_good'
  | 'field_goal_miss'
  | 'touchdown'
  | 'extra_point'
  | 'penalty'
  | 'quarter_end'
  | 'halftime'
  | 'two_minute_warning'
  | 'overtime'
  | 'final'
  | 'turnover_downs'
  | 'timeout';

export interface PlayEvent {
  id: number;
  type: PlayType;
  /** Timeouts remaining per team after this event. Optional for backwards
   *  compatibility with older saved LiveGameResults. */
  homeTimeouts?: number;
  awayTimeouts?: number;
  description: string;
  quarter: number;
  timeStr: string;
  possession: 'home' | 'away';
  fieldPos: number;     // yards from own end zone (1-99; 99 = opp 1 yd line)
  down: number;
  yardsToGo: number;
  yardsGained: number;
  homeScore: number;
  awayScore: number;
  isScoring: boolean;
  /** A return (interception, lost fumble, punt, kickoff), as spotted by returns.ts, all in the RETURNING team's yard
   *  lines (from its own goal line): `returnFrom` where it got the ball (0 = in its own end zone), `returnYards` what
   *  the return gained, `returnTo` where the return ended and its drive starts (1-99; 100 = returned for a touchdown,
   *  and the event is `isScoring`). returnTo === returnFrom + returnYards except on a touchback. The play's line and
   *  the 3D sim tell the same return. Optional: older saved games carry only `returnTo` on picks, or none of them. */
  returnFrom?: number;
  returnYards?: number;
  returnTo?: number;
  /** A return touchdown whose try is its own event after it (Live Coach): the points this event's score carries for
   *  the returning team — 6. Unset: the try was taken as good on the play itself and the event carries 7. */
  returnPoints?: number;
  /** The part of `description` that credits a defender with the tackle or the pass breakup (" Tackled by T. Diggs."),
   *  exactly as it appears there. Code that finds the ball carrier by name cuts it out first, so a defender who shares
   *  a name with an opposing player is never taken for him. Optional: older events and plays with no credit lack it. */
  defNote?: string;
  /** A run or a catch that ended with the ball carrier out of bounds (outOfBounds.ts): the clock stopped, and the 3D
   *  sim runs him out at the sideline. Absent on every other play, and on events from older saved games. */
  outOfBounds?: boolean;
  /** Live Coach only: the look the defense showed on a snap the user called, and how the call fared against it
   *  (-1 the look had it covered, 0 even, +1 the call beat the look). See defensiveLooks.ts. */
  defLook?: import('./defensiveLooks').DefensiveLook;
  lookEdge?: -1 | 0 | 1;
  /** Live Coach only: the look the USER called on defense for this CPU snap, how it fared from the user's side
   *  (-1 the play beat it, 0 even, +1 the call had the play covered), and the set the offense showed. */
  userDefCall?: import('./defensiveLooks').DefensiveLook;
  userDefEdge?: -1 | 0 | 1;
  offSet?: import('./defensiveLooks').OffensiveSet;
  /** Cumulative bucket snapshots taken when this event was pushed. Used by
   *  the live-game UI to render running per-play box-score stats (tofftanaut
   *  + woahitsholly 4/27 — stats should refresh as plays go in, not just at
   *  end of game). Optional for backwards compatibility with older saves. */
  homeBucketSnap?: StatBucket;
  awayBucketSnap?: StatBucket;
  /** Live Coach engine events carry no bucket snapshots; instead the engine
   *  stamps its own cumulative per-player stats (plays IT ran since the pivot)
   *  onto the halftime event, so the Halftime Report can show first-half
   *  numbers for live-coached games. */
  engineStatsSnap?: Record<string, Partial<PlayerStats>>;
}

export interface LiveGameResult {
  events: PlayEvent[];
  homeScore: number;
  awayScore: number;
  playerStats: Record<string, Partial<PlayerStats>>;
  /** Per-quarter snapshots captured before each quarter's first play. Used by
   *  resimulateFromPoint() to rewind the sim to a quarter boundary, swap in a
   *  new game plan, and re-sim the rest of the game from there. */
  quarterSnapshots?: LiveGameSnapshot[];
}

/** Snapshot of game state + cumulative buckets at a quarter boundary. */
export interface LiveGameSnapshot {
  /** Quarter number (1-4 regular, 5+ for OT periods). */
  quarter: number;
  /** Index into the events[] array marking the first event of this quarter
   *  (or just after the kickoff for Q1/Q3/OT). All events at index < eventIndex
   *  are kept verbatim when rewinding to this snapshot. */
  eventIndex: number;
  /** Internal sim state at the snapshot point. Opaque to callers. */
  state: GameStateSnapshot;
  homeBucket: StatBucket;
  awayBucket: StatBucket;
}

/** Plain serializable copy of GameState — interface kept separate so the
 *  internal mutable GameState can keep its existing definition. */
export interface GameStateSnapshot {
  quarter: number;
  timeSecs: number;
  momentum: number;
  possession: 'home' | 'away';
  fieldPos: number;
  down: number;
  yardsToGo: number;
  homeScore: number;
  awayScore: number;
  twoMinWarningQ2Fired: boolean;
  twoMinWarningQ4Fired: boolean;
  overtime: boolean;
  /** Timeouts remaining per team (3 per half in the NFL). Reset at halftime. */
  homeTimeouts: number;
  awayTimeouts: number;
  /** College overtime only: the period about to be played (1 is the first) and who has the ball first in it. */
  otPeriod?: number;
  otFirst?: 'home' | 'away';
}

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

function gaussian(mean: number, std: number): number {
  const u = Math.max(1e-10, Math.random());
  return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ---------------------------------------------------------------------------
// Time formatting
// ---------------------------------------------------------------------------

function formatTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Field position formatting
// ---------------------------------------------------------------------------

function fieldPosLabel(pos: number, poss: 'home' | 'away'): string {
  // pos is yards from OWN end zone (1=own goal line, 99=opp 1)
  if (pos >= 50) {
    const oppYard = 100 - pos;
    return `OPP ${oppYard}`;
  }
  return `OWN ${pos}`;
}

// ---------------------------------------------------------------------------
// Player key extraction
// ---------------------------------------------------------------------------

interface KeyPlayers {
  qb: Player | null;
  rb: Player | null;
  wr1: Player | null;
  wr2: Player | null;
  wr3: Player | null;
  te: Player | null;
  ols: Player[];
  dl1: Player | null;
  lb1: Player | null;
  cb1: Player | null;
  cb2: Player | null;
  s1: Player | null;
  k: Player | null;
  // Position pools — used by the play loop to rotate carries / sacks / INTs
  // across the depth chart instead of piling everything on the first starter
  // (and making RB2/CB2/DL2/etc. invisible in the boxscore).
  rbs: Player[];
  wrs: Player[];
  tes: Player[];
  dls: Player[];
  lbs: Player[];
  cbs: Player[];
  safeties: Player[];
}

function extractKeyPlayers(players: Player[], depthChart?: Record<string, string[]>): KeyPlayers {
  // Order each position pool by the team's depth chart (the user's
  // intended starter ordering) instead of by creation order. Without
  // this, rbs[0] / wrs[0] / etc. is whichever player happened to be
  // generated first — which on imported rosters often puts the WRONG
  // player at index 0. Tofftanaut + Tyler confirmed RB2 was getting
  // ~2x RB1 carries (4/24); pickRusher weights index-0 at 1.0 and
  // index-1 at 0.35, so flipping the order flips the carry split.
  const byPos = (pos: string): Player[] => {
    // playerAvailable is the rule quick sim and Live Coach use, so a starter
    // the user set to play through an injury takes the field here too.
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
    // Append any available players not in the depth chart at the end (e.g.,
    // newly-signed FAs the user hasn't slotted yet).
    for (const p of available) {
      if (!seen.has(p.id)) ordered.push(p);
    }
    return ordered;
  };
  const wrs = byPos('WR');
  const cbs = byPos('CB');
  const safeties = byPos('S');
  const rbs = byPos('RB');
  const dls = byPos('DL');
  const lbs = byPos('LB');
  const tes = byPos('TE');
  return {
    qb: byPos('QB')[0] ?? null,
    rb: rbs[0] ?? null,
    wr1: wrs[0] ?? null,
    wr2: wrs[1] ?? null,
    wr3: wrs[2] ?? null,
    te: tes[0] ?? null,
    ols: byPos('OL'),
    dl1: dls[0] ?? null,
    lb1: lbs[0] ?? null,
    cb1: cbs[0] ?? safeties[0] ?? null,
    cb2: cbs[1] ?? safeties[0] ?? null,
    s1: safeties[0] ?? null,
    k: byPos('K')[0] ?? null,
    rbs,
    wrs,
    tes,
    dls,
    lbs,
    cbs,
    safeties,
  };
}

/** Pick a player from the pool weighted by a caller-provided score. Higher
 *  score → higher probability. All-zero weights degrade to uniform. */
export function pickWeighted<T>(pool: T[], weight: (p: T) => number): T | null {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  const weights = pool.map(p => Math.max(0.01, weight(p)));
  const total = weights.reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** Pick the rusher for a carry. RB1 still gets the lion's share (workhorse
 *  back logic) but RB2/RB3 see real touches. OVR-biased so better backs get
 *  more carries even within the pool. */
export function pickRusher(rbs: Player[]): Player | null {
  return pickWeighted(rbs, (p, i = rbs.indexOf(p)) => {
    const depthWeight = i === 0 ? 1.0 : i === 1 ? 0.35 : i === 2 ? 0.12 : 0.05;
    const ovrScale = 0.5 + p.ratings.overall / 100;
    return depthWeight * ovrScale;
  });
}

/** Pick the sacker. DL disproportionately get pressure, LBs contribute too. */
export function pickSacker(dls: Player[], lbs: Player[]): Player | null {
  const pool = [...dls, ...lbs];
  return pickWeighted(pool, p => {
    const base = p.position === 'DL' ? 2.5 : 1.0;
    const skill = (p.ratings.passRush ?? 60) + (p.ratings.strength ?? 60) * 0.4;
    return base * skill;
  });
}

/** Pick the interceptor. CBs most likely, safeties second, LBs rare. */
export function pickInterceptor(cbs: Player[], safeties: Player[], lbs: Player[]): Player | null {
  const pool = [...cbs, ...safeties, ...lbs];
  return pickWeighted(pool, p => {
    const base = p.position === 'CB' ? 3.0 : p.position === 'S' ? 1.5 : 0.3;
    const skill = (p.ratings.coverage ?? 60) + (p.ratings.awareness ?? 60) * 0.5;
    return base * skill;
  });
}

/** The defensive position pools, each in depth-chart order. */
export interface DefenderPools { dls: Player[]; lbs: Player[]; cbs: Player[]; safeties: Player[] }

/** Men past the usual starters at a position rarely make the play: they are on the field far less. */
const STARTER_SLOTS: Record<string, number> = { DL: 4, LB: 4, CB: 3, S: 2 };
function depthFactor(pool: Player[], p: Player): number {
  return pool.indexOf(p) < (STARTER_SLOTS[p.position] ?? 3) ? 1 : 0.3;
}

/** Pick who makes the tackle on a run or a completion. Same position split as the quick sim (simulate.ts): linebackers
 *  lead, the line gets more of the runs and the secondary more of the catches, scaled by tackling and overall. */
export function pickTackler(d: DefenderPools, kind: 'run' | 'pass'): Player | null {
  const posWeight: Record<string, number> = kind === 'run'
    ? { LB: 2.0, DL: 1.6, S: 1.5, CB: 1.0 }
    : { LB: 2.2, S: 1.8, CB: 1.4, DL: 1.0 };
  const entries = [d.lbs, d.dls, d.safeties, d.cbs].flatMap(pool => pool.map(p => ({
    p,
    w: (posWeight[p.position] ?? 1) * ((p.ratings.tackling ?? 60) / 70) * Math.max(0.1, p.ratings.overall / 80) * depthFactor(pool, p),
  })));
  return pickWeighted(entries, e => e.w)?.p ?? null;
}

/** Pick the man in coverage who breaks up an incompletion: corners by slot, safeties about a quarter of the time,
 *  a linebacker now and then. */
export function pickPassDefender(d: DefenderPools): Player | null {
  const entries = [
    ...d.cbs.map((p, i) => ({ p, w: (i === 0 ? 4 : i === 1 ? 3 : i === 2 ? 2 : 0.5) * ((p.ratings.coverage ?? 60) / 70) })),
    ...d.safeties.map((p, i) => ({ p, w: (i < 2 ? 1.5 : 0.4) * ((p.ratings.coverage ?? 60) / 70) })),
    ...d.lbs.map((p, i) => ({ p, w: (i < 3 ? 0.5 : 0.15) * ((p.ratings.coverage ?? 60) / 70) })),
  ];
  return pickWeighted(entries, e => e.w)?.p ?? null;
}

/** Share of incompletions a defender in coverage breaks up (the quick sim credits a deflection on 40%), and the share
 *  batted down at the line by a rusher. */
export const PASS_BREAKUP_CHANCE = 0.34;
export const BATTED_AT_LINE_CHANCE = 0.07;

/** The sentence added to a run or a completion that names the tackler. `name` is already formatted for the feed.
 *  Kept clear of the words other code reads a play line for (deep, screen, scramble, sack, fumble, batted). */
export function tackleNote(name: string, yards: number): string {
  if (yards < 0) {
    return pick([
      ` ${name} makes the stop in the backfield.`,
      ` Dropped for the loss by ${name}.`,
      ` ${name} gets him behind the line.`,
    ]);
  }
  if (yards === 0) {
    return pick([
      ` Stopped by ${name}.`,
      ` ${name} makes the stop.`,
      ` ${name} meets him at the line.`,
    ]);
  }
  if (yards >= 15) {
    return pick([
      ` ${name} finally brings him down.`,
      ` ${name} makes the saving tackle.`,
      ` Run down by ${name}.`,
    ]);
  }
  return pick([
    ` Tackled by ${name}.`,
    ` ${name} makes the tackle.`,
    ` Brought down by ${name}.`,
    ` ${name} makes the stop.`,
  ]);
}

/** Pick a pass target. WRs are weighted by depth-chart slot, TEs and the
 *  receiving back get a fixed share. Mirrors the slot-percentage logic that
 *  existed before but uses pickWeighted so the exact same player isn't
 *  targeted every single play — variety within the WR pool is now real. */
export function pickReceiver(wrs: Player[], tes: Player[], rbs: Player[]): Player | null {
  const entries: { p: Player; w: number }[] = [];
  const depthWeights = [1.0, 0.75, 0.50, 0.15];
  wrs.slice(0, 4).forEach((p, i) => {
    entries.push({ p, w: depthWeights[i] * (0.5 + (p.ratings.catching ?? 60) / 100) });
  });
  if (tes[0]) entries.push({ p: tes[0], w: 0.65 });
  if (rbs[0]) entries.push({ p: rbs[0], w: 0.43 });
  if (entries.length === 0) return null;
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of entries) { r -= e.w; if (r <= 0) return e.p; }
  return entries[entries.length - 1].p;
}

function playerTag(p: Player | null, fallback: string): string {
  if (!p) return fallback;
  const initial = p.firstName ? p.firstName[0] + '.' : '';
  return `${initial} ${p.lastName} ${p.position}`;
}

function rating(p: Player | null, key: keyof Player['ratings'], fallback = 70): number {
  return p ? p.ratings[key] : fallback;
}

// ---------------------------------------------------------------------------
// Description templates
// ---------------------------------------------------------------------------

function descRun(rb: Player | null, yards: number, fieldPosLabel_: string): string {
  const name = playerTag(rb, 'the running back');
  const abs = Math.abs(yards);
  if (yards === 0) {
    return pick([
      `${name} stuffed at the line for no gain.`,
      `Stack at the line — ${name} gains nothing.`,
    ]);
  }
  if (yards < 0) {
    return pick([
      `${name} stopped for a loss of ${abs} yard${abs !== 1 ? 's' : ''}.`,
      `Nowhere to go. ${name} gets swallowed up behind the line.`,
      `The defense blows this one up. ${name} loses ${abs}.`,
    ]);
  }
  if (yards >= 15) {
    return pick([
      `${name} breaks free for a big gain of ${yards} yards!`,
      `${name} takes it ${yards} yards, weaving through traffic!`,
      `Explosive run — ${name} rumbles ${yards} yards!`,
      `Patience from ${name}... finds a crease... bursts through for ${yards} yards!`,
      `Spin move! ${name} makes a defender miss and rips off ${yards}!`,
    ]);
  }
  if (yards >= 8) {
    return pick([
      `${name} grinds forward for ${yards} yards.`,
      `Nice carry by ${name} — ${yards} yards.`,
      `${name} picks up ${yards} on the carry.`,
    ]);
  }
  return pick([
    `${name} runs for ${yards} yard${yards !== 1 ? 's' : ''}.`,
    `${name} pushes ahead for ${yards}.`,
    `Short gain — ${name} gets ${yards}.`,
  ]);
}

function descPassComplete(
  qb: Player | null,
  receiver: Player | null,
  yards: number,
  isLong: boolean,
): string {
  const qbName = playerTag(qb, 'the quarterback');
  const recName = playerTag(receiver, 'the receiver');
  const star = isLong ? ' 🎯' : '';
  if (yards >= 30) {
    return pick([
      `${qbName} airs it out — ${recName} hauls in a massive ${yards}-yard strike!${star}`,
      `Deep ball! ${recName} catches a ${yards}-yarder from ${qbName}!${star}`,
      `${qbName} finds ${recName} deep for ${yards} yards!${star}`,
      `Beautiful throw by ${qbName} — drops it in the bucket to ${recName} for ${yards} yards!${star}`,
      `${recName} gets behind the secondary! ${qbName} delivers a ${yards}-yard bomb!${star}`,
    ]);
  }
  if (yards >= 20) {
    return pick([
      `${qbName} hits ${recName} for ${yards} yards!${star}`,
      `${recName} with the catch, picks up ${yards} yards!${star}`,
      `Big play — ${recName} hauls in a ${yards}-yard pass from ${qbName}.${star}`,
      `Play-action works perfectly. ${qbName} finds ${recName} wide open for ${yards}.${star}`,
      `${qbName} with the touch pass — ${recName} secures it for ${yards}.${star}`,
    ]);
  }
  if (yards >= 10) {
    return pick([
      `${qbName} connects with ${recName} for ${yards} yards.`,
      `Solid gain — ${recName} catches it for ${yards}.`,
      `${recName} grabs the pass and picks up ${yards} yards.`,
      `Timing route — ${qbName} to ${recName} on the out cut. Clean ${yards}-yard pickup.`,
      `${qbName} fires over the middle to ${recName}. ${yards} yards.`,
    ]);
  }
  return pick([
    `${qbName} dumps off to ${recName} for ${yards} yards.`,
    `Short pass — ${recName} gains ${yards}.`,
    `${recName} with the reception, ${yards} yards.`,
  ]);
}

function descPassIncomplete(qb: Player | null, receiver: Player | null): string {
  const qbName = playerTag(qb, 'the quarterback');
  const recName = playerTag(receiver, 'the receiver');
  return pick([
    `Incomplete — ${qbName} misses ${recName} downfield.`,
    `${qbName} overthrows ${recName}. Incomplete.`,
    `Pass falls incomplete, ${recName} couldn't hold on.`,
  ]);
}

/** An incompletion a defender in coverage broke up: the line, and the part of it that credits him. */
function descPassBrokenUp(qb: Player | null, receiver: Player | null, defender: Player): { base: string; note: string } {
  const qbName = playerTag(qb, 'the quarterback');
  const recName = playerTag(receiver, 'the receiver');
  const d = playerTag(defender, 'the defender');
  return pick([
    { base: `Incomplete — ${qbName} throws for ${recName},`, note: ` broken up by ${d}.` },
    { base: `${qbName} fires for ${recName}.`, note: ` ${d} knocks it away. Incomplete.` },
    { base: `${qbName} targets ${recName}`, note: ` but ${d} breaks it up.` },
    { base: `${qbName} looks for ${recName}.`, note: ` ${d} gets a hand in there. Incomplete.` },
  ]);
}

/** An incompletion batted down at the line by a rusher (the 3D sim keys on "batted down"). */
function descPassBatted(qb: Player | null, receiver: Player | null, rusher: Player | null): { base: string; note: string } {
  const qbName = playerTag(qb, 'the quarterback');
  const recName = playerTag(receiver, 'the receiver');
  return {
    base: `${qbName} intended for ${recName} but it's batted down at the line.`,
    note: rusher ? ` ${playerTag(rusher, 'the rusher')} gets a hand on it.` : '',
  };
}

function descSack(qb: Player | null, dl: Player | null, yards: number): string {
  const qbName = playerTag(qb, 'the quarterback');
  const dlName = playerTag(dl, 'the defender');
  return pick([
    `💥 ${dlName} gets home — ${qbName} sacked for ${Math.abs(yards)} yards!`,
    `💥 Sack! ${dlName} brings down ${qbName} for a ${Math.abs(yards)}-yard loss!`,
    `💥 ${qbName} has no time — taken down by ${dlName} for a loss of ${Math.abs(yards)}.`,
    `💥 ${dlName} beats the tackle off the edge and buries ${qbName}!`,
    `💥 Interior pressure! ${dlName} collapses the pocket — ${Math.abs(yards)}-yard loss.`,
    `💥 ${qbName} holds it too long — ${dlName} cleans up for the sack!`,
  ]);
}

function descInterception(qb: Player | null, cb: Player | null): string {
  const qbName = playerTag(qb, 'the quarterback');
  const cbName = playerTag(cb, 'the defender');
  return pick([
    `🚨 Intercepted! ${cbName} picks off ${qbName}!`,
    `🚨 ${qbName} throws into coverage — ${cbName} makes the pick!`,
    `🚨 Turnover! ${cbName} intercepts the pass from ${qbName}!`,
    `🚨 ${cbName} reads ${qbName}'s eyes the whole way — easy interception!`,
    `🚨 ${qbName} forces it into double coverage — ${cbName} makes him pay!`,
    `🚨 Tipped at the line! ${cbName} comes down with the pick!`,
  ]);
}

function descFumble(rb: Player | null, lb: Player | null): string {
  const rbName = playerTag(rb, 'the ball carrier');
  const lbName = playerTag(lb, 'the defender');
  return pick([
    `Fumble! ${rbName} loses the ball — recovered by ${lbName}!`,
    `${lbName} strips ${rbName} — turnover on the field!`,
    `Ball is out! ${rbName} fumbles and ${lbName} pounces on it!`,
  ]);
}

/** Strip-sack: logged as its own 'fumble' event right after the sack. */
function descStripSack(qb: Player | null, sacker: Player | null, recoverer: Player | null): string {
  const qbName = playerTag(qb, 'the quarterback');
  const sName = playerTag(sacker, 'the rusher');
  const rName = playerTag(recoverer, 'the defense');
  const self = !!sacker && !!recoverer && sacker.id === recoverer.id;
  return pick(self ? [
    `Fumble! Strip-sack — ${sName} knocks it out of ${qbName}'s hands and recovers it himself!`,
    `Ball is out! ${sName} strips ${qbName} and falls on it — turnover!`,
  ] : [
    `Fumble! Strip-sack — ${sName} knocks it out of ${qbName}'s hands and ${rName} recovers!`,
    `Ball is out! ${sName} strips ${qbName} — ${rName} pounces on it!`,
  ]);
}

/** Fumble after the catch: logged as its own 'fumble' event right after the completion. */
function descCatchFumble(receiver: Player | null, recoverer: Player | null): string {
  const recName = playerTag(receiver, 'the receiver');
  const rName = playerTag(recoverer, 'the defense');
  return pick([
    `Fumble! ${recName} has it punched out after the catch — recovered by ${rName}!`,
    `Ball is out! ${recName} coughs it up after the catch and ${rName} falls on it!`,
  ]);
}

/** A fumble the OFFENSE recovers (about half of NFL fumbles): appended to the play's own line — no 'fumble' event, no
 *  change of possession, the drive goes on. The recoverer is the last offensive player named after "FUMBLE!" / "Ball is out!". */
function keptFumbleTail(carrier: Player | null, recoverer: Player | null): string {
  const c = playerTag(carrier, 'the ball carrier');
  if (!recoverer || recoverer === carrier) {
    return pick([
      ` FUMBLE! ${c} puts it on the ground — but falls right back on it. Offense keeps it.`,
      ` FUMBLE! The ball squirts loose, but ${c} recovers his own fumble.`,
    ]);
  }
  const r = playerTag(recoverer, 'a teammate');
  return pick([
    ` FUMBLE! ${c} coughs it up — but ${r} falls on it. Offense keeps it.`,
    ` Ball is out! ${r} dives on it — the offense keeps the ball.`,
  ]);
}
/** Who on the offense falls on a fumble it keeps: often the carrier himself, otherwise a man from `pool`. */
function keptRecoverer(carrier: Player | null, pool: Player[]): Player | null {
  const mates = pool.filter(p => p !== carrier);
  return mates.length === 0 || Math.random() < 0.4 ? carrier : pick(mates);
}

function descPunt(yards: number): string {
  return pick([
    `Punt — ${yards} yards.`,
    `Kicks it ${yards} yards.`,
    `Booming ${yards}-yard punt flips the field.`,
  ]);
}

function descFieldGoalGood(yards: number, k: Player | null): string {
  const kName = playerTag(k, 'the kicker');
  return pick([
    `${kName} hits the ${yards}-yard field goal — it's good! 🏈`,
    `Field goal from ${yards} — ${kName} splits the uprights! 🏈`,
    `${kName} boots a ${yards}-yarder through — 3 points! 🏈`,
  ]);
}

function descFieldGoalMiss(yards: number, k: Player | null): string {
  const kName = playerTag(k, 'the kicker');
  return pick([
    `${kName} misses the ${yards}-yard attempt. Wide right!`,
    `No good — ${kName}'s ${yards}-yarder is off the mark.`,
    `${kName} pulls the ${yards}-yard field goal. No good.`,
  ]);
}

function descTouchdown(
  isRush: boolean,
  scorer: Player | null,
  qb: Player | null,
  yards: number,
): string {
  const scorerName = playerTag(scorer, 'the ball carrier');
  const qbName = playerTag(qb, 'the quarterback');
  if (isRush) {
    return pick([
      `🏈 TOUCHDOWN! ${scorerName} punches it in from ${yards} yard${yards !== 1 ? 's' : ''} out!`,
      `🏈 TOUCHDOWN! ${scorerName} crosses the goal line!`,
      `🏈 ${scorerName} scores on the ${yards}-yard rush! TOUCHDOWN!`,
      `🏈 ${scorerName} stretches across the goal line! ${yards}-yard TD!`,
      `🏈 Dive to the pylon by ${scorerName}! TOUCHDOWN!`,
    ]);
  }
  return pick([
    `🏈 TOUCHDOWN! ${qbName} hits ${scorerName} for the ${yards}-yard score!`,
    `🏈 ${scorerName} hauls in the ${yards}-yard pass — TOUCHDOWN!`,
    `🏈 ${qbName} to ${scorerName} — ${yards}-yard TOUCHDOWN! What a throw!`,
    `🏈 ${qbName} rolls right, fires — ${scorerName} makes the grab in the end zone! TOUCHDOWN!`,
    `🏈 END ZONE! ${scorerName} gets in! ${yards}-yard score from ${qbName}!`,
  ]);
}

function descExtraPoint(good: boolean, k: Player | null): string {
  const kName = playerTag(k, 'the kicker');
  return good
    ? `${kName} nails the extra point. PAT is good.`
    : `Extra point is no good — ${kName} misses!`;
}

function descKickoff(): string {
  return pick([
    'Kickoff to start the drive.',
    'Ball put into play on the kickoff.',
    'Kicking team lines up — kickoff.',
  ]);
}

function descPenalty(penaltyName: string, yards: number, side: string): string {
  const dir = yards > 0 ? `${yards}-yard gain` : `${Math.abs(yards)}-yard loss`;
  return pick([
    `🚩 Penalty — ${penaltyName} on the ${side}. ${dir}.`,
    `🚩 Flag on the play! ${penaltyName}. ${dir}.`,
    `🚩 ${penaltyName} called — ${dir} for the offense.`,
  ]);
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

interface GameState {
  quarter: number;
  timeSecs: number;       // seconds left in quarter (starts at 900)
  momentum: number;       // -100 to +100 (negative=away, positive=home)
  possession: 'home' | 'away';
  fieldPos: number;       // yards from own end zone
  down: number;
  yardsToGo: number;
  homeScore: number;
  awayScore: number;
  twoMinWarningQ2Fired: boolean;
  twoMinWarningQ4Fired: boolean;
  overtime: boolean;
  /** Timeouts remaining per team (3 per half in the NFL). Reset at halftime. */
  homeTimeouts: number;
  awayTimeouts: number;
  /** College overtime only (see GameStateSnapshot). */
  otPeriod?: number;
  otFirst?: 'home' | 'away';
}

// ---------------------------------------------------------------------------
// Stat tracking (accumulated during simulation)
// ---------------------------------------------------------------------------

export interface PerReceiverStat {
  targets: number;
  receptions: number;
  yards: number;
  tds: number;
}

export interface PerRusherStat {
  attempts: number;
  yards: number;
  tds: number;
  fumbles: number;
}

/** What one defender did on the plays that name him: tackles (and the ones for a loss), passes broken up, fumbles forced. */
export interface PerDefenderStat {
  tackles: number;
  tfls: number;
  pds: number;
  ffs: number;
}

export interface StatBucket {
  passAttempts: number;
  passCompletions: number;
  passYards: number;
  passTDs: number;
  interceptions: number;
  rushAttempts: number;
  rushYards: number;
  rushTDs: number;
  // QB-specific rushing — tracked separately so designed runs and scrambles
  // get credited to the QB instead of being lumped into the RB stat line.
  qbRushAttempts: number;
  qbRushYards: number;
  qbRushTDs: number;
  receivingTargets: number;
  receptions: number;
  receivingYards: number;
  receivingTDs: number;
  sacks: number;
  defensiveINTs: number;
  tackles: number;
  fieldGoalAttempts: number;
  fieldGoalsMade: number;
  extraPointAttempts: number;
  extraPointsMade: number;
  // Per-receiver accumulator, keyed by player id. Credited as each pass event
  // fires so the sum across all receivers matches QB passing totals exactly
  // (no share-based distribution drift, no ghost TDs).
  perReceiver: Record<string, PerReceiverStat>;
  // Per-rusher accumulator — each run play picks an RB from the pool and
  // credits here, so RB2/RB3 see carries proportional to depth weighting.
  perRusher: Record<string, PerRusherStat>;
  // Defensive per-player accumulators: the sim picks the sacker / interceptor
  // from the position pool when the play fires, so the live feed and the
  // boxscore both reflect real rotation instead of piling onto DL1/CB1.
  perSacker: Record<string, number>;
  perInterceptor: Record<string, number>;
  // Tackles, pass breakups and forced fumbles, credited to the defender the play-by-play line names, so the feed and
  // the box score agree. Optional: buckets from before per-play credit don't carry it.
  perDefender?: Record<string, PerDefenderStat>;
}

function emptyBucket(): StatBucket {
  return {
    passAttempts: 0, passCompletions: 0, passYards: 0, passTDs: 0, interceptions: 0,
    rushAttempts: 0, rushYards: 0, rushTDs: 0,
    qbRushAttempts: 0, qbRushYards: 0, qbRushTDs: 0,
    receivingTargets: 0, receptions: 0, receivingYards: 0, receivingTDs: 0,
    sacks: 0, defensiveINTs: 0, tackles: 0,
    fieldGoalAttempts: 0, fieldGoalsMade: 0,
    extraPointAttempts: 0, extraPointsMade: 0,
    perReceiver: {},
    perRusher: {},
    perSacker: {},
    perInterceptor: {},
    perDefender: {},
  };
}

/** Deep-clone a bucket so snapshot/resume spreads don't alias the per-player maps. */
function cloneBucket(b: StatBucket): StatBucket {
  const perReceiver: Record<string, PerReceiverStat> = {};
  for (const [id, rec] of Object.entries(b.perReceiver)) perReceiver[id] = { ...rec };
  const perRusher: Record<string, PerRusherStat> = {};
  for (const [id, rec] of Object.entries(b.perRusher)) perRusher[id] = { ...rec };
  const perDefender: Record<string, PerDefenderStat> = {};
  for (const [id, rec] of Object.entries(b.perDefender ?? {})) perDefender[id] = { ...rec };
  return {
    ...b,
    perReceiver,
    perRusher,
    perSacker: { ...b.perSacker },
    perInterceptor: { ...b.perInterceptor },
    perDefender,
  };
}

function creditReceiver(
  bucket: StatBucket,
  receiverId: string,
  patch: Partial<PerReceiverStat>,
): void {
  const cur = bucket.perReceiver[receiverId] ?? { targets: 0, receptions: 0, yards: 0, tds: 0 };
  bucket.perReceiver[receiverId] = {
    targets: cur.targets + (patch.targets ?? 0),
    receptions: cur.receptions + (patch.receptions ?? 0),
    yards: cur.yards + (patch.yards ?? 0),
    tds: cur.tds + (patch.tds ?? 0),
  };
}

function creditRusher(
  bucket: StatBucket,
  rusherId: string,
  patch: Partial<PerRusherStat>,
): void {
  const cur = bucket.perRusher[rusherId] ?? { attempts: 0, yards: 0, tds: 0, fumbles: 0 };
  bucket.perRusher[rusherId] = {
    attempts: cur.attempts + (patch.attempts ?? 0),
    yards: cur.yards + (patch.yards ?? 0),
    tds: cur.tds + (patch.tds ?? 0),
    fumbles: cur.fumbles + (patch.fumbles ?? 0),
  };
}

function creditDefender(
  bucket: StatBucket,
  defenderId: string,
  patch: Partial<PerDefenderStat>,
): void {
  const map = (bucket.perDefender ??= {});
  const cur = map[defenderId] ?? { tackles: 0, tfls: 0, pds: 0, ffs: 0 };
  map[defenderId] = {
    tackles: cur.tackles + (patch.tackles ?? 0),
    tfls: cur.tfls + (patch.tfls ?? 0),
    pds: cur.pds + (patch.pds ?? 0),
    ffs: cur.ffs + (patch.ffs ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Main simulator
// ---------------------------------------------------------------------------

export interface LiveGamePlan {
  passRate: number;
  aggressiveness: 'conservative' | 'balanced' | 'aggressive';
  redZoneStrategy: 'run' | 'balanced' | 'pass';
  userTeamSide: 'home' | 'away';
}

export function simulatePlayByPlay(
  homeTeam: Team,
  awayTeam: Team,
  homePlayers: Player[],
  awayPlayers: Player[],
  isPlayoff: boolean = false,
  mcafeeMode: boolean = false,
  /** Optional user game plan applied only when the user's team is on offense. */
  userGamePlan?: LiveGamePlan,
  /** Optional rewind hooks. When provided, the sim starts from the given state
   *  and bucket totals instead of running from kickoff. Used by
   *  resimulateFromPoint() to splice a new game plan into a partially-played
   *  game without losing the events the user has already watched. */
  resumeFrom?: {
    state: GameStateSnapshot;
    homeBucket: StatBucket;
    awayBucket: StatBucket;
    /** Existing event id counter to continue from (so re-sim event ids don't collide). */
    nextEventId: number;
  },
  /** League rules for the live engines. Defaults to the NFL set, which is BS Football's behavior unchanged. */
  rules: RuleSet = NFL_RULES,
): LiveGameResult {
  const rule = rules.live;
  const collegeOT = rule.overtime === 'college';
  // Rating rules (RuleSet): the same stretch and home lift the quick sim applies. The NFL set returns the rosters as given.
  ({ home: homePlayers, away: awayPlayers } = applyRatingRules(homePlayers, awayPlayers, rule));
  // Lined up per game so each formation slot's player starts (lineup.ts).
  const homeKey = extractKeyPlayers(homePlayers, lineupDepthChart(homeTeam, homePlayers));
  const awayKey = extractKeyPlayers(awayPlayers, lineupDepthChart(awayTeam, awayPlayers));

  // QB tier modifiers: ±3% on completion probability
  const homeQBTierMod = homeKey.qb ? getQBTierModifier(computeQBTier(homeKey.qb)) : 0;
  const awayQBTierMod = awayKey.qb ? getQBTierModifier(computeQBTier(awayKey.qb)) : 0;

  const homeBucket = resumeFrom ? cloneBucket(resumeFrom.homeBucket) : emptyBucket();
  const awayBucket = resumeFrom ? cloneBucket(resumeFrom.awayBucket) : emptyBucket();

  const events: PlayEvent[] = [];
  let playId = resumeFrom ? resumeFrom.nextEventId : 0;

  const state: GameState = resumeFrom
    ? { ...resumeFrom.state, homeTimeouts: resumeFrom.state.homeTimeouts ?? 3, awayTimeouts: resumeFrom.state.awayTimeouts ?? 3 }
    : {
        quarter: 1,
        timeSecs: 900,
        momentum: 0,
        possession: Math.random() < 0.5 ? 'home' : 'away',
        fieldPos: 25,
        down: 1,
        yardsToGo: 10,
        homeScore: 0,
        awayScore: 0,
        twoMinWarningQ2Fired: false,
        twoMinWarningQ4Fired: false,
        overtime: false,
        homeTimeouts: 3,
        awayTimeouts: 3,
      };

  // Quarter snapshots — captured before each quarter's first play.
  const quarterSnapshots: LiveGameSnapshot[] = [];
  function captureSnapshot() {
    quarterSnapshots.push({
      quarter: state.quarter,
      eventIndex: events.length,
      state: { ...state },
      homeBucket: cloneBucket(homeBucket),
      awayBucket: cloneBucket(awayBucket),
    });
  }

  // Helpers to get current offense/defense key players
  function offKey(): KeyPlayers { return state.possession === 'home' ? homeKey : awayKey; }
  function defKey(): KeyPlayers { return state.possession === 'home' ? awayKey : homeKey; }
  function offBucket(): StatBucket { return state.possession === 'home' ? homeBucket : awayBucket; }
  function defBucket(): StatBucket { return state.possession === 'home' ? awayBucket : homeBucket; }

  function addEvent(
    type: PlayType,
    description: string,
    yardsGained: number,
    isScoring: boolean,
    overrideFieldPos?: number,
  ): PlayEvent {
    const ev: PlayEvent = {
      id: playId++,
      type,
      description,
      quarter: state.quarter,
      timeStr: formatTime(state.timeSecs),
      possession: state.possession,
      fieldPos: overrideFieldPos ?? state.fieldPos,
      down: state.down,
      yardsToGo: state.yardsToGo,
      yardsGained,
      homeScore: state.homeScore,
      awayScore: state.awayScore,
      isScoring,
      homeTimeouts: state.homeTimeouts,
      awayTimeouts: state.awayTimeouts,
    };
    // Snapshot the cumulative buckets onto this event so the live-game UI
    // can render running per-play box-score stats. cloneBucket is shallow
    // on the simple counters but copies the per-player maps so later plays
    // don't mutate this snapshot.
    ev.homeBucketSnap = cloneBucket(homeBucket);
    ev.awayBucketSnap = cloneBucket(awayBucket);
    events.push(ev);
    return ev;
  }

  /** The tackle on a run or completion that didn't score: picks the defender, credits him, and returns the sentence
   *  that names him for the play's line. Call before addEvent so the event's bucket snapshot includes the tackle. */
  function creditTackle(kind: 'run' | 'pass', yards: number): { tackler: Player | null; note: string } {
    const tackler = pickTackler(defKey(), kind);
    if (!tackler) return { tackler: null, note: '' };
    const db = defBucket();
    db.tackles += 1;
    creditDefender(db, tackler.id, { tackles: 1, tfls: yards < 0 ? 1 : 0 });
    return { tackler, note: tackleNote(playerTag(tackler, 'the defender'), yards) };
  }

  function switchPossession(newFieldPos = 25) {
    state.possession = state.possession === 'home' ? 'away' : 'home';
    state.fieldPos = newFieldPos;
    state.down = 1;
    state.yardsToGo = 10;
  }

  /** A return that reached the end zone: 7 to the team that did NOT have the ball when the play was logged (the same
   *  convention as every return touchdown here: the try is taken as good), and that team then kicks off. */
  function scoreReturnTouchdown(ev: PlayEvent) {
    // Overtime here is sudden death: the return wins the game — 6, no try (see doTouchdown).
    const points = state.overtime ? 6 : 7;
    if (state.possession === 'home') state.awayScore += points;
    else state.homeScore += points;
    ev.isScoring = true;
    ev.homeScore = state.homeScore;   // the play's line shows the score it made
    ev.awayScore = state.awayScore;
    shiftMomentum(-25);
    switchPossession(35);
    if (state.overtime) return;   // the game is over: nobody kicks off (the main loop ends it)
    doKickoff();
  }

  /** Stamp a return on the event that tells it, then hand the ball over at the spot returns.ts gave — or score it. */
  function applyReturn(ev: PlayEvent, out: ReturnOutcome) {
    ev.returnFrom = out.from;
    ev.returnYards = out.returnYards;
    ev.returnTo = out.fieldPos;
    if (out.result === 'touchdown') {
      scoreReturnTouchdown(ev);
      return;
    }
    switchPossession(clamp(out.fieldPos, 1, 99));
  }

  /** A turnover at `spot` (the offense's yard line where the ball was caught / recovered): rolls the return, tells it
   *  in the event's own line, and changes possession where the return ended. */
  function turnoverReturn(kind: 'interception' | 'fumble', ev: PlayEvent, spot: number) {
    const out = rollReturn(kind, spot);
    ev.description += returnNote(kind, out);
    applyReturn(ev, out);
  }

  function doKickoff() {
    if (mcafeeMode) {
      // Onside kick check: if kicking team is trailing in Q4 with < 5 min
      const kickScore = state.possession === 'home' ? state.homeScore : state.awayScore;
      const recvScore = state.possession === 'home' ? state.awayScore : state.homeScore;
      const shouldOnside = state.quarter >= 4 && state.timeSecs <= 300 && kickScore < recvScore;

      if (shouldOnside && Math.random() < 0.10) {
        // Onside kick recovered!
        addEvent('kickoff', 'ONSIDE KICK — RECOVERED by the kicking team!', 0, false);
        state.fieldPos = 45 + Math.floor(Math.random() * 10);
        state.down = 1;
        state.yardsToGo = 10;
        advanceClock(10);
        return;
      } else if (shouldOnside) {
        addEvent('kickoff', 'Onside kick attempt — receiving team recovers.', 0, false);
        switchPossession(45);
        advanceClock(10);
        return;
      }

      // Normal kickoff with return
      const baseReturn = 20 + Math.floor(Math.random() * 10);
      const returnYards = Math.min(99, baseReturn + Math.floor(Math.random() * 8));

      // 1% kick return TD chance
      if (Math.random() < 0.01) {
        applyReturn(addEvent('kickoff', 'Kick return TOUCHDOWN! Taken all the way back!', 100, true), resolveReturn({ spot: 100, returnYards: 100 }));
        return;
      }

      // Fielded at the goal line and run out to the spot.
      applyReturn(addEvent('kickoff', `Kicking team lines up — kickoff. Returned to the ${returnYards}.`, 0, false), resolveReturn({ spot: 100, returnYards }));
      advanceClock(10);
      return;
    }

    // Standard-mode kick return (ported from mcafeeMode): receiving team gets
    // a variable return scaled by its best returner instead of a flat own-25.
    const receivingRoster = state.possession === 'home' ? awayPlayers : homePlayers;
    const returner = getBestReturner(receivingRoster);
    const returnerRating = returner
      ? (returner.ratings.speed * 2 + returner.ratings.agility) / 3
      : 50;
    // Base 18-28, plus up to ~7 yards scaled by how far the returner is above
    // a 50-OVR baseline. Clamped so standard field position stays ~18-35.
    const baseReturn = 18 + Math.floor(Math.random() * 11); // 18-28
    const ratingBonus = Math.round(Math.max(0, (returnerRating - 50) / 50) * 7 * Math.random());
    const returnYards = Math.min(35, baseReturn + ratingBonus);

    // Rare kick return TD (~0.5%).
    if (Math.random() < 0.005) {
      applyReturn(addEvent('kickoff', 'Kick return TOUCHDOWN! Taken all the way back!', 100, true), resolveReturn({ spot: 100, returnYards: 100 }));
      return;
    }

    // Fielded at the goal line and run out to the spot.
    applyReturn(addEvent('kickoff', `${descKickoff()} Kick returned to the ${returnYards}.`, 0, false, returnYards), resolveReturn({ spot: 100, returnYards }));
  }

  function shiftMomentum(amount: number) {
    // Positive = toward home, negative = toward away
    const dir = state.possession === 'home' ? 1 : -1;
    state.momentum = Math.max(-100, Math.min(100, state.momentum + amount * dir));
  }

  function decayMomentum() {
    state.momentum *= 0.95; // regress 5% toward zero each play
  }

  function doTouchdown(isRush: boolean, scorer: Player | null, yards: number) {
    const ok = offKey();
    const desc = descTouchdown(isRush, scorer, ok.qb, yards);
    const tdEvent = addEvent('touchdown', desc, yards, true);
    shiftMomentum(25); // big momentum swing
    const scoringBucket = state.possession === 'home' ? homeBucket : awayBucket;
    if (state.possession === 'home') state.homeScore += 6;
    else state.awayScore += 6;
    // Rush TD credit split by position: QB scrambles/designed runs live in
    // qbRushTDs (already bumped by the caller), RBs land on rushTDs +
    // perRusher. Without this split the same TD would count in both
    // qbRushTDs and rushTDs, tripping the Σ-per-rusher invariant.
    scoringBucket.passTDs += isRush ? 0 : 1;
    if (isRush && scorer?.position !== 'QB') {
      scoringBucket.rushTDs += 1;
    }
    if (scorer && !isRush) {
      scoringBucket.receivingTDs += 1;
      creditReceiver(scoringBucket, scorer.id, { tds: 1 });
    }
    if (scorer && isRush && scorer.position === 'RB') {
      creditRusher(scoringBucket, scorer.id, { tds: 1 });
    }

    // Overtime in this engine is sudden death (first score wins), so an overtime touchdown ends the game as it crosses
    // the goal line: no try and no kickoff (Tyler 12/2: the winner kicked the extra point, then lined up to kick off
    // a game that was already over). The winning play's line shows the final score; the main loop ends the game.
    if (state.overtime && !collegeOT) {
      tdEvent.homeScore = state.homeScore;
      tdEvent.awayScore = state.awayScore;
      return;
    }

    // Extra point or 2-point conversion decision
    const k = ok.k;
    const scoreDiffAfterTD = state.possession === 'home'
      ? state.homeScore - state.awayScore
      : state.awayScore - state.homeScore;

    // College overtime: there is a try, but never a kickoff, and the period sets the rules for the try.
    if (state.overtime) {
      tdEvent.homeScore = state.homeScore;
      tdEvent.awayScore = state.awayScore;
      // The team with the ball second is now ahead: the game is over and no try is run.
      if (state.possession !== state.otFirst && scoreDiffAfterTD > 0) return;
      const abbr = state.possession === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation;
      // From the second period a touchdown must be followed by a two-point try. In the first, go for two only when the
      // kick cannot tie it (down two after the touchdown).
      if ((state.otPeriod ?? 1) >= 2 || scoreDiffAfterTD === -2) {
        const good = Math.random() < 0.48;
        if (good) { if (state.possession === 'home') state.homeScore += 2; else state.awayScore += 2; }
        addEvent('extra_point', good ? `Two-point conversion is GOOD! ${abbr} goes for two and gets it!` : `Two-point conversion FAILS. ${abbr} comes up short.`, 0, false);
      } else {
        const epGood = Math.random() < 0.95;
        offBucket().extraPointAttempts += 1;
        if (epGood) {
          offBucket().extraPointsMade += 1;
          if (state.possession === 'home') state.homeScore += 1; else state.awayScore += 1;
        }
        addEvent('extra_point', descExtraPoint(epGood, k), 0, false);
      }
      return;
    }

    // Go for 2 when: down by 2 (ties it), down by 5 (makes it 3), down by 8+ late, or up by 1 late (go up 3)
    const goFor2 = scoreDiffAfterTD === -2 || scoreDiffAfterTD === -5 ||
      (scoreDiffAfterTD <= -8 && state.quarter >= 4) ||
      (scoreDiffAfterTD === 1 && state.quarter >= 4 && state.timeSecs <= 300);

    if (goFor2) {
      const twoPointSuccess = Math.random() < 0.48; // NFL average ~48%
      if (twoPointSuccess) {
        if (state.possession === 'home') state.homeScore += 2;
        else state.awayScore += 2;
        addEvent('extra_point', `Two-point conversion is GOOD! ${state.possession === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation} goes for two and gets it!`, 0, false);
      } else {
        addEvent('extra_point', `Two-point conversion FAILS. ${state.possession === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation} comes up short.`, 0, false);
      }
    } else {
      const epGood = Math.random() < 0.95;
      offBucket().extraPointAttempts += 1;
      if (epGood) {
        offBucket().extraPointsMade += 1;
        if (state.possession === 'home') state.homeScore += 1;
        else state.awayScore += 1;
      }
      addEvent('extra_point', descExtraPoint(epGood, k), 0, false);
    }

    // Kick off
    doKickoff();
  }

  function doFieldGoal(distanceYards: number) {
    const ok = offKey();
    const kickerRating = rating(ok.k, 'kicking', 70);
    const good = Math.random() < fieldGoalMakeProbability(distanceYards, kickerRating);
    offBucket().fieldGoalAttempts += 1;
    if (good) {
      offBucket().fieldGoalsMade += 1;
      addEvent('field_goal_good', descFieldGoalGood(distanceYards, ok.k), 0, true);
      if (state.possession === 'home') state.homeScore += 3;
      else state.awayScore += 3;
      if (state.overtime) return;   // sudden death: the kick won it — no kickoff (the main loop ends the game)
      doKickoff();
    } else {
      addEvent('field_goal_miss', descFieldGoalMiss(distanceYards, ok.k), 0, false);
      // Missed FG: opposing team gets the ball at the line of scrimmage (or their 20)
      const returnPos = Math.max(20, state.fieldPos);
      switchPossession(100 - returnPos);
    }
  }

  function doPunt() {
    let puntYards = clamp(Math.round(gaussian(43, 7)), 25, 65);
    const toGoal = 100 - state.fieldPos;
    // A punt that would reach the end zone: half are touchbacks, the rest are dropped inside the 10.
    const touchback = puntYards >= toGoal && Math.random() < 0.5;
    if (puntYards >= toGoal) puntYards = touchback ? toGoal : Math.max(1, toGoal - (3 + Math.floor(Math.random() * 7)));
    const landing = state.fieldPos + puntYards;   // the punting team's yard line where the ball comes down

    if (mcafeeMode && !touchback && Math.random() < 0.015) {
      // 1.5% muffed punt — the punting team keeps the ball where it was dropped
      addEvent('punt', descPunt(puntYards), puntYards, false);
      addEvent('punt', 'Muffed punt! The kicking team recovers!', 0, false);
      state.fieldPos = clamp(landing, 1, 99);
      state.down = 1;
      state.yardsToGo = 10;
      return;
    }

    // Fair catch, a short return, or (rarely) all the way back: one event tells the kick and the return together.
    const out = rollReturn('punt', landing);
    const at = returnSpotLabel(out.from).replace('his own', 'their own');
    const tail = out.result === 'touchback' ? ' Into the end zone — touchback.'
      : out.result === 'touchdown' ? ` Fielded at ${at} — punt return TOUCHDOWN! He takes it all the way!`
      : out.returnYards > 0 ? ` Fielded at ${at}, returned ${out.returnYards} yard${out.returnYards === 1 ? '' : 's'} to ${returnSpotLabel(out.fieldPos).replace('his own', 'their own')}.`
      : ` Fair catch at ${at}.`;
    applyReturn(addEvent('punt', descPunt(puntYards) + tail, puntYards, false), out);
  }

  function applyPenalty(): boolean {
    // Returns true if the snap is over (the down replays, or the ball changed hands); updates state
    const penaltyRoll = Math.random();
    interface PenaltyDef {
      name: string;
      yards: number;
      autoFirstDown: boolean;
      replay: boolean;
      side: string;
    }
    const penaltyTypes: PenaltyDef[] = [
      { name: 'Holding', yards: -10, autoFirstDown: false, replay: true, side: 'offense' },
      { name: 'False Start', yards: -5, autoFirstDown: false, replay: true, side: 'offense' },
      { name: 'Offsides', yards: 5, autoFirstDown: false, replay: true, side: 'defense' },
      { name: 'Pass Interference', yards: 15, autoFirstDown: true, replay: false, side: 'defense' },
    ];
    const pen = penaltyTypes[Math.floor(penaltyRoll * penaltyTypes.length)];
    const displayYards = pen.yards;
    addEvent('penalty', descPenalty(pen.name, displayYards, pen.side), displayYards, false);

    if (pen.yards < 0) {
      // Offense penalty: push back
      state.fieldPos = clamp(state.fieldPos + pen.yards, 1, 99);
      state.yardsToGo = Math.min(state.yardsToGo - pen.yards, 10 + state.fieldPos - 1);
    } else {
      // Defense penalty: advance ball
      state.fieldPos = clamp(state.fieldPos + pen.yards, 1, 99);
      state.yardsToGo = Math.max(1, state.yardsToGo - pen.yards);
      if (pen.autoFirstDown || state.yardsToGo <= 0) {
        state.down = 1;
        state.yardsToGo = 10;
      }
    }

    // 4th-down loop guard: an offensive penalty on 4th down used to replay
    // the down (pen.replay=true) — letting the offense keep snapping until
    // they got a first down. NFL: defense almost always declines and takes
    // the turnover. Force a turnover on downs in that case.
    if (state.down === 4 && pen.side === 'offense' && pen.replay) {
      const newPos = clamp(100 - state.fieldPos, 1, 99);
      switchPossession(newPos);
      // The snap is over: the other team has the ball. Returning false here let the play go on with the old offense's
      // players under the new team's possession (a run by one team's back, stamped and spotted as the other's).
      return true;
    }

    return pen.replay;
  }

  function advanceClock(baseSecs: number) {
    // Pace (RuleSet): 1 in the NFL set, which leaves baseSecs as it is.
    if (rule.clockRunoffScale !== 1) baseSecs = Math.round(baseSecs * rule.clockRunoffScale);
    let secs = baseSecs;

    // ── Hurry-up / clock-killing adjustments in Q4 ──
    if (state.quarter === 4 && state.timeSecs <= 300) {
      const diff = state.possession === 'home'
        ? state.homeScore - state.awayScore
        : state.awayScore - state.homeScore;

      if (diff <= -1 && state.timeSecs <= 120) {
        // Behind in Q4 < 2 min: hurry-up — reduce clock drain
        secs = Math.round(baseSecs * 0.5); // ~15-20s instead of 30-38s
      } else if (diff >= 1) {
        // Ahead in Q4 < 5 min: burn clock — increase drain
        secs = Math.round(baseSecs * 1.2); // ~38-43s instead of 30-38s
      }
    }

    // ── Auto defensive timeouts ──
    // If the defensive team is trailing at end of half or end of game and the
    // offense is burning the clock, the defense burns a timeout to stop the
    // clock. Mirrors real NFL coaching decisions automatically.
    const defSide: 'home' | 'away' = state.possession === 'home' ? 'away' : 'home';
    const defTimeouts = defSide === 'home' ? state.homeTimeouts : state.awayTimeouts;
    const defScore = defSide === 'home' ? state.homeScore : state.awayScore;
    const offScore = state.possession === 'home' ? state.homeScore : state.awayScore;
    const defTrailing = defScore < offScore;
    const defTiedLate = defScore === offScore && state.quarter === 4 && state.timeSecs <= 60;
    const inQ2Minute = state.quarter === 2 && state.timeSecs <= 120 && state.timeSecs > 10;
    const inQ4Minute = state.quarter === 4 && state.timeSecs <= 150 && state.timeSecs > 10;
    // Overtime is sudden death here: once somebody has scored the game is over, and nobody stops a clock that no longer matters
    const otDecided = state.overtime && state.homeScore !== state.awayScore;
    const shouldCallTimeout =
      !otDecided &&
      defTimeouts > 0 &&
      secs > 10 && // only meaningful if clock was actually going to drain
      (defTrailing || defTiedLate) &&
      (inQ2Minute || inQ4Minute);

    if (shouldCallTimeout) {
      if (defSide === 'home') state.homeTimeouts -= 1;
      else state.awayTimeouts -= 1;
      const defAbbr = defSide === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation;
      const remaining = defSide === 'home' ? state.homeTimeouts : state.awayTimeouts;
      addEvent(
        'timeout',
        `${defAbbr} calls timeout. ${remaining} timeout${remaining === 1 ? '' : 's'} remaining.`,
        0,
        false,
      );
      // Clock gets 2-3 seconds of admin time but doesn't drain the full play clock
      secs = 3;
    }

    state.timeSecs = Math.max(0, state.timeSecs - secs);
  }

  /** The situation an out-of-bounds roll reads (outOfBounds.ts): the clock as the play ends, and the offense's margin. */
  function oobSituation(): OobSituation {
    const diff = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
    return { quarter: state.quarter, timeSecs: Math.max(0, state.timeSecs - OOB_PLAY_SECS), overtime: state.overtime, scoreDiff: diff };
  }
  function oobStopsClock(): boolean {
    return oobStopsClockUntilSnap(state.quarter, Math.max(0, state.timeSecs - OOB_PLAY_SECS), state.overtime);
  }

  /** The clock after a run or a catch that didn't score. In bounds, `baseSecs` runs off (the play and the time to the
   *  next snap). Out of bounds the clock stops: in the last 2:00 of the half and the last 5:00 of the game it stays
   *  stopped until the snap, otherwise it starts again once the ball is spotted (outOfBounds.ts). */
  function advanceClockAfterCarry(baseSecs: number, oob: boolean) {
    if (!oob) { advanceClock(baseSecs); return; }
    const stopped = oobStopsClock();
    state.timeSecs = Math.max(0, state.timeSecs - OOB_PLAY_SECS);
    if (!stopped) advanceClock(Math.max(0, baseSecs - OOB_PLAY_SECS - OOB_SPOT_SECS));
  }

  function checkTwoMinWarning(): boolean {
    if (state.quarter === 2 && !state.twoMinWarningQ2Fired && state.timeSecs <= 120) {
      state.twoMinWarningQ2Fired = true;
      addEvent('two_minute_warning', 'Two-minute warning — offense must hurry.', 0, false);
      return true;
    }
    if (state.quarter === 4 && !state.twoMinWarningQ4Fired && state.timeSecs <= 120) {
      state.twoMinWarningQ4Fired = true;
      addEvent('two_minute_warning', 'Two-minute warning in the fourth quarter!', 0, false);
      return true;
    }
    return false;
  }

  function runPlay(): boolean {
    // Returns false if game is over
    if (events.length >= 400) return false;

    decayMomentum();

    // Two-minute warning check
    checkTwoMinWarning();

    if (state.timeSecs <= 0) return false;

    // Momentum effects on gameplay
    const possessionMomentum = state.possession === 'home' ? state.momentum : -state.momentum;
    const momentumCompBonus = possessionMomentum > 50 ? 0.02 : possessionMomentum > 75 ? 0.04 : 0;
    const momentumRushBonus = possessionMomentum > 50 ? 0.5 : possessionMomentum > 75 ? 1.0 : 0;

    const ok = offKey();
    const dk = defKey();
    const ob = offBucket();
    const db = defBucket();

    // Penalty check (9% of plays)
    if (Math.random() < 0.09) {
      const replayed = applyPenalty();
      advanceClock(5);
      if (replayed) return true;
    }

    // Victory formation: kneel the ball when winning late
    const kneelScoreDiff = state.possession === 'home'
      ? state.homeScore - state.awayScore
      : state.awayScore - state.homeScore;
    if (kneelScoreDiff > 0 && state.quarter >= 4 && state.timeSecs <= 120 && state.down <= 3) {
      const offQb = ok.qb;
      const desc = offQb
        ? `${offQb.firstName[0]}. ${offQb.lastName} takes a knee. Victory formation.`
        : 'Quarterback kneels. Victory formation.';
      events.push({
        id: playId++,
        type: 'run',
        description: desc,
        quarter: state.quarter,
        timeStr: formatTime(state.timeSecs),
        possession: state.possession,
        fieldPos: state.fieldPos,
        down: state.down,
        yardsToGo: state.yardsToGo,
        yardsGained: -1,
        homeScore: state.homeScore,
        awayScore: state.awayScore,
        isScoring: false,
      });
      state.fieldPos = Math.max(1, state.fieldPos - 1);
      state.down++;
      state.yardsToGo++;
      advanceClock(40);
      return state.timeSecs > 0;
    }

    // ── End-of-half / end-of-game field goal logic ──
    // If time is critically low and we're in FG range, kick it regardless of down
    {
      const distToGoal = 100 - state.fieldPos;
      const fgDist = distToGoal + 17;
      const inFGRange = fgDist <= 58; // reasonable FG range
      const offScoreDiff = state.possession === 'home'
        ? state.homeScore - state.awayScore
        : state.awayScore - state.homeScore;
      const isEndOfHalf = state.quarter === 2 && state.timeSecs <= 10;
      const isEndOfGame = state.quarter >= 4 && state.timeSecs <= 10;
      const isLateAndClose = state.quarter >= 4 && state.timeSecs <= 30 && state.down >= 2;
      // At the end of the game a field goal only helps if it ties or wins: down 4+ the kick can't change the result,
      // so the offense has to throw for the end zone (Tyler 11/9: SF kicked a 53-yarder down 6 with 0:02 left).
      const fgTiesOrWins = offScoreDiff >= -3 && offScoreDiff <= 0;

      // Kick FG if: in range AND (half expiring, tied/trailing) OR (game on the line and the kick ties or wins it)
      const shouldKickNow = inFGRange && (
        (isEndOfHalf && offScoreDiff <= 0) || // end of half, tied or trailing → kick
        ((isEndOfGame || isLateAndClose) && fgTiesOrWins)
      );

      if (shouldKickNow) {
        // Spike the ball first if clock is running and we have time
        if (state.timeSecs > 5 && state.timeSecs <= 15) {
          const offQb = ok.qb;
          addEvent('run', offQb ? `${offQb.firstName[0]}. ${offQb.lastName} spikes the ball to stop the clock!` : 'Quarterback spikes the ball!', 0, false);
          advanceClock(2);
        }
        doFieldGoal(fgDist);
        advanceClock(5);
        return true;
      }
    }

    // ── Hail Mary: the last play of a half, too far out for anything else (lateGame.ts) ──
    // After the field-goal check above, so a team in range that needs three still kicks.
    {
      const hmDiff = state.possession === 'home' ? state.homeScore - state.awayScore : state.awayScore - state.homeScore;
      if (isHailMarySituation({ quarter: state.quarter, timeSecs: state.timeSecs, overtime: state.overtime, scoreDiff: hmDiff, fieldPos: state.fieldPos })) {
        const toGoal = 100 - state.fieldPos;
        const odds = hailMaryOdds(rating(ok.qb, 'throwing', 70), toGoal);
        const qbName = playerTag(ok.qb, 'the quarterback');
        const receiver = pickReceiver(ok.wrs, ok.tes, []);
        const hmRoll = Math.random();
        ob.passAttempts += 1;
        if (hmRoll < odds.touchdown) {
          ob.passCompletions += 1;
          ob.passYards += toGoal;
          ob.receivingTargets += 1;
          ob.receptions += 1;
          ob.receivingYards += toGoal;
          if (receiver) creditReceiver(ob, receiver.id, { targets: 1, receptions: 1, yards: toGoal });
          const tdAt = events.length;
          doTouchdown(false, receiver, toGoal);
          // doTouchdown writes the scoring line; say what kind of throw it was.
          events[tdAt].description = `🙏 HAIL MARY! ${events[tdAt].description.replace(/^🏈 /, '')}`;
        } else if (hmRoll < odds.touchdown + odds.interception) {
          const interceptor = pickInterceptor(dk.cbs, dk.safeties, []) ?? dk.cb1;
          ob.interceptions += 1;
          db.defensiveINTs += 1;
          if (interceptor) db.perInterceptor[interceptor.id] = (db.perInterceptor[interceptor.id] ?? 0) + 1;
          const pickEv = addEvent('interception', `🙏 Hail Mary! ${qbName} heaves it deep for the end zone — 🚨 intercepted by ${playerTag(interceptor, 'the defender')}!`, 0, false);
          shiftMomentum(-20);
          // Caught in the end zone, a few yards deep.
          turnoverReturn('interception', pickEv, 100 + 1 + Math.floor(Math.random() * 6));
        } else {
          ob.receivingTargets += 1;
          if (receiver) creditReceiver(ob, receiver.id, { targets: 1 });
          const recName = playerTag(receiver, 'the receiver');
          const cover = Math.random() < 0.7 ? pickPassDefender(dk) : null;
          if (cover) creditDefender(db, cover.id, { pds: 1 });
          const base = `🙏 Hail Mary! ${qbName} heaves it deep for ${recName} in the end zone`;
          const note = cover ? ` — ${playerTag(cover, 'the defender')} knocks it away. Incomplete.` : '';
          addEvent('pass_incomplete', cover ? base + note : `${base} — it falls incomplete in a crowd.`, 0, false).defNote = note || undefined;
        }
        // The clock runs out while the ball is in the air: this was the last play of the half.
        state.timeSecs = 0;
        return true;
      }
    }

    // 4th down decision
    if (state.down === 4) {
      const distanceToGoal = 100 - state.fieldPos;
      const fgDistance = distanceToGoal + 17; // snap + post spacing

      // Score differential & time check for "go for it" override
      const scoreDiff = state.possession === 'home'
        ? state.homeScore - state.awayScore
        : state.awayScore - state.homeScore;
      // Go for it when trailing late: any deficit with < 3 min, or big deficit with < 5 min
      const desperationGo = state.quarter >= 4 && scoreDiff < 0 && (
        state.timeSecs <= 180 ||                           // any deficit, < 3 min
        (scoreDiff <= -8 && state.timeSecs <= 300) ||      // down 8+, < 5 min
        (scoreDiff <= -16 && state.timeSecs <= 600)        // down 16+, < 10 min
      );

      // BUT: if a FG would tie or win and we're in range, kick it instead of going for it
      const fgWouldTieOrWin = scoreDiff >= -3 && scoreDiff <= 0 && fgDistance <= 55;
      const smartFG = fgWouldTieOrWin && state.quarter >= 4;
      // College overtime: nobody punts, and a team behind by more than a field goal has to go for it.
      // (A kick that ties or wins is smartFG above: in overtime that is every kick worth taking.)
      const otGo = collegeOT && state.overtime && !smartFG;

      if (otGo) {
        // Go for it: this possession is all the team gets this period.
      } else if (smartFG) {
        // Kick the FG — it ties or wins the game
        doFieldGoal(fgDistance);
        advanceClock(30);
        return true;
      } else if (state.yardsToGo <= 2 || desperationGo || (state.yardsToGo <= 4 && state.fieldPos >= 60)) {
        // Go for it — short yardage, desperation, or in opponent territory with manageable distance
      } else if (state.fieldPos >= 55) {
        // Attempt field goal (up to ~62-yard attempts)
        doFieldGoal(fgDistance);
        advanceClock(30);
        return true;
      } else {
        // McAfee Mode: 3% fake punt chance
        if (mcafeeMode && Math.random() < 0.03) {
          const isRun = Math.random() < 0.60;
          if (isRun) {
            const fakeYards = 2 + Math.floor(Math.random() * 5); // 2-6 yards
            const success = fakeYards >= state.yardsToGo;
            addEvent('run', `FAKE PUNT! The punter takes off and gains ${fakeYards} yard${fakeYards !== 1 ? 's' : ''}!${success ? ' First down!' : ' Comes up short!'}`, fakeYards, false);
            state.fieldPos = clamp(state.fieldPos + fakeYards, 1, 99);
            state.yardsToGo -= fakeYards;
            advanceClock(30);
            if (success) {
              state.down = 1;
              state.yardsToGo = 10;
            } else {
              // Turnover on downs — mirror the field like the other turnover
              // path (clamp 1..99); the old 10/90 clamp wrongly backed the
              // defense off its own goal line / out of true opponent-territory.
              switchPossession(clamp(100 - state.fieldPos, 1, 99));
            }
            return true;
          } else {
            // Fake punt pass
            const complete = Math.random() < 0.45;
            if (complete) {
              const passYards = 10 + Math.floor(Math.random() * 16); // 10-25 yards
              addEvent('pass_complete', `FAKE PUNT PASS! Completed for ${passYards} yards! First down!`, passYards, false);
              state.fieldPos = clamp(state.fieldPos + passYards, 1, 99);
              state.down = 1;
              state.yardsToGo = 10;
              advanceClock(30);
            } else {
              addEvent('pass_incomplete', `FAKE PUNT PASS! Incomplete — turnover on downs!`, 0, false);
              switchPossession(clamp(100 - state.fieldPos, 1, 99));
              advanceClock(30);
            }
            return true;
          }
        }

        // Punt
        doPunt();
        advanceClock(35);
        return true;
      }
    }

    // Decide run vs pass — base on down & distance
    const isThirdLong = state.down === 3 && state.yardsToGo >= 7;
    const isFirstOrSecondShort = (state.down <= 2 && state.yardsToGo <= 4);
    let runChance = isThirdLong ? 0.22 : isFirstOrSecondShort ? 0.50 : 0.40;

    // ── User Game Plan: apply baseline pass rate when user team is on offense ──
    const isUserOffense = userGamePlan && state.possession === userGamePlan.userTeamSide;
    if (isUserOffense && userGamePlan) {
      const userRunChance = 1 - (userGamePlan.passRate / 100);
      // Blend user baseline with situational adjustments (down/distance still matter)
      runChance = isThirdLong ? Math.max(0.1, userRunChance - 0.18) :
                  isFirstOrSecondShort ? Math.min(0.85, userRunChance + 0.10) :
                  userRunChance;
      // Red zone override
      if (state.fieldPos >= 80) {
        if (userGamePlan.redZoneStrategy === 'run') runChance = Math.min(0.9, runChance + 0.20);
        else if (userGamePlan.redZoneStrategy === 'pass') runChance = Math.max(0.05, runChance - 0.20);
      }
    }

    // ── Clock-aware modifier (Q4 < 5 min) ──
    const scoreDiffForClock = state.possession === 'home'
      ? state.homeScore - state.awayScore
      : state.awayScore - state.homeScore;
    if (state.quarter === 4 && state.timeSecs <= 300) {
      if (scoreDiffForClock >= 7) {
        runChance = Math.max(runChance, 0.70);        // milk the clock
      } else if (scoreDiffForClock >= 1) {
        runChance = Math.max(runChance, 0.55);        // protect the lead
      }
    }
    // Trailing late: pass-heavy comeback, and a two-minute drill in the last 2:00 (lateGame.ts, shared with the
    // Live Coach engine).
    const lateGame = { quarter: state.quarter, timeSecs: state.timeSecs, overtime: state.overtime, scoreDiff: scoreDiffForClock, fieldPos: state.fieldPos };
    const lateMaxRun = lateGameMaxRunChance(lateGame);
    if (lateMaxRun !== null) runChance = Math.min(runChance, lateMaxRun);

    // ── QB designed run check ──
    const qbSpeed = rating(ok.qb, 'speed', 50);
    const qbDesignedRunChance = qbSpeed >= 80 ? 0.20 :
                                qbSpeed >= 70 ? 0.15 :
                                0;
    if (ok.qb && qbDesignedRunChance > 0 && !inTwoMinuteDrill(lateGame) && Math.random() < qbDesignedRunChance) {
      const qbAgility = rating(ok.qb, 'agility', 60);
      const qbCarrying = rating(ok.qb, 'carrying', 55);
      const lbTackling = rating(dk.lb1, 'tackling', 70);
      const rushSkill = qbSpeed * 0.5 + qbAgility * 0.3 + qbCarrying * 0.2;
      let yardsGained = Math.round(gaussian(3.5, 3.0) + (rushSkill - lbTackling) / 60 * 2);
      yardsGained = clamp(yardsGained, -4, 25);

      if (state.fieldPos >= 95 && Math.random() < 0.35) {
        yardsGained = 100 - state.fieldPos;
      } else if (state.fieldPos >= 90) {
        yardsGained = Math.max(yardsGained, Math.round(1 + Math.random() * 3));
      }

      ob.qbRushAttempts += 1;
      ob.qbRushYards += yardsGained;

      const isTD = state.fieldPos + yardsGained >= 100;
      if (isTD) {
        const tdYards = 100 - state.fieldPos;
        ob.qbRushTDs += 1;
        doTouchdown(true, ok.qb, tdYards);
        advanceClock(Math.floor(Math.random() * 8) + 30);
        return true;
      }
      // Lost fumble, or one the offense falls on (about as common in the NFL) — decided before the line is written.
      const fumbleChance = clamp(0.018 - (qbCarrying / 100) * 0.006, 0.005, 0.025);
      const lostFumble = Math.random() < fumbleChance;
      const keptFumble = !lostFumble && Math.random() < fumbleChance;
      // Out of bounds (outOfBounds.ts): he gets to the sideline, nobody makes the tackle and the clock stops.
      const oob = !lostFumble && !keptFumble && rollRunOutOfBounds(yardsGained, true, oobSituation());
      const tackle = oob ? { tackler: null, note: '' } : creditTackle('run', yardsGained);
      const desc = descRun(ok.qb, yardsGained, fieldPosLabel(state.fieldPos, state.possession)) + tackle.note
        + (oob ? runOutOfBoundsNote(oobStopsClock()) : '')
        + (keptFumble ? keptFumbleTail(ok.qb, keptRecoverer(ok.qb, ok.ols)) : '');
      const runEv = addEvent('run', desc, yardsGained, false);
      runEv.defNote = tackle.note || undefined;
      if (oob) runEv.outOfBounds = true;
      if (keptFumble && ok.qb) creditRusher(ob, ok.qb.id, { fumbles: 1 });

      state.fieldPos = clamp(state.fieldPos + yardsGained, 1, 99);
      state.yardsToGo -= yardsGained;
      advanceClockAfterCarry(Math.floor(Math.random() * 8) + 30, oob);

      if (lostFumble) {
        if (tackle.tackler) creditDefender(db, tackle.tackler.id, { ffs: 1 });
        const desc2 = descFumble(ok.qb, tackle.tackler ?? dk.lb1);
        const fumbleEv = addEvent('fumble', desc2, 0, false);
        shiftMomentum(-20);
        turnoverReturn('fumble', fumbleEv, state.fieldPos);
        return true;
      }
    } else {

    const isRun = Math.random() < runChance;

    if (isRun) {
      // RUN play — rotate the rusher from the RB pool so RB2/RB3 see touches.
      const rusher = pickRusher(ok.rbs) ?? ok.rb;
      const rbCarrying = rating(rusher, 'carrying', 70);
      const rbSpeed = rating(rusher, 'speed', 70);
      const lbTackling = rating(dk.lb1, 'tackling', 70);
      let yardsGained = Math.round(gaussian(4.0, 3.0) + (rbCarrying - lbTackling) / 60 * 2 + (rbSpeed - 70) / 100);
      yardsGained = clamp(yardsGained, -5, 25);

      // Red zone / goal-line rush boost
      if (state.fieldPos >= 95 && Math.random() < 0.35) {
        yardsGained = 100 - state.fieldPos; // score!
      } else if (state.fieldPos >= 90) {
        yardsGained = Math.max(yardsGained, Math.round(1 + Math.random() * 3));
      }

      ob.rushAttempts += 1;
      ob.rushYards += yardsGained;
      if (rusher) creditRusher(ob, rusher.id, { attempts: 1, yards: yardsGained });

      const isTD = state.fieldPos + yardsGained >= 100;
      if (isTD) {
        const tdYards = 100 - state.fieldPos;
        doTouchdown(true, rusher, tdYards);
        advanceClock(Math.floor(Math.random() * 8) + 30);
        return true;
      }
      // Skill-based fumble rate (Bug 3 fix). About half of NFL fumbles are recovered by the offense: same odds again for one
      // it keeps (the play stands, the drive goes on).
      const fumbleChance = clamp(0.015 - (rbCarrying / 100) * 0.008, 0.003, 0.02);
      const lostFumble = Math.random() < fumbleChance;
      const keptFumble = !lostFumble && Math.random() < fumbleChance;
      // Out of bounds (outOfBounds.ts): he gets to the sideline, nobody makes the tackle and the clock stops.
      const oob = !lostFumble && !keptFumble && rollRunOutOfBounds(yardsGained, rusher?.position === 'QB', oobSituation());
      const tackle = oob ? { tackler: null, note: '' } : creditTackle('run', yardsGained);
      const desc = descRun(rusher, yardsGained, fieldPosLabel(state.fieldPos, state.possession)) + tackle.note
        + (oob ? runOutOfBoundsNote(oobStopsClock()) : '')
        + (keptFumble ? keptFumbleTail(rusher, keptRecoverer(rusher, ok.ols)) : '');
      const runEv = addEvent('run', desc, yardsGained, false);
      runEv.defNote = tackle.note || undefined;
      if (oob) runEv.outOfBounds = true;
      if (keptFumble && rusher) creditRusher(ob, rusher.id, { fumbles: 1 });

      state.fieldPos = clamp(state.fieldPos + yardsGained, 1, 99);
      state.yardsToGo -= yardsGained;
      advanceClockAfterCarry(Math.floor(Math.random() * 8) + 30, oob);

      if (lostFumble) {
        if (tackle.tackler) creditDefender(db, tackle.tackler.id, { ffs: 1 });
        const desc2 = descFumble(rusher, tackle.tackler ?? dk.lb1);
        const fumbleEv = addEvent('fumble', desc2, 0, false);
        if (rusher) creditRusher(ob, rusher.id, { fumbles: 1 });
        shiftMomentum(-20); // turnover momentum
        turnoverReturn('fumble', fumbleEv, state.fieldPos);
        return true;
      }

    } else {
      // PASS play

      // ── QB scramble on pass plays ──
      const scrambleChance = qbSpeed >= 80 ? 0.12 :
                             qbSpeed >= 70 ? 0.10 :
                             qbSpeed >= 60 ? 0.08 :
                             0.02;
      if (ok.qb && Math.random() < scrambleChance) {
        const qbAgility = rating(ok.qb, 'agility', 60);
        const qbCarrying = rating(ok.qb, 'carrying', 55);
        const lbTackling = rating(dk.lb1, 'tackling', 70);
        const rushSkill = qbSpeed * 0.5 + qbAgility * 0.3 + qbCarrying * 0.2;
        let yardsGained = Math.round(gaussian(3.5, 2.5) + (rushSkill - lbTackling) / 60 * 2);
        yardsGained = clamp(yardsGained, -4, 20);

        if (state.fieldPos >= 95 && Math.random() < 0.35) {
          yardsGained = 100 - state.fieldPos;
        }

        ob.qbRushAttempts += 1;
        ob.qbRushYards += yardsGained;

        const isTD = state.fieldPos + yardsGained >= 100;
        if (isTD) {
          const tdYards = 100 - state.fieldPos;
          ob.qbRushTDs += 1;
          doTouchdown(true, ok.qb, tdYards);
          advanceClock(Math.floor(Math.random() * 8) + 25);
          return true;
        }

        // Out of bounds (outOfBounds.ts): he gets to the sideline, nobody makes the tackle and the clock stops.
        const oob = rollRunOutOfBounds(yardsGained, true, oobSituation());
        const tackle = oob ? { tackler: null, note: '' } : creditTackle('run', yardsGained);
        const desc = descRun(ok.qb, yardsGained, fieldPosLabel(state.fieldPos, state.possession)) + tackle.note
          + (oob ? runOutOfBoundsNote(oobStopsClock()) : '');
        const runEv = addEvent('run', desc, yardsGained, false);
        runEv.defNote = tackle.note || undefined;
        if (oob) runEv.outOfBounds = true;

        state.fieldPos = clamp(state.fieldPos + yardsGained, 1, 99);
        state.yardsToGo -= yardsGained;
        advanceClockAfterCarry(Math.floor(Math.random() * 8) + 25, oob);

      } else {

      const qbThrowing = rating(ok.qb, 'throwing', 70);
      const dlPassRush = rating(dk.dl1, 'passRush', 70);
      // Bug 1 fix: use actual OL blocking ratings instead of WR1 proxy
      const olBlocking = ok.ols.length > 0
        ? ok.ols.reduce((s, p) => s + p.ratings.blocking * 1.2 + p.ratings.strength, 0) / ok.ols.length
        : 50;

      const cbCoverage = rating(dk.cb1, 'coverage', 70);
      const wr1Catching = rating(ok.wr1, 'catching', 70);
      const wr1Speed = rating(ok.wr1, 'speed', 70);

      const sackChance = clamp(0.07 + (dlPassRush - olBlocking) / 120 * 0.04, 0.03, 0.12);
      // Bug 2 fix: INT rate scales with QB vs coverage matchup
      const intChance = clamp((cbCoverage - qbThrowing) / 700 + 0.020, 0.010, 0.032);
      // Missing 5 fix: completion % uses QB, receiver catching, and CB coverage
      const tierMod = (state.possession === 'home' ? homeQBTierMod : awayQBTierMod) * 0.03;
      const compBase = clamp(
        0.54 + (qbThrowing / 100) * 0.20 + (wr1Catching / 100) * 0.10 - (cbCoverage / 100) * 0.10 + tierMod,
        0.45, 0.78,
      );

      const roll = Math.random();

      if (roll < sackChance) {
        // SACK — pick the sacker from the DL/LB pool so the same DL1 doesn't
        // rack up every sack in the game.
        const sacker = pickSacker(dk.dls, dk.lbs) ?? dk.dl1;
        const sackYards = clamp(Math.round(gaussian(-7, 2.5)), -15, -2);
        ob.passAttempts += 1;
        db.sacks += 1;
        if (sacker) db.perSacker[sacker.id] = (db.perSacker[sacker.id] ?? 0) + 1;

        // Strip-sack (~6% of sacks at NFL rates): the ball comes out and the defense recovers — logged as a follow-up
        // 'fumble' like a run fumble. As often again the offense falls on it: told in the sack line, the drive goes on.
        const stripLost = Math.random() < stripSackLossChance(ok.qb);
        const stripKept = !stripLost && Math.random() < stripSackLossChance(ok.qb);
        const desc = descSack(ok.qb, sacker, sackYards) + (stripKept ? keptFumbleTail(ok.qb, keptRecoverer(ok.qb, ok.ols)) : '');
        addEvent('sack', desc, sackYards, false);
        if (stripKept && ok.qb) creditRusher(ob, ok.qb.id, { fumbles: 1 });
        shiftMomentum(-8); // momentum shifts to defense

        state.fieldPos = clamp(state.fieldPos + sackYards, 1, 99);
        state.yardsToGo -= sackYards;
        advanceClock(8);

        if (stripLost) {
          const recoverer = pickSacker(dk.dls.filter(p => p !== sacker), dk.lbs.filter(p => p !== sacker)) ?? sacker;
          const fumbleEv = addEvent('fumble', descStripSack(ok.qb, sacker, recoverer), 0, false);
          if (ok.qb) creditRusher(ob, ok.qb.id, { fumbles: 1 });
          shiftMomentum(-20);
          turnoverReturn('fumble', fumbleEv, state.fieldPos);
          return true;
        }

      } else if (roll < sackChance + intChance) {
        // INTERCEPTION — pick interceptor from CB/S/LB pool; CBs still far
        // more likely but safeties and rare LB picks show up.
        const interceptor = pickInterceptor(dk.cbs, dk.safeties, dk.lbs) ?? dk.cb1;
        ob.passAttempts += 1;
        ob.interceptions += 1;
        db.defensiveINTs += 1;
        if (interceptor) db.perInterceptor[interceptor.id] = (db.perInterceptor[interceptor.id] ?? 0) + 1;

        const desc = descInterception(ok.qb, interceptor);
        // The pick is caught where the pass came down (line of scrimmage + air yards), and the defense's drive starts
        // where the return from THERE ended (returns.ts). It used to be one number rolled around the mirror of the line
        // of scrimmage, with no catch spot and no return, so the spot never matched the play that was shown.
        const pickDepth = /tipped at the line/i.test(desc) ? 'tipped' : Math.random() < DEEP_PICK_SHARE ? 'deep' : 'short';
        const pickSpot = state.fieldPos + rollPickAirYards(pickDepth, 100 - state.fieldPos);
        const pickEv = addEvent('interception', desc, 0, false);
        shiftMomentum(-20); // big momentum shift to defense
        advanceClock(5);
        turnoverReturn('interception', pickEv, pickSpot);
        return true;

      } else if (roll < sackChance + intChance + (1 - sackChance - intChance) * compBase) {
        // COMPLETION — yards per completion targeting NFL avg ~10.5
        const baseYards = 3 + Math.random() * 9; // 3-12 base (avg 7)
        const bonusYards = (qbThrowing / 100) * 1.8 + (wr1Speed / 100) * 1.3;
        let yardsGained = Math.round(baseYards + bonusYards * Math.random());

        // Big play chance — aggressive plan boosts, conservative reduces
        const userAggMult = isUserOffense && userGamePlan
          ? (userGamePlan.aggressiveness === 'aggressive' ? 1.5 :
             userGamePlan.aggressiveness === 'conservative' ? 0.6 : 1.0)
          : 1.0;
        if (Math.random() < (0.011 + (wr1Speed / 100) * 0.014) * userAggMult) {
          yardsGained += 10 + Math.floor(Math.random() * 14);
        }
        yardsGained = clamp(yardsGained, 1, 55); // completions never lose yards

        // Red zone pass boost
        if (state.fieldPos >= 80) {
          yardsGained = Math.max(yardsGained, Math.round(2 + Math.random() * 6));
        }
        if (state.fieldPos >= 95 && Math.random() < 0.42) {
          yardsGained = 100 - state.fieldPos; // score!
        }

        const isLong = yardsGained >= 20;

        const receiver = pickReceiver(ok.wrs, ok.tes, ok.rbs);

        ob.passAttempts += 1;
        ob.passCompletions += 1;
        ob.passYards += yardsGained;
        ob.receivingTargets += 1;
        ob.receptions += 1;
        ob.receivingYards += yardsGained;
        if (receiver) {
          creditReceiver(ob, receiver.id, { targets: 1, receptions: 1, yards: yardsGained });
        }

        const isTD = state.fieldPos + yardsGained >= 100;
        if (isTD) {
          const tdYards = 100 - state.fieldPos;
          doTouchdown(false, receiver, tdYards);
          advanceClock(Math.floor(Math.random() * 10) + 25);
          return true;
        }

        // Fumble after the catch (~1 in 175 completions lost at NFL rates; about as many the offense falls on).
        const catchLost = Math.random() < catchFumbleLossChance(receiver);
        const catchKept = !catchLost && Math.random() < catchFumbleLossChance(receiver);
        // Out of bounds (outOfBounds.ts): the man in coverage shoves him out (he's credited with the tackle) and the
        // clock stops. Only on a short throw: a 20+ yard catch is pictured as a deep ball, which never ends out of bounds.
        const oob = !catchLost && !catchKept && rollCatchOutOfBounds(yardsGained, 'short', oobSituation());
        let tackle: { tackler: Player | null; note: string };
        if (oob) {
          const pusher = pickPassDefender(dk);
          if (pusher) { db.tackles += 1; creditDefender(db, pusher.id, { tackles: 1 }); }
          tackle = { tackler: pusher, note: catchOutOfBoundsNote(playerTag(pusher, 'the defender')) };
        } else {
          tackle = creditTackle('pass', yardsGained);
        }
        const desc = descPassComplete(ok.qb, receiver, yardsGained, isLong) + tackle.note
          + (oob && oobStopsClock() ? CLOCK_STOPPED_TAIL : '')
          + (catchKept ? keptFumbleTail(receiver, keptRecoverer(receiver, [...ok.wrs, ...ok.tes])) : '');
        const catchEv = addEvent('pass_complete', desc, yardsGained, false);
        catchEv.defNote = tackle.note || undefined;
        if (oob) catchEv.outOfBounds = true;
        if (catchKept && receiver) creditRusher(ob, receiver.id, { fumbles: 1 });
        if (isLong) shiftMomentum(12); // big play momentum

        state.fieldPos = clamp(state.fieldPos + yardsGained, 1, 99);
        state.yardsToGo -= yardsGained;
        advanceClockAfterCarry(Math.floor(Math.random() * 10) + 25, oob);

        if (catchLost) {
          if (tackle.tackler) creditDefender(db, tackle.tackler.id, { ffs: 1 });
          const recoverer = pickInterceptor(dk.cbs, dk.safeties, dk.lbs) ?? dk.lb1;
          const fumbleEv = addEvent('fumble', descCatchFumble(receiver, recoverer), 0, false);
          if (receiver) creditRusher(ob, receiver.id, { fumbles: 1 });
          shiftMomentum(-20);
          turnoverReturn('fumble', fumbleEv, state.fieldPos);
          return true;
        }

      } else {
        // INCOMPLETE
        ob.passAttempts += 1;

        const receiver = pickReceiver(ok.wrs, ok.tes, ok.rbs);

        ob.receivingTargets += 1;
        if (receiver) creditReceiver(ob, receiver.id, { targets: 1 });

        // Some incompletions are the defense's doing: batted at the line by a rusher, or broken up in coverage.
        const how = Math.random();
        const batter = how < BATTED_AT_LINE_CHANCE ? (pickSacker(dk.dls, dk.lbs) ?? dk.dl1) : null;
        const cover = !batter && how < BATTED_AT_LINE_CHANCE + PASS_BREAKUP_CHANCE ? pickPassDefender(dk) : null;
        const line = batter ? descPassBatted(ok.qb, receiver, batter)
          : cover ? descPassBrokenUp(ok.qb, receiver, cover)
          : { base: descPassIncomplete(ok.qb, receiver), note: '' };
        const breaker = batter ?? cover;
        if (breaker) creditDefender(db, breaker.id, { pds: 1 });
        addEvent('pass_incomplete', line.base + line.note, 0, false).defNote = line.note || undefined;

        // Clock stops on incomplete
        advanceClock(5);
      }

      } // end QB scramble else block
    }

    } // end QB designed run else block

    // Update down & distance
    if (state.yardsToGo <= 0) {
      // First down achieved
      state.down = 1;
      state.yardsToGo = 10;
    } else if (state.down === 4) {
      // Turnover on downs — a failed 4th-down "go for it" reaches here. The
      // old code did clamp(state.down + 1, 1, 4) === clamp(5, 1, 4) === 4,
      // which stuck the offense on 4th down and let it illegally keep the
      // ball (re-running 4th down until it converted or scored). Hand the ball
      // to the defense at the mirrored spot, matching the fake-punt and other
      // turnover paths (clamp 1..99).
      addEvent('turnover_downs', 'Turnover on downs! The defense takes over.', 0, false);
      switchPossession(clamp(100 - state.fieldPos, 1, 99));
    } else {
      state.down = clamp(state.down + 1, 1, 4);
    }

    return true;
  }

  // ---------------------------------------------------------------------------
  // College overtime (RuleSet live.overtime === 'college')
  // ---------------------------------------------------------------------------

  /**
   * Plays overtime periods from state.otPeriod until one ends with a team ahead. There is no clock and no kickoff.
   * Periods 1 and 2: each team gets the ball at the opponent's 25 and keeps it until it scores, turns it over or
   * fails on fourth down. From period 3: one two-point play each from the 3. A score by the defense ends the game.
   * The first team alternates each period. Scrimmage plays run through runPlay, so they are the same plays, with the
   * same stats, as the rest of the game.
   */
  function playCollegeOvertime() {
    const abbr = (side: 'home' | 'away') => (side === 'home' ? homeTeam.abbreviation : awayTeam.abbreviation);
    const other = (side: 'home' | 'away'): 'home' | 'away' => (side === 'home' ? 'away' : 'home');
    const points = (side: 'home' | 'away') => (side === 'home' ? state.homeScore : state.awayScore);
    /** Overtime is untimed: the scoreboard reads 0:00 on every overtime line. */
    const untimed = (from: number) => { for (let i = from; i < events.length; i++) events[i].timeStr = '0:00'; };

    for (;;) {
      const period = state.otPeriod ?? 1;
      const first = state.otFirst ?? 'home';
      // Past the event cap the rest is settled by two-point plays, so a long game still gets a winner.
      const shootout = period >= COLLEGE_OT_SHOOTOUT_PERIOD || events.length >= 400;
      state.overtime = true;
      state.quarter = 4 + period;
      state.timeSecs = 900;   // never shown; only keeps the late-game clock rules out of overtime
      // One timeout each in the first and second period, then one for the rest of the game.
      if (period <= COLLEGE_OT_SHOOTOUT_PERIOD) { state.homeTimeouts = 1; state.awayTimeouts = 1; }
      state.possession = first;
      state.fieldPos = shootout ? 97 : COLLEGE_OT_START;
      state.down = 1;
      state.yardsToGo = shootout ? 3 : 10;
      const mark = events.length;
      addEvent('overtime', period === 1
        ? `Overtime! Each team gets the ball at the 25. ${abbr(first)} goes first.`
        : shootout
          ? `Overtime ${period}: one two-point play each from the 3. ${abbr(first)} goes first.`
          : `Overtime ${period}: each team gets the ball at the 25 again, and a touchdown must be followed by a two-point try. ${abbr(first)} goes first.`,
        0, false);
      captureSnapshot();

      let defenseScored = false;
      for (const side of [first, other(first)]) {
        state.possession = side;
        state.down = 1;
        if (shootout) {
          state.fieldPos = 97; state.yardsToGo = 3;
          const good = Math.random() < 0.48;
          if (good) { if (side === 'home') state.homeScore += 2; else state.awayScore += 2; }
          addEvent('extra_point', good ? `Two-point play is GOOD! ${abbr(side)} punches it in from the 3.` : `Two-point play FAILS. ${abbr(side)} is stopped short of the goal line.`, 0, good);
          continue;
        }
        state.fieldPos = COLLEGE_OT_START; state.yardsToGo = 10;
        const before = { mine: points(side), theirs: points(other(side)) };
        // The possession lasts until the ball changes hands or either score moves.
        while (state.possession === side && points(side) === before.mine && points(other(side)) === before.theirs) {
          state.timeSecs = 900;
          if (!runPlay()) break;   // event cap
        }
        if (points(other(side)) !== before.theirs) { defenseScored = true; break; }
        // The team with the ball second is ahead: over.
        if (side !== first && state.homeScore !== state.awayScore) break;
      }
      untimed(mark);
      if (defenseScored || state.homeScore !== state.awayScore) return;
      state.otPeriod = period + 1;
      state.otFirst = other(first);
    }
  }

  // ---------------------------------------------------------------------------
  // Main game loop
  // ---------------------------------------------------------------------------

  // Kickoff to start (skipped on resume — caller's snapshot is already mid-game)
  if (!resumeFrom) {
    captureSnapshot(); // Q1 start, empty buckets
    doKickoff();
  }

  // Resuming inside a college overtime: the snapshot is the start of a period, so play on from there.
  const resumedInCollegeOT = !!resumeFrom && collegeOT && state.overtime;
  if (resumedInCollegeOT) playCollegeOvertime();

  while (!resumedInCollegeOT && (state.quarter <= 4 || state.overtime)) {
    if (events.length >= 400) {
      // Bailout to stop runaway games. If we hit the cap mid-OT in a playoff
      // tie, the loop would otherwise exit with state.homeScore === state.awayScore,
      // and downstream commit paths would silently default the winnerId to home
      // (store.ts:8787 used `>=` historically — even after the fix, a tied
      // playoff result is a degenerate state). Force a deterministic walk-off
      // FG to whichever team currently has possession so the bracket gets a
      // clean winner. Reporter: anonymous tester via Tyler-shared 5/2 ~20:10
      // UTC screenshot ("Won the Super Bowl in OT as the bears (jets ran
      // out of time) but it says jets won" — final shown 21-21 with the
      // away team named champion).
      if (state.overtime && state.homeScore === state.awayScore && isPlayoff) {
        const fgWinner = state.possession ?? (Math.random() < 0.5 ? 'home' : 'away');
        if (fgWinner === 'home') state.homeScore += 3;
        else state.awayScore += 3;
        addEvent('field_goal_good', `Walk-off field goal — game over.`, 3, true);
        console.warn('[playByPlay] OT events-cap bailout — synthesized walk-off FG for', fgWinner);
      }
      break;
    }

    // Overtime already decided by a return on the kickoff that opened the period: don't snap the ball again
    if (state.overtime && state.homeScore !== state.awayScore) break;

    // Run a play
    const snap = { quarter: state.quarter, timeSecs: state.timeSecs, possession: state.possession, lineToGain: state.fieldPos + state.yardsToGo, points: state.homeScore + state.awayScore };
    const continueGame = runPlay();
    // First down inside the last two minutes of a half (RuleSet; never in the NFL set): the clock stops while the
    // chains move, so the offense gets back the seconds it would have burned waiting for the ball to be spotted.
    if (
      rule.firstDownStopsClockInside > 0 && !state.overtime &&
      (snap.quarter === 2 || snap.quarter === 4) && state.quarter === snap.quarter &&
      snap.timeSecs <= rule.firstDownStopsClockInside &&
      state.possession === snap.possession && state.homeScore + state.awayScore === snap.points &&
      state.down === 1 && state.fieldPos >= snap.lineToGain
    ) {
      const used = snap.timeSecs - state.timeSecs;
      // Never hand back the play itself (about 6 seconds), only time between plays.
      state.timeSecs += Math.max(0, Math.min(rule.firstDownStopSecs, used - 6));
    }
    if (!continueGame && !(collegeOT && state.quarter === 4 && state.timeSecs <= 0 && state.homeScore === state.awayScore)) break;

    // Quarter management
    if (state.timeSecs <= 0 && !state.overtime) {
      if (state.quarter === 2) {
        addEvent('quarter_end', `End of the second quarter.`, 0, false);
        addEvent('halftime', `Halftime — ${homeTeam.abbreviation} ${state.homeScore}, ${awayTeam.abbreviation} ${state.awayScore}.`, 0, false);
        state.quarter = 3;
        // NFL rule: timeouts reset to 3 per team at halftime
        state.homeTimeouts = 3;
        state.awayTimeouts = 3;
        state.timeSecs = 900;
        state.twoMinWarningQ2Fired = false;
        captureSnapshot(); // Q3 start (post-halftime)
        // Second half kickoff — coin flip winner typically defers, losing team kicks
        doKickoff();
      } else if (state.quarter === 4) {
        addEvent('quarter_end', `End of the fourth quarter.`, 0, false);
        // Check for tie
        if (state.homeScore === state.awayScore && collegeOT) {
          state.overtime = true;
          state.otPeriod = 1;
          state.otFirst = Math.random() < 0.5 ? 'home' : 'away';
          playCollegeOvertime();
          break;
        } else if (state.homeScore === state.awayScore) {
          state.overtime = true;
          state.timeSecs = 600; // 10-min OT
          addEvent('overtime', `Overtime! First score wins. Coin flip — ${Math.random() < 0.5 ? homeTeam.abbreviation : awayTeam.abbreviation} gets possession.`, 0, false);
          captureSnapshot(); // OT start
          doKickoff();
        } else {
          break;
        }
      } else {
        const qLabel = `End of Q${state.quarter}.`;
        addEvent('quarter_end', qLabel, 0, false);
        state.quarter += 1;
        state.timeSecs = 900;
        captureSnapshot(); // Q2 or Q4 start
      }
    }

    // OT end conditions
    if (state.overtime && state.homeScore !== state.awayScore) {
      break;
    }
    if (state.overtime && state.timeSecs <= 0) {
      if (state.homeScore === state.awayScore && isPlayoff) {
        // Playoff OT: reset clock for another OT period until someone scores
        state.timeSecs = 600;
        addEvent('overtime', `Another overtime period! The game continues until someone scores.`, 0, false);
        captureSnapshot(); // additional OT period
        doKickoff();
      } else {
        // Regular season: game ends as a tie
        break;
      }
    }
  }

  // Final event
  addEvent(
    'final',
    `Final Score — ${homeTeam.abbreviation} ${state.homeScore}, ${awayTeam.abbreviation} ${state.awayScore}.`,
    0,
    false,
  );

  // ---------------------------------------------------------------------------
  // Build player stats from buckets
  // ---------------------------------------------------------------------------

  const playerStats: Record<string, Partial<PlayerStats>> = {};

  function applyBucketToStats(
    bucket: StatBucket,
    keyPlayers: KeyPlayers,
    teamPlayers: Player[],
  ) {
    // QB — passing + scramble/designed-run rushing stats
    if (keyPlayers.qb) {
      playerStats[keyPlayers.qb.id] = {
        gamesPlayed: 1,
        passAttempts: bucket.passAttempts,
        passCompletions: bucket.passCompletions,
        passYards: bucket.passYards,
        passTDs: bucket.passTDs,
        interceptions: bucket.interceptions,
        rushAttempts: bucket.qbRushAttempts,
        rushYards: bucket.qbRushYards,
        rushTDs: bucket.qbRushTDs,
      };
    }

    // Rushers — read exact per-player totals. Every carry was credited to a
    // specific rusher's bucket at play time, so RB2/RB3 show real stats.
    for (const [pid, run] of Object.entries(bucket.perRusher)) {
      const existing = playerStats[pid];
      playerStats[pid] = {
        ...existing,
        gamesPlayed: 1,
        rushAttempts: (existing?.rushAttempts ?? 0) + run.attempts,
        rushYards: (existing?.rushYards ?? 0) + run.yards,
        rushTDs: (existing?.rushTDs ?? 0) + run.tds,
        fumbles: (existing?.fumbles ?? 0) + run.fumbles,
      };
    }

    // Receivers — read exact per-player totals accumulated during the sim.
    // No share-based distribution: sum(targets/receptions/yards/tds) across
    // receivers matches the QB's totals exactly (invariant asserted below).
    for (const [pid, rec] of Object.entries(bucket.perReceiver)) {
      const existing = playerStats[pid];
      playerStats[pid] = {
        ...existing,
        gamesPlayed: 1,
        targets: (existing?.targets ?? 0) + rec.targets,
        receptions: (existing?.receptions ?? 0) + rec.receptions,
        receivingYards: (existing?.receivingYards ?? 0) + rec.yards,
        receivingTDs: (existing?.receivingTDs ?? 0) + rec.tds,
      };
    }

    // Defenders — every tackle, breakup and forced fumble went to the man the play-by-play line named, and sacks + INTs
    // use the per-player maps the play loop credited, so the live feed matches the final boxscore.
    const defIds = new Set([
      ...Object.keys(bucket.perDefender ?? {}),
      ...Object.keys(bucket.perSacker),
      ...Object.keys(bucket.perInterceptor),
    ]);
    for (const did of defIds) {
      const d = bucket.perDefender?.[did];
      const existing = playerStats[did];
      playerStats[did] = {
        ...existing,
        gamesPlayed: 1,
        tackles: (existing?.tackles ?? 0) + (d?.tackles ?? 0),
        tacklesForLoss: (existing?.tacklesForLoss ?? 0) + (d?.tfls ?? 0),
        passDeflections: (existing?.passDeflections ?? 0) + (d?.pds ?? 0),
        forcedFumbles: (existing?.forcedFumbles ?? 0) + (d?.ffs ?? 0),
        sacks: (existing?.sacks ?? 0) + (bucket.perSacker[did] ?? 0),
        defensiveINTs: (existing?.defensiveINTs ?? 0) + (bucket.perInterceptor[did] ?? 0),
      };
    }

    // Kicker
    if (keyPlayers.k) {
      playerStats[keyPlayers.k.id] = {
        gamesPlayed: 1,
        fieldGoalAttempts: bucket.fieldGoalAttempts,
        fieldGoalsMade: bucket.fieldGoalsMade,
        extraPointAttempts: bucket.extraPointAttempts,
        extraPointsMade: bucket.extraPointsMade,
      };
    }

    // All others get gamesPlayed = 1
    for (const p of teamPlayers) {
      if (!playerStats[p.id]) {
        playerStats[p.id] = { gamesPlayed: 1 };
      }
    }
  }

  applyBucketToStats(homeBucket, homeKey, homePlayers);
  applyBucketToStats(awayBucket, awayKey, awayPlayers);

  // Invariant: per-team passing totals must equal the sum of per-receiver
  // totals. If this trips we've silently dropped credit somewhere (ghost TDs,
  // drifting yards) — fail loud in dev, log+continue in prod so saves don't
  // break for end users.
  assertReceivingInvariants('home', homeBucket);
  assertReceivingInvariants('away', awayBucket);

  return {
    events,
    homeScore: state.homeScore,
    awayScore: state.awayScore,
    playerStats,
    quarterSnapshots,
  };
}

function assertReceivingInvariants(side: 'home' | 'away', bucket: StatBucket): void {
  let tgts = 0, recs = 0, yds = 0, tds = 0;
  for (const rec of Object.values(bucket.perReceiver)) {
    tgts += rec.targets; recs += rec.receptions; yds += rec.yards; tds += rec.tds;
  }
  let rushAtt = 0, rushYds = 0, rushTds = 0;
  for (const run of Object.values(bucket.perRusher)) {
    rushAtt += run.attempts; rushYds += run.yards; rushTds += run.tds;
  }
  let sacks = 0;
  for (const n of Object.values(bucket.perSacker)) sacks += n;
  let ints = 0;
  for (const n of Object.values(bucket.perInterceptor)) ints += n;

  const mismatches: string[] = [];
  if (tgts !== bucket.receivingTargets) mismatches.push(`tgts qb=${bucket.receivingTargets}/Σ=${tgts}`);
  if (recs !== bucket.receptions) mismatches.push(`rec qb=${bucket.receptions}/Σ=${recs}`);
  if (yds !== bucket.receivingYards) mismatches.push(`rec-yd qb=${bucket.receivingYards}/Σ=${yds}`);
  if (yds !== bucket.passYards) mismatches.push(`pass-yd=${bucket.passYards}/Σrec=${yds}`);
  if (tds !== bucket.receivingTDs || tds !== bucket.passTDs) {
    mismatches.push(`TD pass=${bucket.passTDs}/rec=${bucket.receivingTDs}/Σ=${tds}`);
  }
  if (rushAtt !== bucket.rushAttempts) mismatches.push(`rush-att=${bucket.rushAttempts}/Σ=${rushAtt}`);
  if (rushYds !== bucket.rushYards) mismatches.push(`rush-yd=${bucket.rushYards}/Σ=${rushYds}`);
  if (rushTds !== bucket.rushTDs) mismatches.push(`rush-td=${bucket.rushTDs}/Σ=${rushTds}`);
  if (sacks !== bucket.sacks) mismatches.push(`sacks bucket=${bucket.sacks}/Σ=${sacks}`);
  if (ints !== bucket.defensiveINTs) mismatches.push(`ints bucket=${bucket.defensiveINTs}/Σ=${ints}`);

  if (mismatches.length === 0) return;
  const msg = `[stat-invariant] ${side} boxscore drift: ${mismatches.join(', ')}`;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(msg);
  }
  console.warn(msg);
}

/**
 * Re-simulate a game from a quarter boundary with a (possibly new) game plan.
 *
 * Used when the user opens the mid-game game-plan modal and confirms changes
 * — we rewind to the most recent quarter snapshot at-or-before the user's
 * current playback index, swap in the new plan, and re-run the rest of the
 * game from there. The events the user has already watched (everything before
 * the snapshot) are preserved verbatim. Stats are merged because we resume
 * with the bucket totals from the snapshot.
 *
 * Returns a new LiveGameResult with the spliced events + merged stats.
 */
export function resimulateFromPoint(
  original: LiveGameResult,
  currentEventIndex: number,
  homeTeam: Team,
  awayTeam: Team,
  homePlayers: Player[],
  awayPlayers: Player[],
  isPlayoff: boolean,
  mcafeeMode: boolean,
  newGamePlan: LiveGamePlan,
  rules: RuleSet = NFL_RULES,
): LiveGameResult {
  const snapshots = original.quarterSnapshots ?? [];
  if (snapshots.length === 0) {
    // No snapshots — fall back to running a fresh full game with the new plan.
    return simulatePlayByPlay(
      homeTeam, awayTeam, homePlayers, awayPlayers, isPlayoff, mcafeeMode, newGamePlan, undefined, rules,
    );
  }

  // Find the latest snapshot at or before the current event index.
  let chosen = snapshots[0];
  for (const snap of snapshots) {
    if (snap.eventIndex <= currentEventIndex) chosen = snap;
    else break;
  }

  const keptEvents = original.events.slice(0, chosen.eventIndex);
  const lastKeptEvent = keptEvents[keptEvents.length - 1];
  const nextEventId = (lastKeptEvent?.id ?? -1) + 1;

  const tail = simulatePlayByPlay(
    homeTeam,
    awayTeam,
    homePlayers,
    awayPlayers,
    isPlayoff,
    mcafeeMode,
    newGamePlan,
    {
      state: chosen.state,
      homeBucket: chosen.homeBucket,
      awayBucket: chosen.awayBucket,
      nextEventId,
    },
    rules,
  );

  return {
    events: [...keptEvents, ...tail.events],
    homeScore: tail.homeScore,
    awayScore: tail.awayScore,
    playerStats: tail.playerStats,
    quarterSnapshots: tail.quarterSnapshots,
  };
}

/**
 * Convert a LiveGameResult into a full GameResult for committing to the store.
 */
/** Walk PlayEvents in order, scoring-flagged events get rolled up as
 *  ScoringPlay entries. Points are derived from the score delta vs. the
 *  previous event, and teamId from which side's score increased — that
 *  handles defensive scores (pick-six, fumble-six, safety) correctly even
 *  though the offensive `possession` field is the team that turned it over.
 *  Used by liveGameToGameResult AND the live-game commit path so the Box
 *  Score modal's Scoring tab shows real data after a live-played game. */
export function deriveScoringPlaysFromEvents(
  events: PlayEvent[],
  homeTeamId: string,
  awayTeamId: string,
): import('../types').ScoringPlay[] {
  const out: import('../types').ScoringPlay[] = [];
  let prevHome = 0;
  let prevAway = 0;
  // The engine snapshots a scoring play's score BEFORE applying its points
  // (e.g. addEvent('touchdown', …, true) then homeScore += 6), so the point
  // bump surfaces on the FOLLOWING event. Conversion events (XP / two-point)
  // bump the score first and are flagged isScoring:false. To handle both
  // consistently we watch for every positive score delta between consecutive
  // events and attribute it to the most recent scoring-flagged play (falling
  // back to the current event). This guarantees the derived points always
  // reconcile to the final score — the previous version diffed only on the
  // scoring event itself and therefore recorded nothing for live games.
  //
  // A return touchdown (returns.ts: pick-six, scoop-and-score, punt / kick return) is the exception: its event already
  // carries the points it put up (7, or 6 when Live Coach runs the try after it: returnPoints), for the team that did
  // NOT have the ball. A kicked try that follows is folded into the return's own line, like any touchdown's. It can share an event with points still pending
  // from the play before (a field goal, then the kickoff is run back), so each side's delta is itemized on its own.
  let pending: PlayEvent | null = null;
  let returnRow: import('../types').ScoringPlay | null = null;   // a 6-point return still waiting on its try
  let returnRowSide: 'home' | 'away' | null = null;
  for (const ev of events) {
    const delta = { home: ev.homeScore - prevHome, away: ev.awayScore - prevAway };
    const returnSide = ev.isScoring && ev.returnTo === 100 ? (ev.possession === 'home' ? 'away' : 'home') : null;
    const push = (src: PlayEvent, side: 'home' | 'away', points: number) => out.push({
      quarter: src.quarter,
      timeLeft: src.timeStr,
      teamId: side === 'home' ? homeTeamId : awayTeamId,
      points,
      description: src.description,
      score: [ev.awayScore, ev.homeScore],
    });
    // the points the earlier play was waiting on come first, then this event's own return
    for (const side of (returnSide === 'home' ? ['away', 'home'] : ['home', 'away']) as ('home' | 'away')[]) {
      let points = delta[side];
      if (points <= 0) continue;
      if (side === returnSide) {
        const own = ev.returnPoints ?? 7;
        push(ev, side, Math.min(own, points));
        if (own < 7) { returnRow = out[out.length - 1]; returnRowSide = side; }
        points -= own;
        if (points <= 0) continue;
      }
      if (returnRow && side === returnRowSide && ev.type === 'extra_point' && points === 1) {
        returnRow.points += 1;
        returnRow.score = [ev.awayScore, ev.homeScore];
        continue;
      }
      push(pending ?? ev, side, points);
      pending = null;
    }
    if (delta.home + delta.away <= 0 && ev.isScoring) {
      // Remember the play that will bump the score on a following event.
      pending = ev;
    }
    if (!returnSide) { returnRow = null; returnRowSide = null; }   // only the event right after the return can be its try
    prevHome = ev.homeScore;
    prevAway = ev.awayScore;
  }
  return out;
}

export function liveGameToGameResult(
  live: LiveGameResult,
  baseGame: GameResult,
): GameResult {
  return {
    ...baseGame,
    homeScore: live.homeScore,
    awayScore: live.awayScore,
    played: true,
    playerStats: live.playerStats,
    scoringPlays: deriveScoringPlaysFromEvents(live.events, baseGame.homeTeamId, baseGame.awayTeamId),
  };
}

/**
 * Derive a partial per-player stats map from a single bucket snapshot.
 * Used by the live-game UI to render running box-score numbers as plays
 * tick in. Everything (passing, rushing, receiving, tackles, breakups, sacks,
 * INTs) accumulates per play, credited to the player the feed named.
 */
export function livePlayerStatsAtEvent(
  event: PlayEvent | undefined,
  homePlayers: Player[],
  awayPlayers: Player[],
): Record<string, Partial<PlayerStats>> {
  const out: Record<string, Partial<PlayerStats>> = {};
  if (!event || !event.homeBucketSnap || !event.awayBucketSnap) return out;

  function applySide(bucket: StatBucket, sidePlayers: Player[]) {
    const qb = sidePlayers.find(p => p.position === 'QB' && playerAvailable(p))
      ?? sidePlayers.find(p => p.position === 'QB');
    // Always surface the starting QB's passing line (0/0 before the first
    // attempt) so the live box-score panel shows it from kickoff rather than
    // hiding the block until the first pass resolves. (yo46363, 9/20)
    if (qb) {
      out[qb.id] = {
        gamesPlayed: 1,
        passAttempts: bucket.passAttempts,
        passCompletions: bucket.passCompletions,
        passYards: bucket.passYards,
        passTDs: bucket.passTDs,
        interceptions: bucket.interceptions,
        rushAttempts: bucket.qbRushAttempts,
        rushYards: bucket.qbRushYards,
        rushTDs: bucket.qbRushTDs,
      };
    }
    for (const [pid, run] of Object.entries(bucket.perRusher)) {
      const existing = out[pid];
      out[pid] = {
        ...existing,
        gamesPlayed: 1,
        rushAttempts: (existing?.rushAttempts ?? 0) + run.attempts,
        rushYards: (existing?.rushYards ?? 0) + run.yards,
        rushTDs: (existing?.rushTDs ?? 0) + run.tds,
        fumbles: (existing?.fumbles ?? 0) + run.fumbles,
      };
    }
    for (const [pid, rec] of Object.entries(bucket.perReceiver)) {
      const existing = out[pid];
      out[pid] = {
        ...existing,
        gamesPlayed: 1,
        targets: (existing?.targets ?? 0) + rec.targets,
        receptions: (existing?.receptions ?? 0) + rec.receptions,
        receivingYards: (existing?.receivingYards ?? 0) + rec.yards,
        receivingTDs: (existing?.receivingTDs ?? 0) + rec.tds,
      };
    }
    for (const [pid, sacks] of Object.entries(bucket.perSacker)) {
      const existing = out[pid];
      out[pid] = { ...existing, gamesPlayed: 1, sacks: (existing?.sacks ?? 0) + sacks };
    }
    for (const [pid, ints] of Object.entries(bucket.perInterceptor)) {
      const existing = out[pid];
      out[pid] = { ...existing, gamesPlayed: 1, defensiveINTs: (existing?.defensiveINTs ?? 0) + ints };
    }
    for (const [pid, d] of Object.entries(bucket.perDefender ?? {})) {
      const existing = out[pid];
      out[pid] = {
        ...existing,
        gamesPlayed: 1,
        tackles: (existing?.tackles ?? 0) + d.tackles,
        tacklesForLoss: (existing?.tacklesForLoss ?? 0) + d.tfls,
        passDeflections: (existing?.passDeflections ?? 0) + d.pds,
        forcedFumbles: (existing?.forcedFumbles ?? 0) + d.ffs,
      };
    }
    const k = sidePlayers.find(p => p.position === 'K');
    if (k && (bucket.fieldGoalAttempts > 0 || bucket.extraPointAttempts > 0)) {
      out[k.id] = {
        gamesPlayed: 1,
        fieldGoalAttempts: bucket.fieldGoalAttempts,
        fieldGoalsMade: bucket.fieldGoalsMade,
        extraPointAttempts: bucket.extraPointAttempts,
        extraPointsMade: bucket.extraPointsMade,
      };
    }
  }
  applySide(event.homeBucketSnap, homePlayers);
  applySide(event.awayBucketSnap, awayPlayers);
  return out;
}
