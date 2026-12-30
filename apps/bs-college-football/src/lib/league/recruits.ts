/**
 * Each year's high school class (docs/college/NEXT-BUILD.md step 14).
 *
 * A class is generated at the start of a season and signs after it. How good a
 * prospect really is stays hidden: the public sees stars and a national rank,
 * both set from a noisy read of him, so a five-star can bust and a three-star
 * can be a find.
 *
 * Pure and seeded: the same league seed and season give the same class.
 */
import { generateRatings, generateHeight, generateWeight } from '@bs/sport-football/players/ratings';
import { rollPotential } from '@bs/sport-football/players/playerCore';
import type { PlayerRatings, Position } from '@bs/sport-football/types';
import { POSITIONS } from '@bs/sport-football/types';
import namePool from '../data/names.json';
import { createIdMinter } from './ids';
import { gaussian, rngFor, withRandom, type Rng } from './random';
import { CLASS_ADJ, programTalent, squeezeRatings } from './talent';
import { squeezeTop } from './tuning';
import { PRIORITY_KEYS, ROSTER_QUOTA, type CollegePlayer, type Program, type Recruit, type RecruitPriority } from './types';

/** Prospects per program in a class: a little more than programs sign, so some go unsigned. */
export const RECRUITS_PER_PROGRAM = 23.2;
/** Share of a class given each star rating, best first. The rest are two-stars. */
export const STAR_SHARES: [5 | 4 | 3, number][] = [[5, 0.01], [4, 0.115], [3, 0.475]];
/** How far the public read of a prospect can be off, in rating points (one standard deviation). */
const SCOUTING_NOISE = 2.6;
/** Spread of freshman talent around the level of the program a prospect is "meant" for. */
const TALENT_SPREAD = 4.4;
/** Kickers and punters are ranked well below their rating, as in real recruiting. */
const SPECIALIST_PENALTY = 6;

const FIRST_NAMES = namePool.first.split(',');
const LAST_NAMES = namePool.last.split(',');
const STATES = namePool.states as [string, number][];
const STATE_TOTAL = STATES.reduce((n, s) => n + s[1], 0);
/** The size of the name pool, for the spec's floor (1,500 first names, 5,000 last names). */
export const NAME_POOL = { first: FIRST_NAMES.length, last: LAST_NAMES.length };

/** Names are listed most common first. Skewing the draw toward the front keeps common names common. */
const commonFirst = (rng: Rng, names: string[], skew: number) => names[Math.floor(names.length * Math.pow(rng(), skew))];

function homeState(rng: Rng): string {
  let r = rng() * STATE_TOTAL;
  for (const [state, weight] of STATES) { if ((r -= weight) < 0) return state; }
  return STATES[0][0];
}

/** What a prospect cares about: six weights that sum to 100. Blue-chips lean toward the pros and money, the rest toward playing and staying close. */
function priorities(rng: Rng, blueChip: boolean): number[] {
  const tilt: Record<RecruitPriority, number> = blueChip
    ? { playingTime: 0.9, proximity: 0.8, prestige: 1.25, nil: 1.3, coachStability: 0.9, proPipeline: 1.4 }
    : { playingTime: 1.3, proximity: 1.25, prestige: 0.95, nil: 0.9, coachStability: 1.05, proPipeline: 0.8 };
  const raw = PRIORITY_KEYS.map(k => (0.25 + Math.pow(rng(), 1.6) * 1.75) * tilt[k]);
  const total = raw.reduce((a, b) => a + b, 0);
  const out = raw.map(v => Math.round((v / total) * 100));
  // Rounding can leave the sum a point or two off 100: put the difference on the largest.
  out[out.indexOf(Math.max(...out))] += 100 - out.reduce((a, b) => a + b, 0);
  return out;
}

/**
 * Two things make the players on the field better than the class they came from. About one prospect in eight never
 * signs, and they are the weakest ones. And the transfer portal moves good backups to programs where they start. This
 * lowers the whole class by enough to cancel both, so the league's starters stay where they were.
 */
const UNSIGNED_OFFSET = -1.2;
/** Average program prestige when a league starts. */
const PRESTIGE_BASELINE = 55.45;
/** Extra talent for a prospect at the very top of the class: this much for one ten points above a 70 level. (tune) */
const ELITE_LIFT = 1.2;

/**
 * A recruit's full ratings, rebuilt from the league's seed and his id. Called
 * when the class is generated (to learn his overall) and again when he signs,
 * and gives the same ratings both times.
 */
export function recruitRatings(seed: number, season: number, recruit: Pick<Recruit, 'id' | 'position' | 'talent'>): PlayerRatings {
  return squeezeRatings(withRandom(rngFor(seed, season, 0, `recruit:${recruit.id}`), () => generateRatings(recruit.position, recruit.talent)), recruit.position);
}

