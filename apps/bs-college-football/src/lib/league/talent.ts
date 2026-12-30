/** How good a program's players are, by prestige and class year. Shared by league creation and recruit generation. */
import { POSITION_WEIGHTS, recalculateOvr } from '@bs/sport-football/players/ratings';
import type { PlayerRatings, Position } from '@bs/sport-football/types';
import { squeezeTop } from './tuning';
import type { ClassYear } from './types';

/**
 * Talent a program gives an average junior, from its prestige (25 to 95).
 * Tuned on the real rosters so the ten best programs average about 73 OVR
 * across their starting 22, the ten weakest about 56 and the league about 64
 * (the spread the Phase 0 spike and the RuleSet calibration measured scoring
 * on). tests/college/league.test.ts holds the bands. Real rosters keep the
 * best 85 of about 110, which lifts weak programs a little; the low end here
 * allows for that.
 */
export function programTalent(prestige: number): number {
  const q = Math.max(0, Math.min(1, (prestige - 25) / 70));
  return 52.5 + 28.8 * Math.pow(q, 0.875);
}
/** A freshman is well short of his program's level and a senior is past it. */
export const CLASS_ADJ: Record<ClassYear, number> = { FR: -7, SO: -3, JR: 0, SR: 3, GR: 4 };

const SHIFT_KEYS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'] as const;

/** A player's ratings with every skill his position uses moved by `delta`, and his overall worked out again. */
export function shiftRatings(ratings: PlayerRatings, position: Position, delta: number): PlayerRatings {
  const next = { ...ratings } as unknown as Record<string, number>;
  const weights = POSITION_WEIGHTS[position] as Record<string, number>;
  for (const key of SHIFT_KEYS) if ((weights[key] ?? 0) > 0 || key === 'stamina') next[key] = Math.max(20, Math.min(99, next[key] + delta));
  next.overall = recalculateOvr(next as unknown as PlayerRatings, position);
  return next as unknown as PlayerRatings;
}

/** Ratings as they stand once the top of the scale is squeezed (tuning.ts): unchanged at or under the knee. */
export function squeezeRatings(ratings: PlayerRatings, position: Position): PlayerRatings {
  const target = squeezeTop(ratings.overall);
  let out = ratings;
  // Skills are capped and weighted, so one step is not always enough to reach the target.
  for (let step = ratings.overall - target; out.overall > target && step < 40; step++) out = shiftRatings(ratings, position, -step);
  return out;
}
