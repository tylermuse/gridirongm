/**
 * Coaches (docs/college/NEXT-BUILD.md step 19).
 *
 * Every program has a head coach, two coordinators and seven position coaches.
 * A league made from the real coaches file (lib/data/coaches.json) starts with
 * the real head coach at every program and his real assistants where they are
 * known; everyone else, and every later hire, has a generated name. Ratings
 * are always generated. The player is the general manager of his program, not
 * its head coach: his program has a head coach like every other, and only he
 * can replace him.
 *
 *  - Teaching: a player's position coach, his coordinator and the head coach
 *    nudge how much he improves each offseason.
 *  - Recruiting: the head coach and coordinators set how many recruiting points
 *    the program gets a week, and a head coach who has been there a while makes
 *    a program look steady to prospects.
 *  - The carousel runs with departures: head coaches who miss the school's
 *    expectations three years running are fired, old ones retire, schools hire
 *    winning coaches from smaller programs and coordinators from bigger ones,
 *    and a school with an opening may offer the player its job.
 *  - The player is fired after three seasons well under expectations, and must
 *    take a job at a smaller program.
 */
import { FIRST_NAMES, LAST_NAMES } from '@bs/sport-football/players/names';
import { defaultRetention } from './nil';
import { gaussian, pick, rngFor, type Rng } from './random';
import type { Coach, CoachMove, CoachState, CollegePlayer, LeagueMeta, LeaguePatch, LeagueState, Program, StaffRole } from './types';
import type { Position } from '@bs/sport-football/types';

export const STAFF_ROLES: StaffRole[] = ['HC', 'OC', 'DC', 'QB', 'RB', 'WR', 'OL', 'DL', 'LB', 'DB'];
export const ROLE_LABEL: Record<StaffRole, string> = {
  HC: 'Head coach', OC: 'Offensive coordinator', DC: 'Defensive coordinator', QB: 'Quarterbacks', RB: 'Running backs',
  WR: 'Receivers and tight ends', OL: 'Offensive line', DL: 'Defensive line', LB: 'Linebackers', DB: 'Defensive backs',
};
/** Which position coach and coordinator work with each position. Kickers and punters answer to the head coach. */
const GROUP: Record<Position, [StaffRole | null, StaffRole | null]> = {
  QB: ['QB', 'OC'], RB: ['RB', 'OC'], WR: ['WR', 'OC'], TE: ['WR', 'OC'], OL: ['OL', 'OC'],
  DL: ['DL', 'DC'], LB: ['LB', 'DC'], CB: ['DB', 'DC'], S: ['DB', 'DC'], K: [null, null], P: [null, null],
};

/** Seasons well under expectations before a head coach is fired. */
export const FIRE_AFTER = 3;
/** "Well under": this many wins short of what the school expects over a 12-game season. (tune) */
export const WELL_UNDER = 2.5;
/** Staff changes the coach may make himself each winter. */
export const HIRES_PER_WINTER = 2;
export const OFFERS_MAX = 3;
const MOVES_MAX = 60;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The share of its games a school expects to win, from its prestige. */
export const expectedPct = (prestige: number) => clamp(0.5 + (prestige - 55) * 0.011, 0.2, 0.85);
/** Wins a school expects from a 12-game season. */
export const expectedWins = (prestige: number) => Math.round(expectedPct(prestige) * 12 * 10) / 10;
/** How far a record is over (+) or under (-) expectations, in wins over 12 games. */
export const overUnder = (prestige: number, wins: number, losses: number) => (wins + losses ? (wins / (wins + losses) - expectedPct(prestige)) * 12 : 0);

function newCoach(rng: Rng, prestige: number, since: number, lift = 0): Coach {
  const level = 50 + (prestige - 55) * 0.25 + lift;
  return {
    name: `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`, age: 32 + Math.floor(rng() * 30),
    dev: Math.round(clamp(gaussian(rng, level, 11), 20, 95)), rec: Math.round(clamp(gaussian(rng, level, 11), 20, 95)), since,
  };
}

