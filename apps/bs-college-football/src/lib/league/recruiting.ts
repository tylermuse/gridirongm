/**
 * The weekly recruiting loop (docs/college/NEXT-BUILD.md step 15).
 *
 * Every program works a board of up to 35 prospects with the same weekly
 * points and the same six actions: scout, contact, offer, visit, pitch and NIL
 * offer. A program's board is not stored: it is the prospects whose
 * `considering` list the program is on. CPU programs choose their actions with
 * a cheap heuristic (need x talent x interest) and the user's "auto-recruit"
 * runs the same one.
 *
 * What a prospect thinks of a program is its *fit*: his six hidden priorities
 * weighed against what the program offers. Interest drifts toward fit a little
 * every week, and actions move it on top of that, so effort matters and so
 * does being the right place for him.
 *
 * Pure and seeded. Nothing here calls Math.random.
 */
import { POSITIONS, type Position } from '@bs/sport-football/types';
import { staffOf, tenureOf, weeklyPoints } from './coaches';
import { potOf } from './nil';
import { gaussian, rngFor, type Rng } from './random';
import { LEAVE_SPORT_CHANCE, fifthYearReturn } from './tuning';
import {
  PRIORITY_KEYS, ROSTER_QUOTA,
  type BoardEvent, type LeaguePatch, type LeagueState, type Recruit, type RecruitPriority, type RecruitingBoard, type Suitor,
} from './types';

export const BOARD_MAX = 35;
export const SUITOR_MAX = 12;
export const WEEKLY_POINTS = 120;
export const VISITS_PER_GAME = 3;
/** Board events kept: about a month of them. */
export const LOG_MAX = 300;
export const COST = { scout: 8, contact: 3, offer: 2, visit: 15, pitch: 7, nil: 5 } as const;
export type RecruitActionType = keyof typeof COST;
export const PRIORITY_LABEL: Record<RecruitPriority, string> = {
  playingTime: 'playing time', proximity: 'staying close to home', prestige: 'the program\u2019s standing',
  nil: 'NIL money', coachStability: 'a steady coaching staff', proPipeline: 'a path to the pros',
};
/** What a prospect of each star rating expects in NIL, in $K a year. */
export const NIL_MARKET: Record<number, number> = { 5: 600, 4: 150, 3: 30, 2: 6 };
/** Scouting levels: how wide the range shown for overall and potential is, and how many priorities are known. */
export const SCOUT_LEVELS = [{ overall: 0, potential: 0, priorities: 0 }, { overall: 6, potential: 8, priorities: 1 }, { overall: 3, potential: 5, priorities: 3 }, { overall: 0, potential: 2, priorities: 6 }];

const STARTERS: Record<Position, number> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
const POS_INDEX = new Map(POSITIONS.map((p, i) => [p, i]));
/** Census divisions; regions are pairs or triples of them. Same state, division, region, anywhere else. */
const DIVISIONS = ['CT ME MA NH RI VT', 'NJ NY PA', 'IL IN MI OH WI', 'IA KS MN MO NE ND SD', 'DE DC FL GA MD NC SC VA WV', 'AL KY MS TN', 'AR LA OK TX', 'AZ CO ID MT NV NM UT WY', 'AK CA HI OR WA'];
const REGION_OF_DIVISION = [0, 0, 1, 1, 2, 2, 2, 3, 3];
const DIVISION_OF = new Map(DIVISIONS.flatMap((d, i) => d.split(' ').map(s => [s, i] as [string, number])));
const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** What a program offers a prospect, worked out once a week. */
export interface Profile {
  id: string;
  school: string;
  state: string;
  division: number;
  /** 0 for the most prestigious program, 1 for the least. */
  pct: number;
  /** 0 to 100. */
  prestige: number;
  stability: number;
  /** Recruiting points a week, from the staff. */
  points: number;
  /** By position (in POSITIONS order): the chance of early playing time, 0 to 100. */
  pt: number[];
  /** By position: how many of the program's players there have reached the pros, as a 0 to 100 score. */
  pipe: number[];
  /** By position: roster spots still to fill next season. */
  need: number[];
  /** Commitments the program can still take. */
  room: number;
  /** Commitments it has. */
  taken: number;
  /** NIL money not yet promised, in $K. */
  nilLeft: number;
  /** Uncommitted prospects on its board. */
  board: number;
  offers: number;
}


