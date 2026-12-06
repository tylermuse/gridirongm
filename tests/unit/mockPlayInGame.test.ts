import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { encodeShareQuery, replayDraft, type MockDraftData } from '@/lib/mockDraft/engine';
import { matchQueuedProspects, mockPlayPlan, type MatchablePlayer } from '@/lib/mockDraft/playInGame';
import { queuedDraftPick } from '@/lib/engine/store';

const data: MockDraftData = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../public/mock/nfl-2027.json'), 'utf8'),
);

function finished(userTids: number[], rounds: 1 | 3 | 7 = 3) {
  const settings = { seed: 5, rounds, userTids };
  const picks: number[] = [];
  for (;;) {
    const r = replayDraft(data, settings, picks);
    if (r.complete) return encodeShareQuery(data, settings, picks);
    picks.push(r.available[0].pid);
  }
}

describe('mockPlayPlan', () => {
  it('returns the one team and its picks in order', () => {
    const team = data.teams[3];
    const plan = mockPlayPlan(data, finished([team.tid]))!;
    expect(plan.team.abbrev).toBe(team.abbrev);
    expect(plan.draftYear).toBe(data.draftYear);
    expect(plan.prospects.length).toBe(data.order.filter((o) => o.round <= 3 && o.tid === team.tid).length);
  });

  it('still plays a mock from before a data refresh (old fingerprint)', () => {
    const q = finished([data.teams[3].tid]).replace(/d=[^&]+/, 'd=stale');
    expect(mockPlayPlan(data, q)).not.toBeNull();
  });

  it('is null for multi-team, all-AI or garbage links', () => {
    expect(mockPlayPlan(data, finished([data.teams[0].tid, data.teams[1].tid]))).toBeNull();
    expect(mockPlayPlan(data, finished([]))).toBeNull();
    expect(mockPlayPlan(data, 'nope=1')).toBeNull();
  });
});

describe('matchQueuedProspects', () => {
  const [a, b, c] = data.prospects;
  const player = (id: string, p: typeof a, extra: Partial<MatchablePlayer> = {}): MatchablePlayer => ({
    id, firstName: p.firstName, lastName: p.lastName, position: p.pos, college: p.college, teamId: null, draftYear: 2027, ...extra,
  });

  it('uses the shared pid, falls back to name + position, and reports misses', () => {
    const players = [player(`player-${a.pid}`, a), player('player-renumbered', b)];
    const { playerIds, misses } = matchQueuedProspects([a, b, c], players, 2027);
    expect(playerIds).toEqual([`player-${a.pid}`, 'player-renumbered']);
    expect(misses.map((m) => m.pid)).toEqual([c.pid]);
  });
});

describe('queuedDraftPick', () => {
  const base = { userTeamId: 'team-16', currentDraftYear: 2027, players: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }] as never[] };
  const queue = { draftYear: 2027, playerIds: ['p1', 'p2', 'p3'], source: 'mock' as const };

  it('takes the first queued player still on the board, for the user only', () => {
    expect(queuedDraftPick({ ...base, queuedDraftClass: queue, freeAgents: ['p1', 'p2', 'p3'] }, 'team-16')).toBe('p1');
    expect(queuedDraftPick({ ...base, queuedDraftClass: queue, freeAgents: ['p3'] }, 'team-16')).toBe('p3');
    expect(queuedDraftPick({ ...base, queuedDraftClass: queue, freeAgents: ['p1'] }, 'team-3')).toBeUndefined();
  });

  it('falls through when the queue is used up, absent, or for another draft year', () => {
    expect(queuedDraftPick({ ...base, queuedDraftClass: queue, freeAgents: ['x'] }, 'team-16')).toBeUndefined();
    expect(queuedDraftPick({ ...base, queuedDraftClass: undefined, freeAgents: ['p1'] }, 'team-16')).toBeUndefined();
    expect(queuedDraftPick({ ...base, currentDraftYear: 2028, queuedDraftClass: queue, freeAgents: ['p1'] }, 'team-16')).toBeUndefined();
  });
});