/** One program's real staff: its head coach with his record at the school, and assistants by role. */
export interface RealStaff extends Partial<Record<Exclude<StaffRole, 'HC'>, string>> {
  HC?: {
    name: string;
    /** His first season at the school. */
    since: number;
    /** His record there before the file's season. */
    wins: number; losses: number;
    /** His last seasons there, oldest first, as [wins, losses]. */
    recent?: [number, number][];
    age?: number;
  };
}
/** The real coaches file, built by scripts/college/build-college-coaches.mjs. */
export interface CoachesFile { season: number; source: string; programs: Record<string, RealStaff> }

/**
 * A whole new staff, as a league starts with. Tenures are spread so not everyone is in year one.
 * With `real`, coaches who are known take their real names: the head coach also gets his real tenure,
 * record and age, and his seat is as warm as his last seasons at the school make it. Ratings stay generated,
 * and a staff draws the same random numbers with or without real names.
 */
export function generateStaff(seed: number, program: Pick<Program, 'id' | 'prestige'>, season: number, withHead: boolean, real?: RealStaff | null): Program['staff'] {
  const rng = rngFor(seed, 0, 0, `staff:${program.id}`);
  const staff: NonNullable<Program['staff']> = {};
  for (const role of STAFF_ROLES) {
    const coach = newCoach(rng, program.prestige, season - Math.floor(rng() * 8), role === 'HC' ? 2 : 0);
    // Some head coaches start the league already under pressure, and a few are near the end.
    const seat = rng(), late = rng();
    if (role === 'HC') {
      coach.age = Math.max(coach.age, 38) + (late < 0.15 ? 6 : 0); coach.under = seat < 0.12 ? 2 : seat < 0.35 ? 1 : 0;
      const hc = real?.HC;
      if (hc?.name) {
        coach.name = hc.name;
        coach.since = Math.min(season, hc.since);
        coach.wins = hc.wins; coach.losses = hc.losses;
        const tenure = season - coach.since;
        // A known age is his; otherwise keep the rolled one, but old enough to have been there that long.
        coach.age = hc.age ?? Math.max(coach.age, 34 + tenure);
        // Bad seasons in a row, as the carousel counts them. Never more than two: nobody starts a league already fired.
        let under = 0;
        for (const [w, l] of hc.recent ?? []) { const diff = overUnder(program.prestige, w, l); under = diff <= -WELL_UNDER ? under + 1 : diff >= 0 ? 0 : under; }
        coach.under = Math.min(FIRE_AFTER - 1, under);
      }
    } else if (real?.[role]) coach.name = real[role]!;
    if (role !== 'HC' || withHead) staff[role] = coach;
  }
  return staff;
}

const firstSeason = (state: Pick<LeagueState, 'meta' | 'history'>) => state.meta.season - state.history.filter(h => h.season < state.meta.season).length;
/** A program's staff. Leagues made before coaches existed get theirs worked out the same way every time. */
export const staffOf = (state: Pick<LeagueState, 'meta' | 'history'>, program: Program): NonNullable<Program['staff']> => {
  const staff = program.staff ?? generateStaff(state.meta.seed, program, firstSeason(state), true)!;
  // Leagues from when the player was his own head coach have none at his program: it gets one, the same every time.
  return staff.HC ? staff : { ...staff, HC: generateStaff(state.meta.seed, program, firstSeason(state), true)!.HC };
};
/**
 * For a league from when the player was his own head coach: the head coach his program should have, to be saved.
 * The real one if he has never changed schools, with the seasons played since added to his record. Null when there is nothing to do.
 */
export function fillHeadCoach(state: LeagueState, file?: CoachesFile | null): LeaguePatch | null {
  const program = state.programs.find(p => p.id === state.meta.userProgramId);
  if (!program?.staff || program.staff.HC) return null;
  const first = firstSeason(state);
  const real = coachOf(state).jobs.length ? null : file?.programs[program.id];
  const hc = generateStaff(state.meta.seed, program, first, true, real)!.HC!;
  let wins = hc.wins ?? 0, losses = hc.losses ?? 0;
  for (const h of state.history) { const r = h.records[program.id]; if (r && h.season >= Math.max(first, coachOf(state).since)) { wins += r[0]; losses += r[1]; } }
  return { programs: [{ ...program, staff: { ...program.staff, HC: { ...hc, age: hc.age + Math.max(0, state.meta.season - first), wins, losses, under: 0 } } }] };
}
/** The player's own job, as general manager. He starts as if he had been there three years, so he is not judged as a new hire. */
export const coachOf = (state: Pick<LeagueState, 'meta' | 'history'>): CoachState => state.meta.coach ?? { since: firstSeason(state) - 3, under: 0, offers: [], hires: 0, jobs: [] };