export function programProfiles(state: LeagueState): Map<string, Profile> {
  const { meta } = state;
  const fifth = fifthYearReturn(meta, (state.history ?? []).filter(h => h.season < meta.season).length);
  const byPrestige = [...state.programs].sort((a, b) => b.prestige - a.prestige || a.id.localeCompare(b.id));
  const standing = new Map(state.standings.filter(s => s.season === meta.season).map(s => [s.programId, s]));
  const out = new Map<string, Profile>();
  const returning = new Map<string, number[][]>();
  // How many players a program can expect back at each position: seniors mostly leave, a few others do too.
  const expected = new Map<string, number[]>();
  byPrestige.forEach((p, i) => {
    const score = clamp(((p.prestige - 25) / 70) * 100, 0, 100);
    const s = standing.get(p.id);
    out.set(p.id, {
      id: p.id, school: p.school, state: p.state, division: DIVISION_OF.get(p.state) ?? -1, pct: byPrestige.length > 1 ? i / (byPrestige.length - 1) : 0,
      // A steady staff: a head coach who has been there a while, and is winning.
      prestige: score, stability: clamp(40 + 5 * Math.min(6, tenureOf(state, p)) + 2 * ((s?.wins ?? 0) - (s?.losses ?? 0)), 20, 95), points: weeklyPoints(staffOf(state, p)),
      pt: [], pipe: POSITIONS.map(() => 20 + 0.5 * score), need: [], room: 0, taken: 0, nilLeft: potOf(meta, p, 'recruits'), board: 0, offers: 0,
    });
    returning.set(p.id, POSITIONS.map(() => []));
    expected.set(p.id, POSITIONS.map(() => 0));
  });
  for (const pl of state.players) {
    const idx = POS_INDEX.get(pl.position)!;
    if (pl.teamId) {
      if (pl.classYear !== 'SR' && pl.classYear !== 'GR') returning.get(pl.teamId)?.[idx].push(pl.ratings.overall);
      const back = expected.get(pl.teamId);
      if (back && pl.classYear !== 'GR') back[idx] += (1 - LEAVE_SPORT_CHANCE) * (pl.classYear === 'SR' ? fifth : 1);
    }
    else if (pl.departed?.reason === 'draft') { const pf = out.get(pl.departed.programId); if (pf) pf.pipe[idx] = Math.min(100, pf.pipe[idx] + 20); }
  }
  for (const pf of out.values()) {
    const back = returning.get(pf.id)!;
    let total = 0;
    POSITIONS.forEach((pos, idx) => {
      const ovr = back[idx].sort((a, b) => b - a);
      total += expected.get(pf.id)![idx];
      // Early playing time: is the last returning starter at his position beatable?
      pf.pt[idx] = ovr.length < STARTERS[pos] ? 100 : clamp(100 - (ovr[STARTERS[pos] - 1] - 50) * 2.2, 15, 95);
      pf.need[idx] = Math.round(ROSTER_QUOTA[pos] - expected.get(pf.id)![idx]);
    });
    pf.room = clamp(Math.round(meta.rosterLimit - total), 0, 30);
  }
  // Commitments and offers already out.
  for (const r of state.recruits) {
    const idx = POS_INDEX.get(r.position)!;
    if (r.committedTo) { const pf = out.get(r.committedTo); if (pf) takeCommit(pf, idx); }
    for (const s of r.considering) {
      const pf = out.get(s.p); if (!pf) continue;
      if (!r.committedTo) { pf.board++; if (s.o) pf.offers++; }
      if (s.n && (!r.committedTo || r.committedTo === s.p)) pf.nilLeft -= s.n;
    }
  }
  return out;
}

function takeCommit(pf: Profile, idx: number): void {
  pf.room--; pf.taken++; pf.need[idx]--; pf.pt[idx] = Math.max(10, pf.pt[idx] - 8);
}

function proximity(pf: Profile, homeState: string): number {
  if (pf.state === homeState) return 100;
  const d = DIVISION_OF.get(homeState);
  if (d === undefined || pf.division < 0) return 20;
  return d === pf.division ? 70 : REGION_OF_DIVISION[d] === REGION_OF_DIVISION[pf.division] ? 45 : 20;
}

/** How a program scores on each of a prospect's six priorities, 0 to 100, in PRIORITY_KEYS order. */
export function priorityScores(pf: Profile, r: Recruit, nil = 0): number[] {
  const idx = POS_INDEX.get(r.position)!;
  return [pf.pt[idx], proximity(pf, r.homeState), pf.prestige, Math.min(100, (100 * nil) / NIL_MARKET[r.stars]), pf.stability, pf.pipe[idx]];
}

/** How well a program suits a prospect, 0 to 100: his priorities weighed against what it offers. */
export function fit(pf: Profile, r: Recruit, nil = 0): number {
  const s = priorityScores(pf, r, nil);
  let total = 0;
  for (let k = 0; k < 6; k++) total += r.priorities[k] * s[k];
  // Whatever else he wants, every prospect notices a winner.
  return (1 - STANDING_SHARE) * (total / 100) + STANDING_SHARE * pf.prestige;
}

