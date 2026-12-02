/**
 * How a football player is made: rating weights by position, the OVR formula,
 * rating / body / combine generation and the small random helpers they share.
 *
 * Moved here unchanged from src/lib/engine/playerGen.ts (which re-exports the
 * public names). BS Football's generatePlayer and BS College Football's
 * generatePlayerCore are both built from these pieces. Everything draws from
 * Math.random(), in the order written, so do not reorder calls inside a
 * function: BS Football's seeded snapshot (tests/unit/simSnapshot.test.ts)
 * holds the sequence.
 */
import type { PlayerRatings, Position } from '../types';

/** Rating weights per position — higher weight = more important for that position. */
export const POSITION_WEIGHTS: Record<Position, Partial<Record<keyof PlayerRatings, number>>> = {
  QB:  { throwing: 3, awareness: 2, speed: 1, agility: 1 },
  RB:  { carrying: 3, speed: 2, agility: 2, strength: 1 },
  WR:  { catching: 3, speed: 2, agility: 1 },
  TE:  { catching: 2, blocking: 2, strength: 1, speed: 1 },
  OL:  { blocking: 3, strength: 3, awareness: 1 },
  DL:  { passRush: 3, strength: 2, tackling: 1, speed: 1 },
  LB:  { tackling: 3, coverage: 1, speed: 1, awareness: 1 },
  CB:  { coverage: 3, speed: 2, agility: 1 },
  S:   { coverage: 2, tackling: 2, speed: 1, awareness: 1 },
  K:   { kicking: 4, awareness: 1 },
  P:   { kicking: 4, awareness: 1 },
};

export function clamp(val: number, min = 20, max = 99): number {
  return Math.round(Math.max(min, Math.min(max, val)));
}

export const ALL_RATING_KEYS: (keyof Omit<PlayerRatings, 'overall'>)[] = [
  'speed', 'strength', 'agility', 'awareness', 'stamina',
  'throwing', 'catching', 'carrying', 'blocking',
  'tackling', 'coverage', 'passRush', 'kicking',
];

/** Recalculate OVR from individual ratings using position-specific weights. */
export function recalculateOvr(ratings: PlayerRatings, position: Position): number {
  const weights = POSITION_WEIGHTS[position] ?? {};
  const weightedSum = ALL_RATING_KEYS.reduce((sum, key) => {
    const w = (weights[key] ?? 0) || 0.2;
    return sum + ratings[key] * w;
  }, 0);
  const totalWeight = ALL_RATING_KEYS.reduce((sum, key) => sum + ((weights[key] ?? 0) || 0.2), 0);
  return clamp(Math.round(weightedSum / totalWeight));
}

// Height/weight ranges by position (inches, lbs)
const POSITION_BODY: Record<Position, { heightMin: number; heightMax: number; weightMin: number; weightMax: number }> = {
  QB:  { heightMin: 72, heightMax: 77, weightMin: 210, weightMax: 240 },
  RB:  { heightMin: 68, heightMax: 73, weightMin: 195, weightMax: 230 },
  WR:  { heightMin: 69, heightMax: 76, weightMin: 175, weightMax: 215 },
  TE:  { heightMin: 74, heightMax: 78, weightMin: 235, weightMax: 265 },
  OL:  { heightMin: 74, heightMax: 78, weightMin: 295, weightMax: 340 },
  DL:  { heightMin: 73, heightMax: 78, weightMin: 270, weightMax: 320 },
  LB:  { heightMin: 72, heightMax: 76, weightMin: 225, weightMax: 260 },
  CB:  { heightMin: 69, heightMax: 74, weightMin: 180, weightMax: 205 },
  S:   { heightMin: 70, heightMax: 75, weightMin: 195, weightMax: 220 },
  K:   { heightMin: 69, heightMax: 74, weightMin: 180, weightMax: 210 },
  P:   { heightMin: 71, heightMax: 76, weightMin: 200, weightMax: 230 },
};

export function generateHeight(position: Position): string {
  const { heightMin, heightMax } = POSITION_BODY[position];
  const inches = heightMin + Math.floor(Math.random() * (heightMax - heightMin + 1));
  const feet = Math.floor(inches / 12);
  const rem = inches % 12;
  return `${feet}'${rem}"`;
}

export function generateWeight(position: Position): number {
  const { weightMin, weightMax } = POSITION_BODY[position];
  return weightMin + Math.floor(Math.random() * (weightMax - weightMin + 1));
}