/** 0 to 100: how good a staff is at teaching a position. 50 is ordinary. */
export function teachingScore(staff: NonNullable<Program['staff']>, position: Position): number {
  const [group, side] = GROUP[position];
  const head = staff.HC?.dev ?? 50;
  if (!group || !side) return head;
  return 0.6 * (staff[group]?.dev ?? 50) + 0.25 * (staff[side]?.dev ?? 50) + 0.15 * head;
}
/** Extra OVR for a player this offseason from his coaches: -1, 0 or +1. A very good staff adds about a third of a point a year. */
export function coachingBonus(rng: Rng, score: number): number {
  const edge = (clamp(score, 0, 100) - 50) / 50 * 0.6;
  const roll = rng();
  return edge > 0 && roll < edge ? 1 : edge < 0 && roll < -edge ? -1 : 0;
}
/** 0 to 100: how good a staff is on the recruiting trail. Without a head coach, the coordinators carry it. */
export function recruitingScore(staff: NonNullable<Program['staff']>): number {
  const oc = staff.OC?.rec ?? 50, dc = staff.DC?.rec ?? 50;
  return staff.HC ? 0.5 * staff.HC.rec + 0.25 * oc + 0.25 * dc : 0.5 * oc + 0.5 * dc;
}
/** Recruiting points a week: 120 with an ordinary staff, from 100 to 140. */
export const weeklyPoints = (staff: NonNullable<Program['staff']>) => Math.round(clamp(120 + (recruitingScore(staff) - 50) * 0.5, 100, 140) / 5) * 5;
/** Seasons the head coach has been in the job, as prospects see it. */
export const tenureOf = (state: Pick<LeagueState, 'meta' | 'history'>, program: Program): number => {
  const since = staffOf(state, program).HC?.since ?? state.meta.season;
  return Math.max(0, state.meta.season - since);
};
/** True in the offseason for a program whose head coach was hired this winter. */
export const newHeadCoach = (state: Pick<LeagueState, 'meta' | 'history'>, program: Program): boolean => {
  const since = staffOf(state, program).HC?.since ?? 0;
  return since > state.meta.season;
};

interface Opening { program: Program; out: Coach | null; why: CoachMove['why'] }

/**
 * The coaching carousel, run with departures. `records` is this season's [wins, losses] by program.
 * Returns every program with its new staff, the player's job, and the news.
 */