// ── What each action is worth, in points of interest. The user's actions and the CPU's go through these. ──
const contactGain = (i: number) => 3 * (1 - i / 140);
const OFFER_GAIN = 7;
/** A pitch lands when he cares about the thing and the program is good at it. */
const pitchGain = (weight: number, score: number) => 1 + 11 * Math.min(1.4, weight / 22) * (score / 100);
const visitGain = (fitScore: number, won: boolean) => (6 + (won ? 5 : -3)) * (0.6 + fitScore / 160);
const nilGain = (weight: number, scoreChange: number) => (weight / 100) * scoreChange * 0.6;
const WEEKLY_PULL = 0.05;
/** The part of a program's fit that is its standing alone, on top of how much a prospect says he cares about it. */
const STANDING_SHARE = 0.35;
const NEGLECT = 1.2;
/** A program keeps after a prospect committed elsewhere while it is within this much of his interest in that school. */
const FLIP_RANGE = 10;
/** He flips when another program that has offered passes the one he is committed to by this much. */
const FLIP_MARGIN = 4;
const bump = (s: Suitor, by: number) => { s.i = round1(clamp(s.i + by, 0, 100)); };
/** As far as effort can take a program with a prospect: how well it suits him sets the ceiling, and a visit lifts it a little. */
export const ceiling = (fitScore: number, visited: boolean) => 32 + 0.8 * fitScore + (visited ? 6 : 0);
/** An action's gain shrinks as his interest nears that ceiling, so effort is needed but cannot make a poor fit a favorite. */
const gain = (s: Suitor, by: number, fitScore: number) => bump(s, by * clamp((ceiling(fitScore, !!s.v) - s.i) / 30, 0.08, 1));

/**
 * How realistic a prospect is for a program before anything else is known: the
 * best program can go after anyone, a mid-table one is a long shot for the top
 * third of a class. Never zero, so a program can still land one above its level.
 */
export const reach = (pf: Profile, q: number) => 0.06 + 0.94 / (1 + Math.exp(-(q - (0.8 * pf.pct - 0.15)) / 0.05));
/** A program does not chase prospects far below its level: the best program looks at the top fifth of a class, the weakest at all of it. */
const inRange = (pf: Profile, r: Recruit, classSize: number) => { const q = (r.rank - 1) / classSize; return q <= 0.8 * pf.pct + 0.2 && reach(pf, q) >= 0.12; };
/** A program fills its class over the season, not in the first month: the share of its class it will take by a given week. */
const pace = (pf: Profile, week: number) => Math.ceil((pf.room + pf.taken) * Math.min(1, (week + 2) / 13));

/** How much a program wants a prospect on its board: talent by public rank, need at his position, and a realistic chance. */
function desire(pf: Profile, r: Recruit, classSize: number, interest: number | null, fitScore: number): number {
  const q = (r.rank - 1) / classSize;
  const idx = POS_INDEX.get(r.position)!;
  const need = pf.need[idx] > 0 ? 1 + pf.need[idx] / ROSTER_QUOTA[r.position] : 0.12;
  let lead = 0;
  for (const s of r.considering) if (s.p !== pf.id && s.i > lead) lead = s.i;
  // Once he knows the program, what counts is how it stands against his leader; before that, whether he is in its league.
  const chance = interest === null ? reach(pf, q) * (0.5 + fitScore / 100) : clamp((interest - (lead - 12)) / 30 + 0.55, 0.05, 1) * (0.3 + 0.7 * reach(pf, q));
  return (12 + 100 * Math.pow(1 - q, 3)) * need * chance;
}

type Touched = Set<string>;
const key = (recruitId: string, programId: string) => `${recruitId}|${programId}`;

/** Put a program on a prospect's list. False if his list is full of programs he likes better. */
function join(pf: Profile, r: Recruit, fitScore: number, rng: Rng): Suitor | null {
  const start = round1(clamp(0.6 * fitScore + gaussian(rng, 0, 6), 5, 70));
  if (r.considering.length >= SUITOR_MAX) {
    let low = 0;
    for (let k = 1; k < r.considering.length; k++) if (r.considering[k].i < r.considering[low].i) low = k;
    if (r.considering[low].i >= start - 3) return null;
    r.considering.splice(low, 1);
  }
  const s: Suitor = { p: pf.id, i: start };
  r.considering.push(s);
  pf.board++;
  return s;
}

/** Fill a program's board with the prospects it wants most. Returns the ones it added. */
function refill(pf: Profile, pool: Recruit[], rng: Rng, limit = BOARD_MAX): Recruit[] {
  const open = limit - pf.board;
  if (open <= 0 || pf.room <= 0) return [];
  const wanted: { r: Recruit; want: number; fitScore: number }[] = [];
  for (const r of pool) {
    if (r.committedTo || !inRange(pf, r, pool.length) || r.considering.some(s => s.p === pf.id)) continue;
    const fitScore = fit(pf, r);
    wanted.push({ r, want: desire(pf, r, pool.length, null, fitScore), fitScore });
  }
  wanted.sort((a, b) => b.want - a.want || a.r.rank - b.r.rank);
  const added: Recruit[] = [];
  const perPosition = new Map<Position, number>();
  for (const w of wanted) {
    if (added.length >= open) break;
    // Not every target at one position: at most what it needs there and two more.
    const n = perPosition.get(w.r.position) ?? 0;
    if (n >= Math.max(1, pf.need[POS_INDEX.get(w.r.position)!]) + 2) continue;
    if (!join(pf, w.r, w.fitScore, rng)) continue;
    perPosition.set(w.r.position, n + 1);
    added.push(w.r);
  }
  return added;
}