/**
 * The class that plays its high school senior year during `season`.
 *
 * Talent is spread the way the league's programs are: each program "accounts
 * for" about 23 prospects at the level its freshmen play at, so the class as a
 * whole is as good as the players it will replace. Who lands where is decided
 * by recruiting, not here.
 */
export function generateRecruitClass(
  seed: number, season: number, programs: Pick<Program, 'prestige'>[], players: Pick<CollegePlayer, 'firstName' | 'lastName'>[], nextId: number,
): { recruits: Recruit[]; nextId: number } {
  const rng = rngFor(seed, season, 0, 'recruits');
  const ids = createIdMinter(nextId);
  const size = Math.round(programs.length * RECRUITS_PER_PROGRAM);

  // One talent level per prospect: every program's level about 23 times over, then a few more at random.
  const levels: number[] = [];
  const perProgram = Math.floor(RECRUITS_PER_PROGRAM);
  // Prestige follows results and its league average creeps up over the years. High school talent does not get better
  // because programs did, so every level is taken as if the average were still where the league started.
  const drift = programs.reduce((n, p) => n + p.prestige, 0) / programs.length - PRESTIGE_BASELINE;
  // The best prospects get a little extra. The best programs lose the most to the draft and to the portal, and without
  // this their starters settle more than two points under where the real rosters start them.
  const level = (prestige: number) => { const base = programTalent(prestige - drift); return base + ELITE_LIFT * Math.max(0, base - 70) / 10; };
  for (const p of programs) for (let i = 0; i < perProgram; i++) levels.push(level(p.prestige));
  while (levels.length < size) levels.push(level(programs[Math.floor(rng() * programs.length)].prestige));

  // Positions in the proportions a roster is built in.
  const quotaTotal = POSITIONS.reduce((n, pos) => n + ROSTER_QUOTA[pos], 0);
  const positions: Position[] = [];
  for (const pos of POSITIONS) for (let i = Math.round((size * ROSTER_QUOTA[pos]) / quotaTotal); i > 0; i--) positions.push(pos);
  while (positions.length < size) positions.push(POSITIONS[Math.floor(rng() * POSITIONS.length)]);
  for (let i = positions.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [positions[i], positions[j]] = [positions[j], positions[i]]; }

  // No prospect shares a full name with anyone in the league or in his class.
  const taken = new Set(players.map(p => `${p.firstName} ${p.lastName}`));
  const drafts = levels.map((level, i) => {
    const position = positions[i];
    let firstName = '', lastName = '';
    for (let tries = 0; tries < 40; tries++) {
      firstName = commonFirst(rng, FIRST_NAMES, 2); lastName = commonFirst(rng, LAST_NAMES, 1.7);
      if (!taken.has(`${firstName} ${lastName}`)) break;
    }
    taken.add(`${firstName} ${lastName}`);
    const id = ids.next();
    const talent = Math.round((level + CLASS_ADJ.FR + UNSIGNED_OFFSET + gaussian(rng, 0, TALENT_SPREAD)) * 10) / 10;
    const overall = recruitRatings(seed, season, { id, position, talent }).overall;
    // The shared generators draw from Math.random; lend them this class's rng.
    const rolled = withRandom(rng, () => ({ potential: rollPotential(overall, 18), height: generateHeight(position), weight: generateWeight(position) }));
    rolled.potential = Math.max(overall, squeezeTop(rolled.potential));
    const read = overall * 0.55 + rolled.potential * 0.45 + gaussian(rng, 0, SCOUTING_NOISE) - (position === 'K' || position === 'P' ? SPECIALIST_PENALTY : 0);
    return { id, firstName, lastName, position, homeState: homeState(rng), ...rolled, talent, overall, read };
  });

  // Public rank and stars come from the noisy read, never from the true numbers.
  const order = drafts.map((_, i) => i).sort((a, b) => drafts[b].read - drafts[a].read);
  const cuts: [number, 2 | 3 | 4 | 5][] = [];
  let share = 0;
  for (const [stars, s] of STAR_SHARES) { share += s; cuts.push([Math.round(size * share), stars]); }
  const positionCount = new Map<Position, number>();
  const recruits: Recruit[] = order.map((index, place) => {
    const { read: _read, ...d } = drafts[index];
    void _read;
    const stars = cuts.find(([upTo]) => place < upTo)?.[1] ?? 2;
    const positionRank = (positionCount.get(d.position) ?? 0) + 1;
    positionCount.set(d.position, positionRank);
    return { ...d, stars, rank: place + 1, positionRank, priorities: priorities(rng, stars >= 4), considering: [], committedTo: null, decides: 2 + Math.floor(rng() * 11) };
  });
  return { recruits, nextId: ids.counter };
}