export function runCarousel(state: LeagueState, records: Record<string, [number, number]>, rng: Rng): { programs: Program[]; coach: CoachState; moves: CoachMove[] } {
  const { meta } = state;
  const season = meta.season, me = meta.userProgramId;
  const staffs = new Map(state.programs.map(p => [p.id, { ...staffOf(state, p) }]));
  const byId = new Map(state.programs.map(p => [p.id, p]));
  const diffOf = (p: Program) => { const [w, l] = records[p.id] ?? [0, 0]; return overUnder(p.prestige, w, l); };
  const moves: CoachMove[] = [];
  const openings: Opening[] = [];

  // A year older; head coaches are judged; some go.
  for (const program of state.programs) {
    const staff = staffs.get(program.id)!;
    for (const role of STAFF_ROLES) {
      const c = staff[role];
      if (!c) continue;
      const older: Coach = { ...c, age: c.age + 1 };
      staff[role] = older;
      if (role === 'HC') {
        const [w, l] = records[program.id] ?? [0, 0], diff = diffOf(program);
        older.wins = (c.wins ?? 0) + w; older.losses = (c.losses ?? 0) + l;
        older.under = diff <= -WELL_UNDER ? (c.under ?? 0) + 1 : diff >= 0 ? 0 : c.under ?? 0;
        // The player's head coach stays until the player replaces him. (No random numbers are drawn for him.)
        if (program.id === me) continue;
        const retire = older.age >= 64 && rng() < (older.age - 62) * 0.06;
        const fired = older.under >= FIRE_AFTER || (older.under === FIRE_AFTER - 1 && season - c.since >= 2 && rng() < 0.3);
        if (fired || retire) { openings.push({ program, out: older, why: fired ? 'fired' : 'retired' }); delete staff.HC; }
      } else if ((older.age >= 66 && rng() < 0.25) || rng() < 0.06) {
        // Assistants come and go quietly.
        staff[role] = newCoach(rng, program.prestige, season + 1);
      }
    }
  }

  // The player's own job.
  const mine = byId.get(me)!;
  const before = coachOf(state);
  const myDiff = diffOf(mine);
  const under = myDiff <= -WELL_UNDER ? before.under + 1 : myDiff >= 0 ? 0 : before.under;
  const fired = under >= FIRE_AFTER && season - before.since + 1 >= FIRE_AFTER;
  const offers: string[] = [];
  // What a school thinks of a sitting head coach: his program's standing, plus how he did against what was asked of him.
  const standing = (p: Program, diff: number) => p.prestige + 4 * diff;
  const myStanding = standing(mine, myDiff);

  // Fill openings from the top down. Hiring a sitting head coach opens his old job, further down.
  const done = new Set<string>();
  for (let guard = 0; openings.length && guard < 400; guard++) {
    openings.sort((a, b) => b.program.prestige - a.program.prestige || a.program.id.localeCompare(b.program.id));
    const { program, out, why } = openings.shift()!;
    if (done.has(program.id)) continue;
    done.add(program.id);
    const staff = staffs.get(program.id)!;
    let best: { score: number; coach: Coach; from?: string; role?: StaffRole } | null = null;
    const consider = (score: number, coach: Coach, from?: string, role?: StaffRole) => { const s = score + gaussian(rng, 0, 4); if (!best || s > best.score) best = { score: s, coach, from, role }; };
    for (const other of state.programs) {
      if (other.id === program.id || other.id === me || done.has(other.id)) continue;
      const theirs = staffs.get(other.id)!;
      // A winning head coach at a smaller program.
      if (theirs.HC && other.prestige <= program.prestige - 8 && diffOf(other) >= 2 && season - theirs.HC.since >= 2 && theirs.HC.age < 62) consider(standing(other, diffOf(other)) + (theirs.HC.dev + theirs.HC.rec) / 10, theirs.HC, other.id, 'HC');
      // A good coordinator at a program at least as big.
      if (other.prestige >= program.prestige - 5) for (const role of ['OC', 'DC'] as const) {
        const c = theirs[role];
        if (c && c.age < 58 && (c.dev + c.rec) / 2 >= 60) consider(0.55 * other.prestige + 0.45 * (c.dev + c.rec) / 2 + 12, c, other.id, role);
      }
    }
    // Someone from outside college football.
    consider(program.prestige - 4, newCoach(rng, program.prestige, season + 1, 2));
    const hire = best!;
    // The player is in the frame too: a school offers him the job if he stands as well as the man it would otherwise hire.
    // Only a school that is a step up asks, and only after a season better than his own school expected.
    if (!fired && myDiff >= 1 && program.prestige >= mine.prestige + 3 && myStanding + 6 >= hire.score && season - before.since >= 1 && program.id !== me) offers.push(program.id);
    if (hire.from && hire.role) {
      const theirs = staffs.get(hire.from)!;
      const old = byId.get(hire.from)!;
      if (hire.role === 'HC') { delete theirs.HC; openings.push({ program: old, out: hire.coach, why: 'left' }); }
      else theirs[hire.role] = newCoach(rng, old.prestige, season + 1);
    }
    staff.HC = { name: hire.coach.name, age: Math.max(hire.coach.age, 36), dev: hire.coach.dev, rec: hire.coach.rec, since: season + 1, under: 0 };
    const [w, l] = records[program.id] ?? [0, 0];
    moves.push({
      programId: program.id, out: out?.name ?? '', why, in: hire.coach.name, record: [w, l],
      ...(hire.from ? { from: hire.from, fromRole: hire.role } : {}),
    });
  }

  // A fired coach is always wanted somewhere smaller.
  if (fired) {
    const smaller = [...state.programs].filter(p => p.id !== me && p.prestige <= mine.prestige - 8).sort((a, b) => b.prestige - a.prestige || a.id.localeCompare(b.id));
    const pool = smaller.length >= OFFERS_MAX ? smaller : [...state.programs].filter(p => p.id !== me).sort((a, b) => a.prestige - b.prestige || a.id.localeCompare(b.id));
    const start = smaller.length >= OFFERS_MAX ? Math.min(pool.length - OFFERS_MAX, Math.floor(rng() * Math.min(12, pool.length - OFFERS_MAX + 1))) : 0;
    for (const p of pool.slice(start, start + OFFERS_MAX)) offers.push(p.id);
  }
  const ranked = [...new Set(offers)].sort((a, b) => byId.get(b)!.prestige - byId.get(a)!.prestige || a.localeCompare(b)).slice(0, OFFERS_MAX);
  const programs = state.programs.map(p => ({ ...p, staff: staffs.get(p.id)! }));
  moves.sort((a, b) => byId.get(b.programId)!.prestige - byId.get(a.programId)!.prestige);
  return { programs, coach: { ...before, under, fired: fired || undefined, offers: ranked, hires: 0 }, moves: moves.slice(0, MOVES_MAX) };
}