export interface WeekGame { home: boolean; won: boolean; opponent: string }
interface Spend { points: number; visits: string[]; events: BoardEvent[] }

/**
 * A week of work on a board, chosen the way a CPU program chooses: best
 * targets first, an offer if there is none, a visit on a home-game week, then
 * a pitch and a call. `visitsNow` settles visits on the spot (the CPU acts
 * after the games); the user's are set for the coming game instead.
 */
function workBoard(
  pf: Profile, pool: Recruit[], points: number, week: number, game: WeekGame | undefined, rng: Rng, touched: Touched,
  opts: { visitsNow: boolean; done?: Record<string, string>; visits?: string[]; knows?: (r: Recruit) => number } = { visitsNow: true },
): Spend {
  const mine: { r: Recruit; s: Suitor; want: number; fitScore: number }[] = [];
  for (const r of pool) {
    if (r.committedTo === pf.id) continue;
    const s = r.considering.find(x => x.p === pf.id);
    if (!s) continue;
    // A prospect committed elsewhere is still worth a call while the program has offered and is close behind.
    let chase = 1;
    if (r.committedTo) {
      const holder = r.considering.find(x => x.p === r.committedTo);
      if (!s.o || !holder || s.i < holder.i - FLIP_RANGE) continue;
      chase = 0.6;
    }
    const fitScore = fit(pf, r, s.n ?? 0);
    mine.push({ r, s, fitScore, want: desire(pf, r, pool.length, s.i, fitScore) * (0.4 + s.i / 100) * chase });
  }
  mine.sort((a, b) => b.want - a.want || a.r.rank - b.r.rank);
  const visits = opts.visits ? [...opts.visits] : [];
  const events: BoardEvent[] = [];
  const note = (r: Recruit, text: string, delta: number) => events.push({ week, recruitId: r.id, text, delta: round1(delta) });
  for (const t of mine) {
    if (points < COST.contact) break;
    const { r, s } = t;
    const used = opts.done?.[r.id] ?? '';
    const before = s.i;
    if (!s.o && points >= COST.offer && pf.offers < pf.room * 1.6) {
      s.o = 1; pf.offers++; points -= COST.offer; gain(s, OFFER_GAIN, t.fitScore); note(r, 'Offer', s.i - before);
      if (opts.done) opts.done[r.id] = (opts.done[r.id] ?? '') + 'o';
    }
    if (game?.home && !s.v && s.i >= 35 && points >= COST.visit && visits.length < VISITS_PER_GAME && !visits.includes(r.id)) {
      points -= COST.visit; visits.push(r.id);
      if (opts.visitsNow) { s.v = 1; gain(s, visitGain(t.fitScore, game.won), t.fitScore); } else note(r, 'Visit set for this week\u2019s home game', 0);
    }
    if (points >= COST.pitch && !used.includes('p')) {
      // The staff has a fair idea what he wants, not a certain one.
      const scores = priorityScores(pf, r, s.n ?? 0);
      let k = Math.floor(rng() * 6);
      const known = opts.knows ? opts.knows(r) : rng() < 0.6 ? 6 : 0;
      if (known > 0) {
        const order = r.priorities.map((w, idx) => idx).sort((a, b) => r.priorities[b] - r.priorities[a]).slice(0, known);
        k = order.reduce((best, idx) => (r.priorities[idx] * scores[idx] > r.priorities[best] * scores[best] ? idx : best), order[0]);
      }
      const at = s.i;
      points -= COST.pitch; gain(s, pitchGain(r.priorities[k], scores[k]), t.fitScore); note(r, `Pitch (${PRIORITY_LABEL[PRIORITY_KEYS[k]]})`, s.i - at);
      if (opts.done) opts.done[r.id] = (opts.done[r.id] ?? '') + 'p';
    }
    if (points >= COST.contact && !used.includes('c')) {
      const at = s.i;
      points -= COST.contact; gain(s, contactGain(s.i), t.fitScore); note(r, 'Contact', s.i - at);
      if (opts.done) opts.done[r.id] = (opts.done[r.id] ?? '') + 'c';
    }
    if (!s.n && r.stars >= 3 && s.i >= 45 && points >= COST.nil && pf.nilLeft >= NIL_MARKET[r.stars] * 0.5) {
      const amount = Math.min(pf.nilLeft, Math.round(NIL_MARKET[r.stars] * (0.5 + 0.5 * rng())));
      const at = s.i;
      s.n = amount; pf.nilLeft -= amount; points -= COST.nil;
      gain(s, nilGain(r.priorities[3], Math.min(100, (100 * amount) / NIL_MARKET[r.stars])), fit(pf, r, amount)); note(r, `NIL offer of $${amount}K`, s.i - at);
    }
    touched.add(key(r.id, pf.id));
  }
  return { points, visits, events };
}

const copy = (r: Recruit): Recruit => ({ ...r, considering: r.considering.map(s => ({ ...s })) });
const same = (a: Recruit, b: Recruit) => a.committedTo === b.committedTo && a.flippedFrom === b.flippedFrom && a.considering.length === b.considering.length
  && a.considering.every((s, k) => { const t = b.considering[k]; return s.p === t.p && s.i === t.i && s.o === t.o && s.v === t.v && s.n === t.n; });
