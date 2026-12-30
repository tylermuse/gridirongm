/**
 * Signing day (docs/college/NEXT-BUILD.md step 16).
 *
 * Until now every commitment has been soft. On signing day each prospect
 * signs: most with the school they were committed to, some after a last-day
 * flip, and the undecided with whichever program that offered is ahead. The
 * prospects nobody signed go to programs with a hole at their position, and
 * walk-ons fill whatever is still short. Signed recruits become freshmen with
 * the same ids; the class is then gone.
 *
 * Pure and seeded.
 */
import { backfillTeamSubPositions, POSITIONS, type Position } from '@bs/sport-football/types';
import { freshmanFromRecruit, generateFreshman } from './createLeague';
import { createIdMinter } from './ids';
import { gaussian, type Rng } from './random';
import { fit, programProfiles, reach } from './recruiting';
import { recruitRatings } from './recruits';
import { DRESSED_QUOTA, ROSTER_QUOTA, type ClassRow, type CollegePlayer, type LeagueState, type Recruit, type SigningDay, type SigningNote } from './types';

/**
 * A class's score is its signees' values, best first, each counting for less than the one before
 * (a bell curve this wide), so a small class of great players is not buried under a big average one.
 */
const CLASS_WEIGHT_WIDTH = 7;
/** Signing-day nerves: how much a prospect's feelings can move on the day. */
const NERVES = 4;
/** What being committed is worth to the school that holds him when he signs. */
const COMMIT_EDGE = 9;
const NOTES_MAX = 60;

/** What one signee is worth to a class, by national rank: the top of the class counts for far more than the middle. */
export const prospectValue = (rank: number, classSize: number) => 100 * Math.pow(1 - (rank - 1) / classSize, 3);

/** Rank classes from who is in them. `picks` is each program's prospects (signed, or committed so far). */
export function rankClasses(picks: Map<string, Recruit[]>, programIds: string[], classSize: number): ClassRow[] {
  const rows = programIds.map(programId => {
    const mine = picks.get(programId) ?? [];
    const values = mine.map(r => prospectValue(r.rank, classSize)).sort((a, b) => b - a).map((v, i) => v * Math.exp(-(i * i) / (2 * CLASS_WEIGHT_WIDTH * CLASS_WEIGHT_WIDTH)));
    const stars: ClassRow['stars'] = [0, 0, 0, 0];
    for (const r of mine) stars[5 - r.stars]++;
    return { programId, rank: 0, score: Math.round(values.reduce((a, b) => a + b, 0) * 10) / 10, size: mine.length, stars };
  });
  rows.sort((a, b) => b.score - a.score || a.programId.localeCompare(b.programId));
  rows.forEach((row, i) => { row.rank = i + 1; });
  return rows;
}

/** Class rankings as they stand during the season, from commitments. */
export function classRankingsSoFar(state: LeagueState): ClassRow[] {
  const picks = new Map<string, Recruit[]>();
  for (const r of state.recruits) if (r.committedTo) picks.set(r.committedTo, [...(picks.get(r.committedTo) ?? []), r]);
  return rankClasses(picks, state.programs.map(p => p.id), state.recruits.length);
}

export interface SigningResult {
  /** The new freshmen: signed recruits, then walk-ons. */
  players: CollegePlayer[];
  /** Every recruit row goes: the class is over. */
  deleteRecruits: string[];
  summary: SigningDay;
  nextId: number;
}