export const jobsAreOpen = (meta: LeagueMeta) => meta.phase === 'departures';

/** Three candidates for one of the player's coaching jobs, head coach included. The same three until he hires one. */
export function candidatesFor(state: LeagueState, role: StaffRole): Coach[] {
  const { meta } = state;
  const program = state.programs.find(p => p.id === meta.userProgramId)!;
  const rng = rngFor(meta.seed, meta.season, coachOf(state).hires, `candidates:${program.id}:${role}`);
  return [0, 1, 2].map(() => {
    const c = newCoach(rng, program.prestige, meta.season + 1, role === 'HC' ? 2 : 0);
    return role === 'HC' ? { ...c, age: Math.max(c.age, 38), under: 0, wins: 0, losses: 0 } : c;
  });
}

/** The player takes another school's general manager job. Both schools keep their head coaches. */
export function takeJob(state: LeagueState, programId: string): { patch: LeaguePatch } | { error: string } {
  const { meta } = state;
  const coach = coachOf(state);
  if (!jobsAreOpen(meta)) return { error: 'Jobs change hands in the winter, after departures and before the portal opens.' };
  if (!coach.offers.includes(programId)) return { error: 'That school has not offered you its job.' };
  const from = state.programs.find(p => p.id === meta.userProgramId)!, to = state.programs.find(p => p.id === programId)!;
  const newStaff = staffOf(state, to);
  let wins = 0, losses = 0;
  for (const h of state.history) if (h.season >= coach.since && h.season <= meta.season) { const r = h.records[from.id]; if (r) { wins += r[0]; losses += r[1]; } }
  const next: CoachState = {
    since: meta.season + 1, under: 0, offers: [], hires: 0,
    jobs: [...coach.jobs, { programId: from.id, from: Math.max(coach.since, firstSeason(state)), to: meta.season, wins, losses, ...(coach.fired ? { fired: true } : {}) }],
  };
  // `in` names the head coach he will work with: the school's own, or the one it hired this winter.
  const moves: CoachMove[] = [
    { programId: to.id, out: '', why: 'you', in: newStaff.HC?.name ?? '', from: from.id },
    ...(meta.carousel?.moves ?? []),
  ];
  const board = state.boards?.find(b => b.programId === from.id);
  const moved: LeagueMeta = { ...meta, userProgramId: to.id, coach: next, carousel: { season: meta.season, moves }, nilSplit: undefined };
  // His new players ask him for money now; his staff pays the best first.
  const after: LeagueState = { ...state, meta: moved };
  const cleared: CollegePlayer[] = state.players.filter(p => p.teamId === from.id && p.nil && !p.transfer).map(p => ({ ...p, nil: 0 }));
  const retained = defaultRetention(after, state.players.filter(p => p.teamId));
  return {
    patch: {
      meta: moved,
      programs: [{ ...from, staff: staffOf(state, from) }, { ...to, staff: newStaff }],
      players: [...cleared, ...retained],
      boards: [{ programId: to.id, auto: board?.auto ?? true, points: weeklyPoints(newStaff), scouted: {}, done: {}, visits: [], log: [] }],
    },
  };
}