const changedRows = (before: Recruit[], after: Recruit[]) => after.filter((r, k) => !same(r, before[k]));

export const emptyBoard = (programId: string): RecruitingBoard => ({ programId, auto: true, points: WEEKLY_POINTS, scouted: {}, done: {}, visits: [], log: [] });
export const userBoard = (state: LeagueState): RecruitingBoard => state.boards?.find(b => b.programId === state.meta.userProgramId) ?? emptyBoard(state.meta.userProgramId);

/** Open recruiting for a new class: every program fills its board, and the coach gets a fresh desk. */
export function openRecruiting(state: LeagueState): LeaguePatch {
  const rng = rngFor(state.meta.seed, state.meta.season, 0, 'recruiting');
  const pool = state.recruits.map(copy);
  const profiles = programProfiles(state);
  // Weaker programs first, so the best prospects' lists are not all taken before a strong program gets to them.
  for (const pf of [...profiles.values()].sort((a, b) => b.pct - a.pct)) refill(pf, pool, rng);
  const mine = profiles.get(state.meta.userProgramId);
  return { recruits: changedRows(state.recruits, pool), boards: [{ ...emptyBoard(state.meta.userProgramId), points: mine?.points ?? WEEKLY_POINTS }] };
}

/**
 * One week of recruiting for the whole league, after that week's games.
 * `games` tells each program whether it played at home and whether it won.
 */
export function recruitingWeek(state: LeagueState, week: number, games: Map<string, WeekGame>): LeaguePatch {
  if (!state.recruits.length) return {};
  const { meta } = state;
  const rng = rngFor(meta.seed, meta.season, week, 'recruiting');
  const pool = state.recruits.map(copy);
  const byId = new Map(pool.map(r => [r.id, r]));
  const profiles = programProfiles(state);
  const user = profiles.get(meta.userProgramId);
  const board = userBoard(state);
  const touched: Touched = new Set();
  const events: BoardEvent[] = [];
  const startInterest = new Map<string, number>();
  for (const r of pool) { const s = r.considering.find(x => x.p === meta.userProgramId); if (s) startInterest.set(r.id, s.i); }

  // The coach's visits, set before the game, are settled by its result.
  const userGame = games.get(meta.userProgramId);
  for (const id of board.visits) {
    const r = byId.get(id), s = r?.considering.find(x => x.p === meta.userProgramId);
    if (!r || !s || !user || r.committedTo || !userGame?.home) continue;
    const at = s.i;
    s.v = 1; { const f = fit(user, r, s.n ?? 0); gain(s, visitGain(f, userGame.won), f); }
    events.push({ week, recruitId: id, text: `Visit: ${userGame.won ? 'you beat' : 'you lost to'} ${userGame.opponent}`, delta: round1(s.i - at) });
    startInterest.set(id, s.i);
  }
  for (const id of Object.keys(board.done)) touched.add(key(id, meta.userProgramId));
  for (const id of board.visits) touched.add(key(id, meta.userProgramId));

  // Every other program works its board.
  for (const pf of profiles.values()) {
    if (pf.id === meta.userProgramId) continue;
    if (pf.board < BOARD_MAX - 6) refill(pf, pool, rng);
    workBoard(pf, pool, pf.points, week, games.get(pf.id), rng, touched);
  }

  // Then every prospect takes stock.
  const keep = week >= 10 ? 5 : week >= 6 ? 8 : SUITOR_MAX;
  for (const r of pool) {
    if (r.committedTo) {
      // A commitment is soft. The school he chose keeps its place; the others fade unless they keep calling.
      const holder = r.considering.find(s => s.p === r.committedTo);
      for (const s of r.considering) if (s !== holder && !touched.has(key(r.id, s.p))) bump(s, -NEGLECT);
      const idx = POS_INDEX.get(r.position)!;
      const rival = r.considering.filter(s => { const pf = profiles.get(s.p); return s !== holder && s.o && pf && pf.room > 0 && pf.taken < pace(pf, week) && pf.need[idx] > -1.5; })
        .sort((a, b) => b.i - a.i || a.p.localeCompare(b.p))[0];
      if (holder && rival && rival.i >= holder.i + FLIP_MARGIN) {
        const from = profiles.get(holder.p), to = profiles.get(rival.p)!;
        if (from) { from.room++; from.taken--; from.need[idx]++; }
        takeCommit(to, idx);
        r.flippedFrom = holder.p; r.committedTo = rival.p;
        if (holder.p === meta.userProgramId) events.push({ week, recruitId: r.id, text: `Flipped to ${to.school}`, delta: 0 });
        else if (rival.p === meta.userProgramId) events.push({ week, recruitId: r.id, text: `Flipped to you from ${from?.school ?? 'another school'}`, delta: 0 });
      }
      continue;
    }
    for (const s of r.considering) {
      const pf = profiles.get(s.p);
      if (!pf) continue;
      bump(s, WEEKLY_PULL * (fit(pf, r, s.n ?? 0) - s.i) - (touched.has(key(r.id, s.p)) ? 0 : NEGLECT));
    }
    r.considering.sort((a, b) => b.i - a.i || a.p.localeCompare(b.p));
    const cut = r.considering.filter((s, k) => k >= keep || s.i < 8);
    if (cut.length) {
      r.considering = r.considering.filter(s => !cut.includes(s));
      for (const s of cut) {
        const pf = profiles.get(s.p); if (pf) { pf.board--; if (s.o) pf.offers--; }
        if (s.p === meta.userProgramId) { events.push({ week, recruitId: r.id, text: 'Cut you from his list', delta: 0 }); startInterest.delete(r.id); }
      }
    }
    // He commits when a program that has offered is clearly ahead, and late in the year to whoever leads.
    const offered = r.considering.filter(s => { const pf = profiles.get(s.p); return s.o && pf && pf.room > 0 && pf.taken < pace(pf, week) && pf.need[POS_INDEX.get(r.position)!] > -1.5; });
    const [lead, next] = offered;
    if (!lead || week < r.decides) continue;
    // Early commitments need a clear favorite; as signing day nears he settles for less of a lead.
    const late = clamp((week - 4) / 10, 0, 1);
    if (lead.i < 68 - 20 * late || lead.i - (next?.i ?? 0) < 7 - 5 * late) continue;
    r.committedTo = lead.p;
    takeCommit(profiles.get(lead.p)!, POS_INDEX.get(r.position)!);
    for (const s of r.considering) { const pf = profiles.get(s.p); if (pf) { pf.board--; if (s.o) pf.offers--; } }
    if (startInterest.has(r.id)) events.push({ week, recruitId: r.id, text: lead.p === meta.userProgramId ? 'Committed to you' : `Committed to ${profiles.get(lead.p)!.school}`, delta: 0 });
    // The also-rans stay on his list in case he reopens things, but only the closest few.
    r.considering = [lead, ...r.considering.filter(s => s !== lead).slice(0, 3)];
  }

  // What the week did to the coach's standing with each prospect still in play, and why.
  for (const [id, was] of startInterest) {
    const r = byId.get(id)!, s = r.considering.find(x => x.p === meta.userProgramId);
    if (!s) continue;
    const delta = round1(s.i - was);
    if (Math.abs(delta) < 0.5) continue;
    const quiet = !touched.has(key(id, meta.userProgramId));
    events.push({ week, recruitId: id, delta, text: delta > 0 ? 'Your program suits what he wants' : quiet ? 'You went quiet on him this week' : 'Other things matter more to him than what you offer' });
  }

  const nextBoard: RecruitingBoard = { ...board, points: user?.points ?? WEEKLY_POINTS, done: {}, visits: [], log: [...board.log, ...events].slice(-LOG_MAX) };
  return { recruits: changedRows(state.recruits, pool), boards: [nextBoard] };
}

