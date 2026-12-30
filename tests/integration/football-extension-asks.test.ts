/**
 * Extension asks (Tyler 12/8): a back-to-back Championship MVP + league MVP rookie QB could be extended for $32M at
 * most, and any player could be extended for 70% of an OVR-only market value — far under his re-signing ask.
 * Now: awards raise both asks the same way (accoladePremium), the extension ask sits above the re-signing price, and
 * extendPlayer refuses a salary under 90% of the ask.
 */
import { describe, it, expect } from 'vitest';
import { accoladePremium, askCeiling, estimateSalary } from '@/lib/engine/salary';
import { computeExtensionAskingSalary } from '@/lib/engine/store';
import type { Player, Team } from '@/types';

const team = { record: { wins: 13, losses: 4, ties: 0 }, salaryCap: 300 } as unknown as Team;
function qb(overrides: Partial<Player> = {}): Player {
  return {
    id: 'qb1', firstName: 'Rookie', lastName: 'Star', position: 'QB', age: 24, potential: 88,
    ratings: { overall: 82 }, mood: 85, contract: { salary: 9, yearsLeft: 2 }, awards: [],
    ...overrides,
  } as unknown as Player;
}
const mvpAwards = [
  { award: 'MVP', season: 2027 },
  { award: 'Championship MVP', season: 2026 },
  { award: 'Championship MVP', season: 2027 },
  { award: 'All-League 1st Team', season: 2027 },
];

describe('accolade premium', () => {
  it('stacks recent hardware up to +40%', () => {
    expect(accoladePremium(mvpAwards, 2027)).toBeCloseTo(1.4);
    expect(accoladePremium([{ award: 'All-League 2nd Team', season: 2027 }], 2027)).toBeCloseTo(1.04);
  });
  it('ignores awards more than two seasons old, and leagues being created', () => {
    expect(accoladePremium([{ award: 'MVP', season: 2020 }], 2027)).toBe(1);
    expect(accoladePremium(mvpAwards, undefined)).toBe(1);
  });
});

describe('extension ask', () => {
  it('pays an MVP rookie QB like a top-of-market QB, not $32M', () => {
    const plain = computeExtensionAskingSalary(qb(), team, 1, 2027).salary;
    const mvp = computeExtensionAskingSalary(qb({ awards: mvpAwards }), team, 1, 2027).salary;
    // An 82 OVR, 24-year-old QB already asks near the top of the market (12/30 re-calibration: the 10th-highest-paid
    // QB makes $52M), so the awards can only add what is left under the ceiling.
    expect(mvp).toBeGreaterThan(plain);
    expect(mvp).toBeGreaterThanOrEqual(50);
    expect(mvp).toBeLessThanOrEqual(askCeiling('QB') * 1.1);
  });
  it('is never below his plain market value', () => {
    const p = qb();
    const market = estimateSalary(p.ratings.overall, p.position, p.age, p.potential, 1);
    expect(computeExtensionAskingSalary(p, team, 1, 2027).salary).toBeGreaterThanOrEqual(market);
  });
});

describe('accolade floor', () => {
  it('an MVP QB with a modest rating still asks near the top of the QB market', () => {
    const modest = qb({ ratings: { overall: 70 } as Player['ratings'], potential: 74, awards: mvpAwards });
    expect(computeExtensionAskingSalary(modest, team, 1, 2027).salary).toBeGreaterThanOrEqual(askCeiling('QB') * 0.85);
  });
});