/** The player replaces one of his coaches, the head coach included, with a candidate. */
export function hireAssistant(state: LeagueState, role: StaffRole, index: number): { patch: LeaguePatch } | { error: string } {
  const { meta } = state;
  const coach = coachOf(state);
  if (!jobsAreOpen(meta)) return { error: 'You can change your staff in the winter, after departures and before the portal opens.' };
  if (coach.hires >= HIRES_PER_WINTER) return { error: `You can make ${HIRES_PER_WINTER} staff changes a winter.` };
  const hire = candidatesFor(state, role)[index];
  if (!hire) return { error: 'No such candidate.' };
  const program = state.programs.find(p => p.id === meta.userProgramId)!;
  return { patch: { meta: { ...meta, coach: { ...coach, hires: coach.hires + 1 } }, programs: [{ ...program, staff: { ...staffOf(state, program), [role]: hire } }] } };
}

export interface StaffRow { role: StaffRole; label: string; coach: Coach }
export interface StaffView {
  /** Every coach, the head coach first. */
  rows: StaffRow[];
  since: number;
  /** Seasons the player has finished in his job as general manager. */
  seasons: number;
  record: [number, number];
  expects: number;
  /** Last finished season against expectations, in wins; null before the first. */
  last: number | null;
  /** 0 safe, 1 warm, 2 hot. */
  seat: number;
  fired: boolean;
  offers: { program: Program; expects: number }[];
  jobs: CoachState['jobs'];
  hiresLeft: number;
  open: boolean;
  points: number;
  teaching: number;
  moves: CoachMove[];
}

export function staffView(state: LeagueState): StaffView {
  const { meta } = state;
  const program = state.programs.find(p => p.id === meta.userProgramId)!;
  const coach = coachOf(state);
  const staff = staffOf(state, program);
  const mine = state.history.filter(h => h.season >= coach.since && h.records[program.id]);
  const record: [number, number] = [0, 0];
  for (const h of mine) { record[0] += h.records[program.id][0]; record[1] += h.records[program.id][1]; }
  const lastRow = mine.sort((a, b) => b.season - a.season)[0];
  const byId = new Map(state.programs.map(p => [p.id, p]));
  const rows = STAFF_ROLES.filter(role => staff[role]).map(role => ({ role, label: ROLE_LABEL[role], coach: staff[role]! }));
  return {
    rows, since: coach.since, seasons: mine.length, record, expects: expectedWins(program.prestige),
    last: lastRow ? Math.round(overUnder(program.prestige, ...lastRow.records[program.id]) * 10) / 10 : null,
    seat: Math.min(2, coach.under), fired: !!coach.fired && jobsAreOpen(meta),
    offers: jobsAreOpen(meta) ? coach.offers.map(id => byId.get(id)).filter((p): p is Program => !!p).map(p => ({ program: p, expects: expectedWins(p.prestige) })) : [],
    jobs: coach.jobs, hiresLeft: Math.max(0, HIRES_PER_WINTER - coach.hires), open: jobsAreOpen(meta),
    points: weeklyPoints(staff), teaching: Math.round(rows.filter(r => r.role !== 'HC').reduce((n, r) => n + r.coach.dev, 0) / Math.max(1, rows.filter(r => r.role !== 'HC').length)),
    // The player's own move is not a head coaching change.
    moves: (meta.carousel?.season === (meta.offseason?.season ?? meta.season) || meta.carousel?.season === meta.season - 1 ? meta.carousel.moves : []).filter(m => m.why !== 'you'),
  };
}