// ── The coach's own actions ──

export interface RecruitAction {
  type: RecruitActionType | 'add' | 'remove';
  recruitId: string;
  /** For a pitch: which of his priorities to sell. */
  priority?: RecruitPriority;
  /** For an NIL offer: $K a year. */
  amount?: number;
}

/** The coach's next home game this coming week, if there is one. */
export function homeGameThisWeek(state: LeagueState): { opponentId: string } | null {
  const { meta } = state;
  const g = state.games.find(x => x.season === meta.season && x.week === meta.week + 1 && !x.played && x.homeId === meta.userProgramId && !x.neutral);
  return g ? { opponentId: g.awayId } : null;
}

export const recruitingIsOpen = (state: LeagueState) => (state.meta.phase === 'preseason' || state.meta.phase === 'regular') && state.recruits.length > 0;

/** One action by the coach. Returns the change, or the reason it cannot be done. */
export function recruitAction(state: LeagueState, action: RecruitAction): { patch: LeaguePatch } | { error: string } {
  const { meta } = state;
  if (!recruitingIsOpen(state)) return { error: 'Recruiting is closed until next season.' };
  const original = state.recruits.find(r => r.id === action.recruitId);
  if (!original) return { error: 'That prospect is no longer in the class.' };
  const r = copy(original);
  const board = userBoard(state);
  const next: RecruitingBoard = { ...board, scouted: { ...board.scouted }, done: { ...board.done }, visits: [...board.visits], log: [...board.log] };
  const week = meta.week + 1;
  const pf = programProfiles(state).get(meta.userProgramId)!;
  let s = r.considering.find(x => x.p === meta.userProgramId);
  const note = (text: string, delta = 0) => next.log.push({ week, recruitId: r.id, text, delta: round1(delta) });
  const done = () => ({ patch: { recruits: [r], boards: [{ ...next, log: next.log.slice(-LOG_MAX) }] } as LeaguePatch });

  if (action.type === 'add') {
    if (s) return { error: 'He is already on your board.' };
    if (r.committedTo) return { error: 'He has already committed.' };
    if (pf.board >= BOARD_MAX) return { error: `Your board is full (${BOARD_MAX}). Take someone off first.` };
    if (!join(pf, r, fit(pf, r), rngFor(meta.seed, meta.season, week, `add:${r.id}`))) return { error: 'He already has 12 programs he likes better than yours.' };
    note('Added to your board');
    return done();
  }
  if (!s) return { error: 'He is not on your board.' };
  if (action.type === 'remove') {
    if (r.committedTo === meta.userProgramId) return { error: 'He is committed to you.' };
    r.considering = r.considering.filter(x => x !== s);
    next.visits = next.visits.filter(id => id !== r.id);
    return done();
  }
  if (r.committedTo && r.committedTo !== meta.userProgramId && !s.o && action.type !== 'offer' && action.type !== 'scout') return { error: 'He has committed elsewhere. Offer him first if you want to turn him.' };
  const cost = COST[action.type];
  if (next.points < cost) return { error: `That costs ${cost} points and you have ${next.points} left this week.` };
  const used = next.done[r.id] ?? '';
  const at = s.i;
  const fitNow = fit(pf, r, s.n ?? 0);
  s = s as Suitor;
  switch (action.type) {
    case 'scout': {
      const level = next.scouted[r.id] ?? 0;
      if (level >= 3) return { error: 'Your staff has nothing more to learn about him.' };
      next.scouted[r.id] = level + 1;
      note(['Film review', 'In-person evaluation', 'Full evaluation'][level]);
      break;
    }
    case 'contact':
      if (used.includes('c')) return { error: 'You have already contacted him this week.' };
      gain(s, contactGain(s.i), fitNow); next.done[r.id] = used + 'c'; note('Contact', s.i - at);
      break;
    case 'offer':
      if (s.o) return { error: 'He already has your offer.' };
      s.o = 1; gain(s, OFFER_GAIN, fitNow); next.done[r.id] = used + 'o'; note('Offer', s.i - at);
      break;
    case 'visit': {
      if (r.committedTo === meta.userProgramId) return { error: 'He is committed to you. Visits are for prospects you are still chasing.' };
      if (s.v) return { error: 'He has already visited.' };
      if (next.visits.includes(r.id)) return { error: 'His visit is already set.' };
      if (!homeGameThisWeek(state)) return { error: 'Visits need a home game this week.' };
      if (next.visits.length >= VISITS_PER_GAME) return { error: `You can host ${VISITS_PER_GAME} visits a game.` };
      next.visits.push(r.id); note('Visit set for this week\u2019s home game');
      break;
    }
    case 'pitch': {
      if (used.includes('p')) return { error: 'You have already made your pitch to him this week.' };
      const k = PRIORITY_KEYS.indexOf(action.priority ?? 'prestige');
      if (k < 0) return { error: 'Choose what to pitch.' };
      const weight = r.priorities[k];
      gain(s, pitchGain(weight, priorityScores(pf, r, s.n ?? 0)[k]), fitNow); next.done[r.id] = used + 'p';
      note(`Pitch (${PRIORITY_LABEL[PRIORITY_KEYS[k]]}): ${weight >= 24 ? 'it matters a lot to him' : weight >= 15 ? 'it matters to him' : 'he does not care much about that'}`, s.i - at);
      break;
    }
    case 'nil': {
      const amount = Math.round(action.amount ?? 0);
      if (amount <= (s.n ?? 0)) return { error: 'An NIL offer can only go up.' };
      const left = pf.nilLeft + (s.n ?? 0);
      if (amount > left) return { error: `You have $${Math.max(0, left)}K of NIL money left for this class.` };
      const scoreOf = (n: number) => Math.min(100, (100 * n) / NIL_MARKET[r.stars]);
      gain(s, nilGain(r.priorities[3], scoreOf(amount) - scoreOf(s.n ?? 0)), fit(pf, r, amount)); s.n = amount; next.done[r.id] = used + 'n'; note(`NIL offer of $${amount}K`, s.i - at);
      break;
    }
  }
  next.points -= cost;
  return done();
}

