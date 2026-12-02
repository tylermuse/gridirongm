/**
 * A seeded college-shaped league for balance tests: 138 programs, 85 generated
 * players each, strength spread like the Phase 0 spike (docs/college/SPIKE-RESULTS.md),
 * and the 49-man dressed roster the sim is meant to be handed (BUILD-SPEC decision 13).
 */
import { generatePlayerCore } from '@bs/sport-football/players/playerCore';
import { resetUsedNames } from '@bs/sport-football/players/names';
import type { Position, SimPlayer } from '@bs/sport-football/types';

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;
/** Replace Math.random with a seeded stream. Assigned directly, not through vi.spyOn: a spy records every call,
 *  and a calibration run makes tens of millions of them. Call unseed() in afterEach. */
export function seed(n: number): void {
  Math.random = seededRandom(n);
}
export function unseed(): void {
  Math.random = realRandom;
}

const ROSTER: [Position, number][] = [['QB', 5], ['RB', 6], ['WR', 11], ['TE', 5], ['OL', 15], ['DL', 12], ['LB', 10], ['CB', 10], ['S', 7], ['K', 2], ['P', 2]];
const DRESSED: Record<Position, number> = { QB: 2, RB: 4, WR: 7, TE: 3, OL: 8, DL: 8, LB: 6, CB: 5, S: 4, K: 1, P: 1 };
const STARTERS: Partial<Record<Position, number>> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2 };
const CLASS_SHARE = [0.30, 0.26, 0.23, 0.21];
const CLASS_ADJ = [-7, -3, 0, 3];
const TOP_MEAN = 80, BOTTOM_MEAN = 56, PROGRAMS = 138;

export interface Program {
  id: string;
  conference: number;
  /** 49 players, sorted by position then OVR. */
  dressed: SimPlayer[];
  depthChart: Record<string, string[]>;
  /** Mean OVR of the starting 22. */
  starterOvr: number;
}

function gaussian(mean: number, sd: number): number {
  const u = 1 - Math.random(); const v = Math.random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function shuffle<T>(xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function buildLeague(): Program[] {
  resetUsedNames();
  let nextId = 0;
  const strength = Array.from({ length: PROGRAMS }, (_, i) => Math.pow(1 - i / (PROGRAMS - 1), 1.3));
  const programs: Program[] = strength.map((q, i) => {
    const id = `prog-${i}`;
    const mean = BOTTOM_MEAN + (TOP_MEAN - BOTTOM_MEAN) * q;
    const all: SimPlayer[] = [];
    for (const [pos, count] of ROSTER) for (let n = 0; n < count; n++) {
      const r = Math.random();
      const cls = r < CLASS_SHARE[0] ? 0 : r < CLASS_SHARE[0] + CLASS_SHARE[1] ? 1 : r < 1 - CLASS_SHARE[3] ? 2 : 3;
      const core = generatePlayerCore(pos, mean + CLASS_ADJ[cls] + gaussian(0, 4), { age: 18 + cls, experience: 0 });
      all.push({ ...core, id: `p${(nextId++).toString(36)}`, teamId: id, injury: null });
    }
    const dressed: SimPlayer[] = []; const depthChart: Record<string, string[]> = {};
    let sum = 0, n = 0;
    for (const [pos] of ROSTER) {
      const group = all.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, DRESSED[pos]);
      dressed.push(...group); depthChart[pos] = group.map(p => p.id);
      for (const p of group.slice(0, STARTERS[pos] ?? 0)) { sum += p.ratings.overall; n++; }
    }
    return { id, conference: -1, dressed, depthChart, starterOvr: sum / n };
  });
  // 4 stronger conferences of 17 and 5 others of 14; membership follows strength with noise
  const ranked = programs.map((p, i) => ({ p, s: strength[i] + gaussian(0, 0.12) })).sort((a, b) => b.s - a.s).map(x => x.p);
  shuffle(ranked.slice(0, 68)).forEach((p, i) => { p.conference = Math.floor(i / 17); });
  shuffle(ranked.slice(68)).forEach((p, i) => { p.conference = 4 + Math.floor(i / 14); });
  return programs;
}

/** One week: [home, away] pairs. Weeks 1-4 pair anyone; later weeks pair within a conference. */
export function weekPairs(programs: Program[], week: number): [Program, Program][] {
  const pairs: [Program, Program][] = [];
  const pairUp = (group: Program[]): Program[] => {
    const s = shuffle(group);
    for (let i = 0; i + 1 < s.length; i += 2) pairs.push(Math.random() < 0.5 ? [s[i], s[i + 1]] : [s[i + 1], s[i]]);
    return s.length % 2 ? [s[s.length - 1]] : [];
  };
  if (week <= 4) pairUp(programs);
  else {
    const left: Program[] = [];
    for (let c = 0; c < 9; c++) left.push(...pairUp(programs.filter(p => p.conference === c)));
    pairUp(left);
  }
  return pairs;
}
