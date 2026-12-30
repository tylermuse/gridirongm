/**
 * Position-appropriate asks (Tyler 12/30): Joey Porter Jr., a starting corner (65 OVR, 25), asked for $6M at
 * re-signing. The salary curves assumed a starter is a 75 OVR; in the NFL roster file the 32nd-best corner is a 65.
 * The curves are now calibrated by rank at each position (see MARKET_CURVE in salary.ts): the rating of the
 * Nth-best player is priced near what the Nth-highest-paid player at that position really makes.
 */
import { describe, it, expect } from 'vitest';
import { estimateSalary } from '@/lib/engine/salary';
import { computeResigningEntry } from '@/lib/engine/store';
import type { Player, Position, SubPosition, Team } from '@/types';

const team = { record: { wins: 8, losses: 9, ties: 0 }, salaryCap: 300 } as unknown as Team;
function player(id: string, position: Position, overall: number, age = 28, potential = overall, subPosition?: SubPosition): Player {
  return { id, firstName: 'A', lastName: id, position, subPosition, age, potential, ratings: { overall }, mood: 70, contract: { salary: 2, yearsLeft: 1 }, awards: [] } as unknown as Player;
}
/** Market value at age 28 (no age premium or discount, no upside). */
const market = (pos: Position, ovr: number, sub?: SubPosition) => estimateSalary(ovr, pos, 28, ovr, 1, sub);

describe('market value by position, at the rating of a real starter', () => {
  // [position, sub, OVR of the ~32nd-best player in the 2026 roster file, what the ~32nd-highest-paid makes ($M)]
  const starters: [Position, SubPosition | undefined, number, number][] = [
    ['CB', undefined, 65, 11.7], ['WR', undefined, 64, 17], ['S', undefined, 63, 6.3], ['TE', undefined, 55, 5.3],
    ['LB', undefined, 65, 7.5], ['DL', 'EDGE', 72, 20], ['DL', 'DT', 56, 7.8], ['OL', 'OT', 68, 18.5],
  ];
  it.each(starters)('%s %s at %i OVR is within 25%% of $%fM', (pos, sub, ovr, real) => {
    const m = market(pos, ovr, sub);
    expect(m).toBeGreaterThan(real * 0.75);
    expect(m).toBeLessThan(real * 1.25);
  });

  it('top-10 players are paid like top-10 players', () => {
    expect(market('CB', 77)).toBeGreaterThan(17);      // 10th-highest-paid corner: $20M
    expect(market('WR', 77)).toBeGreaterThan(24);      // receiver: $30M
    expect(market('QB', 80)).toBeGreaterThan(36);      // quarterback: $52M
    expect(market('DL', 84, 'EDGE')).toBeGreaterThan(27); // edge: $32M
  });

  it('veteran corners and linebackers rated in the 60s ask near their real deals', () => {
    expect(estimateSalary(74, 'CB', 28, 74)).toBeGreaterThan(18);  // Denzel Ward, $20.1M
    expect(estimateSalary(63, 'CB', 28, 63)).toBeGreaterThan(9);   // Taron Johnson, $10.3M
    expect(estimateSalary(69, 'LB', 26, 69)).toBeGreaterThan(10.5); // Patrick Queen, $13.7M
    expect(estimateSalary(76, 'LB', 28, 76)).toBeGreaterThan(14);  // Roquan Smith, $20M
    expect(estimateSalary(75, 'LB', 27, 75)).toBeLessThan(17);     // Devin Lloyd, $14M
  });

  it('depth stays cheap', () => {
    for (const pos of ['CB', 'WR', 'S', 'TE', 'LB'] as Position[]) expect(market(pos, 50)).toBeLessThan(3);
    // A raw prospect's upside adds at most 35% to what he is worth today.
    expect(estimateSalary(47, 'CB', 22, 65)).toBeLessThan(2.5);
  });

  it('never goes down as the rating goes up', () => {
    const cases: [Position, SubPosition | undefined][] = [['QB', undefined], ['RB', undefined], ['WR', undefined], ['TE', undefined], ['CB', undefined], ['S', undefined], ['LB', undefined], ['DL', 'EDGE'], ['DL', 'DT'], ['DL', undefined], ['OL', 'OT'], ['OL', 'OG'], ['OL', 'C'], ['OL', undefined]];
    for (const [pos, sub] of cases) {
      for (let ovr = 41; ovr <= 99; ovr++) expect(market(pos, ovr, sub), `${pos}/${sub} ${ovr}`).toBeGreaterThanOrEqual(market(pos, ovr - 1, sub));
    }
  });
});

describe('re-signing ask', () => {
  it('a 65 OVR, 25-year-old starting corner asks for starter money, not $6M', () => {
    const porter = player('porter', 'CB', 65, 25, 69);
    const roster = [player('cb1', 'CB', 72), porter, player('cb3', 'CB', 60), player('cb4', 'CB', 55)];
    const ask = computeResigningEntry(porter, team, roster, 2026).askingSalary;
    expect(ask).toBeGreaterThanOrEqual(12);
    expect(ask).toBeLessThanOrEqual(18);
  });

  it('a third corner or receiver is a starter, not marked-down depth', () => {
    for (const pos of ['CB', 'WR'] as Position[]) {
      const third = player('third', pos, 62);
      const roster = [player('a', pos, 75), player('b', pos, 70), third, player('d', pos, 50)];
      expect(computeResigningEntry(third, team, roster, 2026).askingSalary).toBeCloseTo(market(pos, 62), 1);
    }
  });

  it('real depth with no upside is still marked down', () => {
    const fifth = player('fifth', 'CB', 58);
    const roster = [player('a', 'CB', 75), player('b', 'CB', 70), player('c', 'CB', 65), player('d', 'CB', 60), fifth];
    expect(computeResigningEntry(fifth, team, roster, 2026).askingSalary).toBeLessThan(market('CB', 58) * 0.5);
  });

  it('prices a lineman by his sub-position, as free agency does', () => {
    const dt = player('dt', 'DL', 64, 28, 64, 'DT');
    expect(computeResigningEntry(dt, team, [dt], 2026).askingSalary).toBeCloseTo(market('DL', 64, 'DT'), 1);
  });
});