/** "Auto-recruit this week": spend what is left of the week's points the way a CPU program would. */
export function autoRecruit(state: LeagueState): LeaguePatch {
  if (!recruitingIsOpen(state)) return {};
  const { meta } = state;
  const week = meta.week + 1;
  const rng = rngFor(meta.seed, meta.season, week, 'auto');
  const pool = state.recruits.map(copy);
  const pf = programProfiles(state).get(meta.userProgramId)!;
  const board = userBoard(state);
  const done = { ...board.done };
  const added = refill(pf, pool, rng);
  const home = homeGameThisWeek(state);
  const spend = workBoard(pf, pool, board.points, week, home ? { home: true, won: true, opponent: '' } : undefined, rng, new Set(),
    { visitsNow: false, done, visits: board.visits, knows: r => (board.scouted[r.id] ? SCOUT_LEVELS[board.scouted[r.id]].priorities : rng() < 0.6 ? 6 : 0) });
  const events = [...added.map(r => ({ week, recruitId: r.id, text: 'Added to your board', delta: 0 })), ...spend.events];
  return { recruits: changedRows(state.recruits, pool), boards: [{ ...board, points: spend.points, done, visits: spend.visits, log: [...board.log, ...events].slice(-LOG_MAX) }] };
}

/** What the coach's staff knows about a prospect at a scouting level: ranges that hold his true numbers, and his top priorities. */
export function scoutingView(seed: number, r: Recruit, level: number): { overall: [number, number] | null; potential: [number, number] | null; priorities: { key: RecruitPriority; weight: number }[] } {
  const L = SCOUT_LEVELS[clamp(level, 0, 3)];
  if (level <= 0) return { overall: null, potential: null, priorities: [] };
  const rng = rngFor(seed, 0, level, `scout:${r.id}`);
  // The range is as wide as the level allows and sits somewhere around the truth, not centred on it.
  const range = (truth: number, half: number): [number, number] => { const lo = Math.round(truth - half * 2 * rng()); return [Math.max(20, lo), Math.min(99, lo + half * 2)]; };
  const order = r.priorities.map((weight, k) => ({ key: PRIORITY_KEYS[k], weight })).sort((a, b) => b.weight - a.weight);
  return { overall: range(r.overall, L.overall), potential: range(r.potential, L.potential), priorities: order.slice(0, L.priorities) };
}

