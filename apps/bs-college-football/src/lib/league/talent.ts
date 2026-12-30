/** How good a program's players are, by prestige and class year. Shared by league creation and recruit generation. */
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
