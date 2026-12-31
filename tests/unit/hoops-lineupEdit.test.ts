import { describe, it, expect } from 'vitest';
import {
  bestOrder, moveOnBench, projectedMinutes, sameOrder, spotLabel, startAt, takeBenchSpot, teamOrder, toLineup, type Order,
} from '../../apps/bs-basketball/src/lib/roster/lineupEdit';
import { resolveLineup } from '../../apps/bs-basketball/src/lib/lineup';
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const roster = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i}`, age: 26, ratings: { overall: 90 - i * 3 }, development: { potential: 80 }, sportData: { position: POS[i % 5] },
})) as unknown as BasketballPlayer[];
const team = (lineup?: Order) => ({
  id: 't', playerIds: roster.map(p => p.id), sportData: lineup ? { lineup: { ...lineup, backupsByPosition: {}, pace: 'fast' } } : {},
}) as unknown as BasketballTeam;
const base: Order = { starters: ['p0', 'p1', 'p2', 'p3', 'p4'], bench: ['p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11'] };
const everyone = (o: Order) => [...o.starters, ...o.bench].sort();

describe('lineup moves', () => {
  it('a bench player starts and the starter takes his bench spot', () => {
    const next = startAt(base, 'p7', 1);
    expect(next.starters).toEqual(['p0', 'p7', 'p2', 'p3', 'p4']);
    expect(next.bench.indexOf('p1')).toBe(2);
    expect(everyone(next)).toEqual(everyone(base));
  });

  it('two starters swap, and picking the man already there changes nothing', () => {
    expect(startAt(base, 'p4', 0).starters).toEqual(['p4', 'p1', 'p2', 'p3', 'p0']);
    expect(startAt(base, 'p0', 0)).toBe(base);
  });

  it('fills an empty slot from the bench', () => {
    const short = { starters: ['p0', '', 'p2', 'p3', 'p4'], bench: ['p5', 'p6'] };
    expect(startAt(short, 'p6', 1)).toEqual({ starters: ['p0', 'p6', 'p2', 'p3', 'p4'], bench: ['p5'] });
  });

  it('dropping on a bench player takes his spot, or swaps when the man dropped starts', () => {
    expect(takeBenchSpot(base, 'p9', 'p5').bench.slice(0, 3)).toEqual(['p9', 'p5', 'p6']);
    const swapped = takeBenchSpot(base, 'p2', 'p6');
    expect(swapped.starters[2]).toBe('p6');
    expect(swapped.bench[1]).toBe('p2');
  });

  it('moves one place on the bench and stops at the ends', () => {
    expect(moveOnBench(base, 'p6', -1).bench.slice(0, 2)).toEqual(['p6', 'p5']);
    expect(moveOnBench(base, 'p5', -1)).toBe(base);
    expect(moveOnBench(base, 'p11', 1)).toBe(base);
    expect(moveOnBench(base, 'p0', 1)).toBe(base);
  });

  it('what it saves is what the game reads back', () => {
    const next = moveOnBench(startAt(base, 'p11', 4), 'p6', 1);
    const saved = resolveLineup({ ...team(), sportData: { lineup: toLineup(next, team(base)) } } as unknown as BasketballTeam, roster);
    expect(saved.starters).toEqual(next.starters);
    expect(saved.bench).toEqual(next.bench);
    expect(saved.pace).toBe('fast');
  });
});

describe('reading a lineup', () => {
  it('includes players the saved lineup does not know about, at the end', () => {
    const o = teamOrder(team({ starters: base.starters, bench: ['p6', 'gone', 'p5'] }), roster);
    expect(o.bench).toEqual(['p6', 'p5', 'p7', 'p8', 'p9', 'p10', 'p11']);
  });

  it('labels spots and gives minutes to ten players', () => {
    expect(['p0', 'p4', 'p5', 'p9', 'p10'].map(id => spotLabel(base, id))).toEqual(['PG', 'C', '6th', '10th', 'Out']);
    const min = projectedMinutes(base, roster);
    expect([...min.values()].filter(m => m > 0)).toHaveLength(10);
    expect(Math.abs([...min.values()].reduce((a, b) => a + b, 0) - 240)).toBeLessThanOrEqual(5);
  });
});

describe('best lineup', () => {
  it('leaves out players who cannot play and puts them last', () => {
    const o = bestOrder(roster, id => id === 'p0');
    expect(o.starters).not.toContain('p0');
    expect(o.bench.at(-1)).toBe('p0');
    expect(everyone(o)).toEqual(everyone(base));
    expect(sameOrder(o, bestOrder(roster, id => id === 'p0'))).toBe(true);
  });

  it('still names five when fewer than five can play', () => {
    expect(bestOrder(roster.slice(0, 6), () => true).starters.filter(Boolean)).toHaveLength(5);
  });
});