/** Switch the staff's weekly auto-recruiting on or off. */
export const setAutoRecruit = (state: LeagueState, on: boolean): LeaguePatch => ({ boards: [{ ...userBoard(state), auto: on }] });

export interface BoardRow {
  recruit: Recruit;
  mine: Suitor;
  /** The coach's place among the programs after him, 1 for the leader. */
  place: number;
  of: number;
  /** The program ahead of everyone else (the coach's own id if he leads). */
  leaderId: string;
  scoutLevel: number;
  visitSet: boolean;
  /** The latest thing that happened with him. */
  last: BoardEvent | null;
  /** Why he is worth a look this week, most pressing first. */
  flags: string[];
  /** 'board' for a prospect still deciding, 'mine' for one committed to the coach, 'elsewhere' for one committed to another program. */
  group: 'board' | 'mine' | 'elsewhere';
}

export interface BoardView {
  board: RecruitingBoard;
  rows: BoardRow[];
  /** Committed to the coach, best first. */
  commits: BoardRow[];
  /** Committed elsewhere but still listening to the coach. */
  elsewhere: BoardRow[];
  nilLeft: number;
  /** Commitments the program can still take. */
  room: number;
  homeGame: boolean;
  open: boolean;
  /** Recruiting points the staff gets each week. */
  weekly: number;
}

/** Everything the recruiting page shows about the coach's board. */
export function boardView(state: LeagueState): BoardView {
  const me = state.meta.userProgramId;
  const board = userBoard(state);
  const pf = programProfiles(state).get(me)!;
  const homeGame = !!homeGameThisWeek(state);
  const latest = new Map<string, BoardEvent>();
  for (const e of board.log) latest.set(e.recruitId, e);
  const rows: BoardRow[] = [], commits: BoardRow[] = [], elsewhere: BoardRow[] = [];
  for (const r of state.recruits) {
    const mine = r.considering.find(s => s.p === me);
    if (!mine) continue;
    const order = [...r.considering].sort((a, b) => b.i - a.i || a.p.localeCompare(b.p));
    const place = order.indexOf(mine) + 1;
    const last = latest.get(r.id) ?? null;
    const flags: string[] = [];
    const base = { recruit: r, mine, place, of: order.length, scoutLevel: board.scouted[r.id] ?? 0, visitSet: board.visits.includes(r.id), last, flags };
    if (r.committedTo === me) {
      // The closest program that could still turn him.
      const rival = order.find(s => s !== mine && s.o);
      if (rival && rival.i >= mine.i - FLIP_RANGE) flags.push('At risk');
      commits.push({ ...base, leaderId: rival?.p ?? me, group: 'mine' });
    } else if (r.committedTo) {
      elsewhere.push({ ...base, leaderId: r.committedTo, group: 'elsewhere' });
    } else {
      if (place === 1 && mine.o) flags.push('You lead');
      // An offer matters most where the coach is already in the race.
      if (!mine.o && place <= 3) flags.push('No offer yet');
      if (last && last.delta < 0) flags.push('Slipping');
      if (homeGame && !mine.v && mine.i >= 35 && !board.visits.includes(r.id)) flags.push('Can visit');
      if (!(board.done[r.id] ?? '').length && !board.visits.includes(r.id)) flags.push('Not worked this week');
      rows.push({ ...base, leaderId: order[0].p, group: 'board' });
    }
  }
  rows.sort((a, b) => b.mine.i - a.mine.i || a.recruit.rank - b.recruit.rank);
  commits.sort((a, b) => a.recruit.rank - b.recruit.rank);
  elsewhere.sort((a, b) => b.mine.i - a.mine.i);
  return { board, rows, commits, elsewhere, nilLeft: pf.nilLeft, room: pf.room, homeGame, open: recruitingIsOpen(state), weekly: pf.points };
}
