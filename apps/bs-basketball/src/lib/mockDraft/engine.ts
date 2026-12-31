/**
 * The mock draft itself: how a team that is not the visitor picks, and a
 * replay that rebuilds a whole draft from a few numbers.
 *
 * A mock is fully described by (seed, the visitor's team, the visitor's picks):
 * the seed fixes the lottery drawing and every other team's choices, so a link
 * carrying those values reproduces the same draft for anyone who opens it.
 * Pure, relative imports only.
 */

import { seededRandom } from './lottery';
import type { NeedLevel, NeedLevels, Pos } from './needs';
import type { OwnedPick } from './picks2027';

export interface Prospect {
  /** Stable id used in share links. Never reuse or renumber. */
  id: number;
  /** Place on the consensus board, 1 = best. */
  rank: number;
  name: string;
  pos: Pos;
  pos2: Pos | null;
  /** School or club. */
  team: string;
  /** "NCAA", or the league a professional plays in. */
  league: string;
  /** "Freshman" to "Senior"; null for a professional. */
  classYear: string | null;
  /** Age in years on the day the data was researched. */
  age: number | null;
  /** Listed height, as 6-7. */
  height: string;
  weight: number | null;
  /** Hometown or home country. */
  from: string | null;
  /** This season's line, as "11 G: 15.8 pts, 7.8 reb". */
  stats: string | null;
  /** Injury or eligibility note a reader should know, if any. */
  status: string | null;
  note: string;
}

export interface Selection {
  pick: number;
  round: 1 | 2;
  owner: string;
  original: string;
  prospectId: number;
  byUser: boolean;
}

const NO_NEEDS: Record<Pos, NeedLevel> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };

/** How many board places one level of need is worth at a pick: little at the top, more as the draft goes on. */
function needWeight(pick: number): number {
  return 0.25 + pick * 0.07;
}

/** How far down the board a team will look at a pick. */
function reachWindow(pick: number): number {
  return 4 + Math.floor(pick / 5);
}

function needAt(needs: Record<Pos, NeedLevel>, p: Prospect): number {
  return Math.max(needs[p.pos], p.pos2 ? needs[p.pos2] * 0.6 : 0);
}

export interface PickContext {
  pick: number;
  /** Still on the board, best first. */
  available: readonly Prospect[];
  needs: Record<Pos, NeedLevel> | undefined;
  /** Positions this team has already drafted in this mock. */
  drafted: readonly Pos[];
  /** Seed of the mock. */
  seed: number;
  /** 0 turns the random part off (the house mock on the hub); 1 is the simulator. */
  noise?: number;
}

/** The players a team would consider at a pick, the one it would take first. */
export function rankCandidates(ctx: PickContext): Prospect[] {
  const { pick, available, drafted, seed } = ctx;
  const needs = ctx.needs ?? NO_NEEDS;
  const noise = ctx.noise ?? 1;
  // One generator per pick, so the visitor's choices never shift anyone else's luck.
  const rand = seededRandom((seed ^ Math.imul(pick, 0x9e3779b1)) >>> 0);
  const spread = (0.5 + pick * 0.08) * noise;
  return available
    .slice(0, reachWindow(pick))
    .map(p => {
      const repeat = drafted.filter(pos => pos === p.pos).length;
      return { p, score: p.rank - needAt(needs, p) * needWeight(pick) + repeat * 3 + (rand() * 2 - 1) * spread };
    })
    .sort((a, b) => a.score - b.score || a.p.rank - b.p.rank)
    .map(c => c.p);
}

/** The choice a team makes on its own: best player available, tilted toward need. */
export function teamPick(ctx: PickContext): Prospect {
  return rankCandidates(ctx)[0];
}

export interface MockSetup {
  /** All 60 picks with their owners, in order. */
  order: readonly OwnedPick[];
  /** The board, best first. */
  prospects: readonly Prospect[];
  needs: NeedLevels;
}

