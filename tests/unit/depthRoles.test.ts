import { describe, it, expect } from 'vitest';
import { depthOrder, depthRoles } from '@/lib/engine/depthRoles';
import type { Player, Position, SubPosition } from '@/types';

// The roster table used to call only the first man in each depth list a starter,
// so WR2, four offensive linemen and most of the defense read as backups, and
// their expiring deals went unflagged.

const pl = (id: string, position: Position, subPosition?: SubPosition) =>
  ({ id, position, subPosition, ratings: { overall: 60 } }) as unknown as Player;

const roster: Player[] = [
  pl('qb1', 'QB'), pl('qb2', 'QB'), pl('rb1', 'RB'), pl('wr1', 'WR'), pl('wr2', 'WR'), pl('wr3', 'WR'), pl('te1', 'TE'),
  pl('t1', 'OL', 'OT'), pl('t2', 'OL', 'OT'), pl('t3', 'OL', 'OT'), pl('g1', 'OL', 'OG'), pl('g2', 'OL', 'OG'), pl('g3', 'OL', 'OG'), pl('c1', 'OL', 'C'),
  pl('e1', 'DL', 'EDGE'), pl('e2', 'DL', 'EDGE'), pl('e3', 'DL', 'EDGE'), pl('d1', 'DL', 'DT'), pl('d2', 'DL', 'DT'),
  pl('o1', 'LB', 'OLB'), pl('o2', 'LB', 'OLB'), pl('m1', 'LB', 'MLB'), pl('cb1', 'CB'), pl('cb2', 'CB'), pl('cb3', 'CB'),
  pl('fs1', 'S', 'FS'), pl('ss1', 'S', 'SS'), pl('k1', 'K'), pl('p1', 'P'), pl('p2', 'P'),
];
const chart = Object.fromEntries((['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'] as Position[])
  .map(pos => [pos, roster.filter(p => p.position === pos).map(p => p.id)])) as Record<Position, string[]>;
const rolesFor = (formation?: '4-3' | '3-4' | 'Nickel', c = chart, r = roster) => depthRoles(pos => depthOrder(c, r, pos), formation);

describe('depthRoles', () => {
  it('marks every formation spot (10 on offense, 11 on defense) plus the kicker and punter', () => {
    const roles = rolesFor();
    expect([...roles.values()].filter(r => r.starter)).toHaveLength(23);
    expect(roles.get('wr2')).toMatchObject({ starter: true, slot: 'WR2', label: 'Starter' });
    expect(roles.get('t2')).toMatchObject({ starter: true, slot: 'RT' });
    expect(roles.size).toBe(roster.length);
  });

  it('counts backups within their depth chart row', () => {
    const roles = rolesFor();
    expect(roles.get('wr3')).toMatchObject({ starter: false, label: '2nd', rank: 1 });
    expect(roles.get('t3')?.label).toBe('2nd');
    expect(roles.get('g3')?.label).toBe('2nd');
    expect(roles.get('p2')?.label).toBe('2nd');
  });

  it('follows the base formation', () => {
    expect(rolesFor('4-3').get('cb3')?.starter).toBe(false);
    expect(rolesFor('Nickel').get('cb3')).toMatchObject({ starter: true, slot: 'NCB' });
    expect(rolesFor('Nickel').get('o2')?.starter).toBe(false);
  });

  it('follows the saved order and lists players the chart is missing last', () => {
    const roles = rolesFor('4-3', { ...chart, WR: ['wr3', 'wr1'] });
    expect(roles.get('wr3')?.slot).toBe('WR1');
    expect(roles.get('wr1')?.slot).toBe('WR2');
    expect(roles.get('wr2')?.label).toBe('2nd');
  });
});
