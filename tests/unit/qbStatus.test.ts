import { describe, expect, it } from 'vitest';
import { qbOutNotice } from '@/lib/engine/qbStatus';
import type { Player } from '@/types';

const qb = (id: string, overall: number, extra: Partial<Player> = {}): Player => ({
  id, position: 'QB', retired: false, injury: null, ratings: { overall }, firstName: id, lastName: 'Q', ...extra,
} as unknown as Player);

describe('qbOutNotice', () => {
  it('is silent when the depth-chart QB1 is healthy', () => {
    expect(qbOutNotice([qb('a', 80), qb('b', 70)], { QB: ['a', 'b'] })).toBeNull();
  });

  it('names the injured QB1 and the backup who starts', () => {
    const roster = [qb('a', 80, { injury: { type: 'Knee', weeksLeft: 3 } }), qb('b', 70), qb('c', 75)];
    const notice = qbOutNotice(roster, { QB: ['a', 'b', 'c'] });
    expect(notice?.out.id).toBe('a');
    expect(notice?.starter?.id).toBe('b');
  });

  it('is silent when the injured QB1 is playing through it', () => {
    const roster = [qb('a', 80, { injury: { type: 'Knee', weeksLeft: 2 }, playingThroughInjury: true }), qb('b', 70)];
    expect(qbOutNotice(roster, { QB: ['a', 'b'] })).toBeNull();
  });

  it('uses the best quarterback as QB1 when the chart lists none', () => {
    const roster = [qb('b', 70), qb('a', 80, { injury: { type: 'Knee', weeksLeft: 1 } })];
    const notice = qbOutNotice(roster, undefined);
    expect(notice?.out.id).toBe('a');
    expect(notice?.starter?.id).toBe('b');
  });

  it('reports no starter when every quarterback is hurt', () => {
    const roster = [qb('a', 80, { injury: { type: 'Knee', weeksLeft: 3 } })];
    expect(qbOutNotice(roster, { QB: ['a'] })?.starter).toBeNull();
  });
});
