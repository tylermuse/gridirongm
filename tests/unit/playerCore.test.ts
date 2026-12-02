/**
 * generatePlayerCore is the league-neutral player generator in
 * @bs/sport-football (BS College Football's starting point). BS Football's
 * own generatePlayer is covered by the seeded snapshot in simSnapshot.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generatePlayerCore, rollPersonality, rollPotential } from '@bs/sport-football/players/playerCore';
import { resetUsedNames } from '@bs/sport-football/players/names';
import { recalculateOvr } from '@bs/sport-football/players/ratings';
import { POSITIONS, deriveSubPosition } from '@bs/sport-football/types';
import type { SimPlayer } from '@bs/sport-football/types';

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const build = (seed: number) => {
  resetUsedNames();
  vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
  return POSITIONS.flatMap(pos => [50, 65, 80].map(mean => generatePlayerCore(pos, mean, { age: 19, experience: 0 })));
};
beforeEach(() => resetUsedNames());
afterEach(() => vi.restoreAllMocks());

describe('generatePlayerCore', () => {
  it('makes a complete player with no league data on him', () => {
    for (const p of build(7)) {
      expect(p.firstName && p.lastName).toBeTruthy();
      expect(p.age).toBe(19);
      expect(p.ratings.overall).toBe(recalculateOvr(p.ratings, p.position));
      expect(p.potential).toBeGreaterThanOrEqual(20);
      expect(p.potential).toBeLessThanOrEqual(99);
      expect(p.subPosition).toBe(deriveSubPosition(p));
      expect(p.height).toMatch(/^\d'\d{1,2}"$/);
      for (const key of ['id', 'teamId', 'contract', 'draftYear', 'college', 'stats']) expect(p).not.toHaveProperty(key);
    }
  });

  it('gives the sim everything it reads once the app adds an id and a team', () => {
    const [core] = build(7);
    const player: SimPlayer = { ...core, id: 'p1', teamId: 't1', injury: null };
    expect(player.ratings.overall).toBeGreaterThan(0);
  });

  it('is repeatable under a seeded Math.random', () => {
    expect(build(42)).toEqual(build(42));
    expect(build(42)).not.toEqual(build(43));
  });

  it('keeps potential near OVR for a young player and rolls a known personality', () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(3));
    const potentials = Array.from({ length: 200 }, () => rollPotential(60, 19));
    const mean = potentials.reduce((a, b) => a + b, 0) / potentials.length;
    expect(mean).toBeGreaterThan(66);
    expect(mean).toBeLessThan(74);
    const traits = new Set(Array.from({ length: 200 }, () => rollPersonality()));
    expect([...traits].sort()).toEqual(['clutch', 'irrational_confidence', 'pressure_fold', 'steady']);
  });
});