export interface MockRun {
  selections: Selection[];
  /** The visitor's pick that is waiting, or null when the draft is over. */
  onClock: OwnedPick | null;
  /** Still on the board, best first. */
  available: Prospect[];
  complete: boolean;
}

/**
 * Rebuild a draft from its description. Every other team picks for itself; the
 * visitor's team takes the next id from `userPicks` at each of its slots, and
 * the replay stops at the first slot without one.
 */
export function replayDraft(setup: MockSetup, seed: number, userTeam: string | null, userPicks: readonly number[], noise = 1): MockRun {
  const available = [...setup.prospects].sort((a, b) => a.rank - b.rank);
  const selections: Selection[] = [];
  const drafted = new Map<string, Pos[]>();
  let used = 0;
  for (const slot of setup.order) {
    if (available.length === 0) break;
    const byUser = slot.owner === userTeam;
    let choice: Prospect | undefined;
    if (byUser) {
      const id = userPicks[used];
      choice = id == null ? undefined : available.find(p => p.id === id);
      if (!choice) return { selections, onClock: slot, available, complete: false };
      used++;
    } else {
      choice = teamPick({ pick: slot.pick, available, needs: setup.needs[slot.owner], drafted: drafted.get(slot.owner) ?? [], seed, noise });
    }
    available.splice(available.indexOf(choice), 1);
    drafted.set(slot.owner, [...(drafted.get(slot.owner) ?? []), choice.pos]);
    selections.push({ pick: slot.pick, round: slot.round, owner: slot.owner, original: slot.original, prospectId: choice.id, byUser });
  }
  return { selections, onClock: null, available, complete: true };
}

export interface PickGrade {
  letter: string;
  /** Positive = value, negative = reach. */
  score: number;
}

const GRADE_STEPS: [number, string][] = [
  [1.6, 'A+'],
  [0.8, 'A'],
  [0.25, 'A-'],
  [-0.25, 'B+'],
  [-0.8, 'B'],
  [-1.5, 'C+'],
  [-2.4, 'C'],
];

export function letterFor(score: number): string {
  for (const [min, letter] of GRADE_STEPS) if (score >= min) return letter;
  return 'D';
}

/**
 * Grade a pick against the board: taking a player later than his rank is value,
 * earlier is a reach, and the same gap matters less the later the pick. A pick
 * at a position of need earns a little extra.
 */
export function gradePick(pick: number, rank: number, need: NeedLevel): PickGrade {
  const tolerance = Math.max(2, pick * 0.18);
  const score = (pick - rank) / tolerance + (need >= 2 ? 0.3 : 0);
  return { letter: letterFor(score), score };
}

export function gradeDraft(grades: readonly PickGrade[]): PickGrade | null {
  if (grades.length === 0) return null;
  const score = grades.reduce((s, g) => s + g.score, 0) / grades.length;
  return { letter: letterFor(score), score };
}

// ── Share links ──────────────────────────────────────────────────────────────

export interface MockShare {
  team: string;
  seed: number;
  picks: number[];
}

export function encodeShare(share: MockShare): string {
  const q = new URLSearchParams({ team: share.team.toLowerCase(), seed: String(share.seed) });
  if (share.picks.length) q.set('p', share.picks.join('-'));
  return q.toString();
}

export function decodeShare(search: string, teams: readonly string[]): MockShare | null {
  const q = new URLSearchParams(search);
  const team = (q.get('team') ?? '').toUpperCase();
  // No seed means no draft: ?team=lal alone only preselects the team.
  const rawSeed = q.get('seed') ?? '';
  if (!/^\d{1,10}$/.test(rawSeed)) return null;
  const seed = Number(rawSeed);
  if (!teams.includes(team) || seed > 0xffffffff) return null;
  const picks = (q.get('p') ?? '')
    .split('-')
    .map(Number)
    .filter(n => Number.isInteger(n) && n > 0)
    .slice(0, 12);
  return { team, seed, picks };
}