export function signingDay(state: LeagueState, rng: Rng): SigningResult {
  const { meta } = state;
  const me = meta.userProgramId;
  const classSize = state.recruits.length;
  const profiles = programProfiles(state);

  // Real room, now that everyone who is leaving has left.
  const roster = new Map<string, CollegePlayer[]>(state.programs.map(p => [p.id, []]));
  for (const p of state.players) if (p.teamId) roster.get(p.teamId)?.push(p);
  const room = new Map<string, number>(), have = new Map<string, Record<Position, number>>();
  // Spots a program still has to fill to reach its quota at every position.
  const holes = new Map<string, number>();
  for (const program of state.programs) {
    const mine = roster.get(program.id)!;
    room.set(program.id, meta.rosterLimit - mine.length);
    const count = Object.fromEntries(POSITIONS.map(pos => [pos, 0])) as Record<Position, number>;
    for (const p of mine) count[p.position]++;
    have.set(program.id, count);
    holes.set(program.id, POSITIONS.reduce((n, pos) => n + Math.max(0, ROSTER_QUOTA[pos] - count[pos]), 0));
  }
  /** The fewest a program can carry at a position: enough to dress, and no more than two short of its quota. */
  const floorAt = (pos: Position) => Math.max(DRESSED_QUOTA[pos], ROSTER_QUOTA[pos] - 2);
  /** Spots a program must still fill to field a team. */
  const mustFill = (programId: string) => { const at = have.get(programId)!; return POSITIONS.reduce((n, pos) => n + Math.max(0, floorAt(pos) - at[pos]), 0); };
  /**
   * Whether a program can sign a prospect at a position. It never spends a spot it needs to field a team. Beyond that
   * it can always fill a hole, and it goes over its quota only with room to spare: beyond all its holes for a new
   * signing, or simply room for a prospect it is committed to (it keeps its word and lives with the imbalance).
   */
  const canTake = (programId: string, position: Position, over = 1, committed = false) => {
    const left = room.get(programId) ?? 0, at = have.get(programId)![position];
    if (left <= 0 || left - 1 < mustFill(programId) - (at < floorAt(position) ? 1 : 0)) return false;
    if (at < ROSTER_QUOTA[position]) return true;
    return at < ROSTER_QUOTA[position] + over && (committed || left > holes.get(programId)!);
  };

  const picks = new Map<string, Recruit[]>();
  const notes: SigningNote[] = [];
  let flips = 0;
  const sign = (r: Recruit, programId: string) => {
    room.set(programId, room.get(programId)! - 1);
    if (have.get(programId)![r.position] < ROSTER_QUOTA[r.position]) holes.set(programId, holes.get(programId)! - 1);
    have.get(programId)![r.position]++;
    picks.set(programId, [...(picks.get(programId) ?? []), r]);
  };
  const note = (r: Recruit, to: string, extra: Partial<SigningNote>) => {
    const yours = to === me || r.considering.some(s => s.p === me) || extra.from === me;
    notes.push({ name: `${r.firstName} ${r.lastName}`, position: r.position, stars: r.stars, rank: r.rank, to, ...extra, ...(yours ? { yours } : {}) });
  };

  // 1. Everyone with an offer signs. Each prospect's mind is made up first (in rank order, so the day is the same every time),
  //    then programs keep their word before they take anyone new: commitments that fill a hole, then the other commitments,
  //    then the undecided, best first.
  const minds = [...state.recruits].sort((a, b) => a.rank - b.rank).map(r => ({
    r,
    offers: r.considering.filter(s => s.o)
      .map(s => ({ s, score: s.i + gaussian(rng, 0, NERVES) + (s.p === r.committedTo ? COMMIT_EDGE : 0) }))
      .sort((a, b) => b.score - a.score || a.s.p.localeCompare(b.s.p)),
  }));
  const done = new Set<string>();
  const unsigned: Recruit[] = [];
  const settle = (r: Recruit, offers: (typeof minds)[number]['offers'], choice: (typeof minds)[number]['offers'][number]) => {
    done.add(r.id);
    sign(r, choice.s.p);
    const to = choice.s.p;
    if (r.committedTo && r.committedTo !== to) { flips++; note(r, to, { from: r.committedTo }); }
    else if (!r.committedTo) note(r, to, { over: offers.find(o => o !== choice)?.s.p });
    else if (r.flippedFrom) note(r, to, { from: r.flippedFrom });
    else if (to === me || r.stars === 5) note(r, to, {});
  };
  for (const { r, offers } of minds) {
    const first = offers[0];
    if (r.committedTo && first?.s.p === r.committedTo && have.get(first.s.p)![r.position] < ROSTER_QUOTA[r.position] && canTake(first.s.p, r.position)) settle(r, offers, first);
  }
  // A program always finds a place for a blue-chip who picks it on the day; then the other commitments; then everyone else.
  const passes: ((r: Recruit) => boolean)[] = [r => !r.committedTo && r.stars >= 4, r => !!r.committedTo, () => true];
  for (const inPass of passes) {
    for (const { r, offers } of minds) {
      if (done.has(r.id) || !inPass(r)) continue;
      // The school he is committed to makes room for him at his position if it possibly can.
      const choice = offers.find(o => canTake(o.s.p, r.position, o.s.p === r.committedTo ? 3 : 1, o.s.p === r.committedTo));
      if (choice) settle(r, offers, choice); else { done.add(r.id); unsigned.push(r); }
    }
  }
  unsigned.sort((a, b) => a.rank - b.rank);

  // 2. The rest go where there is a hole at their position, to a program at their level, liking the ones already on their list.
  for (const r of unsigned) {
    const q = (r.rank - 1) / classSize;
    let best: string | null = null, bestScore = -Infinity;
    for (const pf of profiles.values()) {
      if (!canTake(pf.id, r.position, 0)) continue;
      const listed = r.considering.find(s => s.p === pf.id);
      const score = fit(pf, r) * (0.4 + 0.6 * reach(pf, q)) + (listed ? listed.i * 0.5 : 0) + 30 * (1 - pf.pct) * reach(pf, q) + gaussian(rng, 0, 8);
      if (score > bestScore) { bestScore = score; best = pf.id; }
    }
    if (!best) continue;
    sign(r, best);
    if (r.stars >= 4 || best === me) note(r, best, {});
  }

  // 3. The signees become freshmen, and walk-ons fill what is still short.
  const ids = createIdMinter(meta.nextId);
  const players: CollegePlayer[] = [];
  let signed = 0, walkOns = 0;
  for (const program of state.programs) {
    const mine = roster.get(program.id)!;
    const arrivals = (picks.get(program.id) ?? []).map(r => freshmanFromRecruit(rng, program.id, r, recruitRatings(meta.seed, meta.season, r)));
    signed += arrivals.length;
    const taken = new Set([...mine, ...arrivals].map(p => `${p.firstName} ${p.lastName}`));
    let left = room.get(program.id)!;
    const at = have.get(program.id)!;
    // What it must have to field a team first, then up to its quota everywhere.
    for (const target of [floorAt, (pos: Position) => ROSTER_QUOTA[pos]]) {
      for (const position of POSITIONS) {
        for (; at[position] < target(position) && left > 0; at[position]++, left--) {
          arrivals.push(generateFreshman(rng, ids, program, position, taken, true));
          walkOns++;
        }
      }
    }
    // Sub-positions are split within the whole roster, so label the newcomers alongside the players already there.
    const whole = [...mine.map(p => ({ ...p })), ...arrivals];
    backfillTeamSubPositions(whole);
    players.push(...whole.slice(mine.length));
  }

  // The day's news: everything about the coach's own recruiting, then the biggest names, biggest last.
  const kept = [...notes.filter(n => n.yours), ...notes.filter(n => !n.yours).sort((a, b) => a.rank - b.rank)].slice(0, NOTES_MAX).sort((a, b) => b.rank - a.rank);
  const classes = rankClasses(picks, state.programs.map(p => p.id), classSize);
  return { players, deleteRecruits: state.recruits.map(r => r.id), nextId: ids.counter, summary: { season: meta.season, classes, notes: kept, signed, walkOns, flips } };
}