export function gaussian(mean: number, stdDev: number): number {
  const u1 = Math.random();
  const u2 = Math.random();
  return mean + stdDev * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Position multipliers for bench press (big guys press more)
const BENCH_POS_MULT: Record<Position, number> = {
  OL: 1.4, DL: 1.35, TE: 1.15, LB: 1.1, RB: 1.0, S: 0.9,
  QB: 0.8, WR: 0.7, CB: 0.7, K: 0.6, P: 0.65,
};

/**
 * Generate NFL Combine-style measurables from a player's ratings.
 * These are permanent (set once at player creation, never change).
 */
export function generateCombineStats(
  position: Position,
  ratings: { speed: number; strength: number; agility: number },
  seed = 0,
): { fortyYard: number; benchPress: number; verticalJump: number } {
  // Deterministic-ish noise from seed
  const noise1 = ((seed * 9301 + 49297) % 233280) / 233280 - 0.5; // -0.5 to 0.5
  const noise2 = ((seed * 7919 + 12347) % 233280) / 233280 - 0.5;
  const noise3 = ((seed * 6271 + 54321) % 233280) / 233280 - 0.5;

  // 40-yard dash: speed 99→4.28, speed 60→4.72, speed 30→5.10
  // Linear interpolation with agility factor and noise
  const speedFactor = (ratings.speed - 30) / 69; // 0 to 1
  const rawForty = 5.10 - speedFactor * 0.82; // 5.10 to 4.28
  const agilityAdj = (ratings.agility - 60) * 0.001; // small agility bonus
  const fortyYard = Math.round((rawForty - agilityAdj + noise1 * 0.06) * 100) / 100;

  // Bench press (225 lb reps): strength-based, position-adjusted
  const strengthFactor = (ratings.strength - 20) / 79; // 0 to 1
  const rawBench = 8 + strengthFactor * 22; // 8 to 30 reps
  const posMult = BENCH_POS_MULT[position] ?? 1.0;
  const benchPress = Math.max(1, Math.round(rawBench * posMult + noise2 * 4));

  // Vertical jump (inches): speed + agility blend
  const jumpFactor = ((ratings.speed * 0.6 + ratings.agility * 0.4) - 30) / 69;
  const rawVert = 28 + jumpFactor * 14; // 28 to 42 inches
  const verticalJump = Math.round((rawVert + noise3 * 3) * 10) / 10;

  return {
    fortyYard: Math.max(4.2, Math.min(5.4, fortyYard)),
    benchPress,
    verticalJump: Math.max(24, Math.min(46, verticalJump)),
  };
}

/** Generates position-appropriate ratings for a player of a given talent tier. */
export function generateRatings(position: Position, talentMean: number): PlayerRatings {
  const weights = POSITION_WEIGHTS[position];
  const ratings: Record<string, number> = {};

  const allKeys: (keyof PlayerRatings)[] = [
    'speed', 'strength', 'agility', 'awareness', 'stamina',
    'throwing', 'catching', 'carrying', 'blocking',
    'tackling', 'coverage', 'passRush', 'kicking',
  ];

  for (const key of allKeys) {
    const weight = (weights[key] ?? 0);
    if (weight >= 2) {
      ratings[key] = clamp(gaussian(talentMean, 8));
    } else if (weight === 1) {
      ratings[key] = clamp(gaussian(talentMean - 10, 10));
    } else {
      ratings[key] = clamp(gaussian(35, 12));
    }
  }

  ratings.stamina = clamp(gaussian(talentMean + 5, 8));

  const weightedSum = allKeys.reduce((sum, key) => {
    const w = (weights[key] ?? 0);
    return sum + ratings[key] * (w || 0.2);
  }, 0);
  const totalWeight = allKeys.reduce((sum, key) => sum + ((weights[key] ?? 0) || 0.2), 0);
  ratings.overall = clamp(Math.round(weightedSum / totalWeight));

  return ratings as unknown as PlayerRatings;
}

/** Age distribution: most players are 23-30. */
export function randomAge(experience: number): number {
  return 22 + experience;
}

export function generateDisciplineRating(personality?: string): number {
  let base = 65 + Math.floor(Math.random() * 25); // 65-89
  if (personality === 'pressure_fold') base -= 8;
  if (personality === 'irrational_confidence') base -= 5;
  if (personality === 'clutch') base += 5;
  return Math.max(30, Math.min(99, base));
}
