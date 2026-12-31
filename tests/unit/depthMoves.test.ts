import { describe, it, expect } from 'vitest';
import { backupRow, depthGroup, lineupSpots, orderToMoveBackup, orderToStart, spotLabels } from '@/lib/engine/depthMoves';
import { fillSlots, lineupDepthChart } from '@/lib/engine/lineup';
import type { Player, Position, SubPosition } from '@/types';

const pl = (id: string, position: Position, subPosition?: SubPosition, overall = 60) =>
  ({ id, teamId: 't', position, subPosition, ratings: { overall } }) as unknown as Player;
const spots = (pos: Position, f: '4-3' | '3-4' | 'Nickel' = '4-3') => lineupSpots(f).filter(s => s.pos === pos);
const lineup = (group: Player[], order: string[], pos: Position, f?: '4-3' | '3-4' | 'Nickel') =>
  Object.fromEntries(fillSlots(order.map(id => group.find(p => p.id === id)!), spots(pos, f)).map((p, i) => [spots(pos, f)[i].label, p?.id]));

const wr = ['w1', 'w2', 'w3', 'w4', 'w5'].map(id => pl(id, 'WR'));
const ol = [pl('t1', 'OL', 'OT'), pl('g1', 'OL', 'OG'), pl('c1', 'OL', 'C'), pl('g2', 'OL', 'OG'), pl('t2', 'OL', 'OT'), pl('t3', 'OL', 'OT'), pl('g3', 'OL', 'OG')];
const ids = (g: Player[]) => g.map(p => p.id);

describe('orderToStart', () => {
  it('puts a backup in and makes the old starter the first backup', () => {
    const next = orderToStart(wr, spots('WR'), 'w4', 'WR1')!;
    expect(next).toEqual(['w4', 'w2', 'w1', 'w3', 'w5']);
  });

  it('trades places when he already starts', () => {
    expect(orderToStart(wr, spots('WR'), 'w2', 'WR1')).toEqual(['w2', 'w1', 'w3', 'w4', 'w5']);
  });

  it('stays inside the sub-position and leaves the rest of the line alone', () => {
    const next = orderToStart(ol, spots('OL'), 't3', 'RT')!;
    expect(lineup(ol, next, 'OL')).toEqual({ LT: 't1', LG: 'g1', C: 'c1', RG: 'g2', RT: 't3' });
    expect([...next].sort()).toEqual(ids(ol).sort());
  });

  it('refuses a spot no order can give him', () => {
    expect(orderToStart(ol, spots('OL'), 't3', 'LG')).toBeNull();
    expect(orderToStart(ol, spots('OL'), 'nobody', 'LG')).toBeNull();
  });

  it('lets the others fill in when the team is short at a spot', () => {
    const noGuards = [pl('t1', 'OL', 'OT'), pl('t2', 'OL', 'OT'), pl('c1', 'OL', 'C'), pl('t3', 'OL', 'OT'), pl('t4', 'OL', 'OT'), pl('t5', 'OL', 'OT')];
    expect(lineup(noGuards, ids(noGuards), 'OL')).toMatchObject({ LG: 't3', RG: 't4' });
    const next = orderToStart(noGuards, spots('OL'), 't5', 'LG')!;
    expect(lineup(noGuards, next, 'OL')).toEqual({ LT: 't1', LG: 't5', C: 'c1', RG: 't4', RT: 't2' });
  });

  it('works for the kicker and for a nickel corner', () => {
    expect(orderToStart([pl('k1', 'K'), pl('k2', 'K')], spots('K'), 'k2', 'K')).toEqual(['k2', 'k1']);
    const cb = ['a', 'b', 'c', 'd'].map(id => pl(id, 'CB', 'CB'));
    expect(lineup(cb, orderToStart(cb, spots('CB', 'Nickel'), 'd', 'NCB')!, 'CB', 'Nickel')).toEqual({ LCB: 'a', RCB: 'b', NCB: 'd' });
  });

  it('every spot it offers is the spot the game engines play, for every player and formation', () => {
    const mixed = (pos: Position, subs: SubPosition[]) => subs.map((s, i) => pl(`${pos}${i}`, pos, s));
    const rooms: [Position, Player[]][] = [
      ['OL', ol],
      ['DL', mixed('DL', ['EDGE', 'EDGE', 'EDGE', 'DT', 'EDGE', 'DT'])],
      ['DL', mixed('DL', ['EDGE', 'DT', 'EDGE', 'EDGE', 'EDGE'])], // one DT
      ['LB', mixed('LB', ['MLB', 'OLB', 'MLB', 'MLB', 'OLB'])],
      ['LB', mixed('LB', ['MLB', 'MLB', 'MLB', 'MLB'])], // no OLB
      ['S', mixed('S', ['FS', 'FS', 'FS'])], // no SS
    ];
    let offered = 0;
    for (const f of ['4-3', '3-4', 'Nickel'] as const) for (const [pos, room] of rooms) for (const p of room) for (const s of spots(pos, f)) {
      const next = orderToStart(room, spots(pos, f), p.id, s.label);
      if (!next) continue;
      offered++;
      expect([...next].sort()).toEqual(ids(room).sort());
      const chart = { [pos]: next } as Record<Position, string[]>;
      const played = lineupDepthChart({ id: 't', depthChart: chart, baseFormation: f }, room)[pos];
      expect(played[spots(pos, f).findIndex(x => x.label === s.label)]).toBe(p.id);
    }
    expect(offered).toBeGreaterThan(100);
  });
});

describe('backup order', () => {
  it('moves a backup past the next man in his own row only', () => {
    const line = [...ol, pl('t4', 'OL', 'OT')];
    expect(ids(backupRow(line, spots('OL'), 't4'))).toEqual(['t3', 't4']);
    const next = orderToMoveBackup(line, spots('OL'), 't4', -1)!;
    expect(next.indexOf('t4')).toBeLessThan(next.indexOf('t3'));
    expect(lineup(line, next, 'OL')).toEqual(lineup(line, ids(line), 'OL'));
    expect(orderToMoveBackup(line, spots('OL'), 't3', -1)).toBeNull();
    expect(orderToMoveBackup(line, spots('OL'), 't1', 1)).toBeNull();
  });
});

describe('labels and default order', () => {
  it('names starters by spot and backups by their place in the row', () => {
    const l = spotLabels(ol, spots('OL'));
    expect([l.get('t2'), l.get('t3'), l.get('g3')]).toEqual(['RT', 'OT3', 'OG3']);
    expect(spotLabels(wr, spots('WR')).get('w3')).toBe('WR3');
  });

  it('lists by rating when nothing is saved and keeps the saved order when something is', () => {
    const room = [pl('a', 'RB', undefined, 50), pl('b', 'RB', undefined, 80)];
    expect(ids(depthGroup(undefined, room, 'RB'))).toEqual(['b', 'a']);
    expect(ids(depthGroup({ RB: ['a'] }, room, 'RB'))).toEqual(['a', 'b']);
  });

  it('has 23 spots', () => {
    for (const f of ['4-3', '3-4', 'Nickel'] as const) expect(lineupSpots(f)).toHaveLength(23);
  });
});
