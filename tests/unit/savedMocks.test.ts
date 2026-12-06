import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { clearPendingMock, readPendingMock, stashPendingMock } from '@/lib/savedMocks';
import { savedMockFor } from '@/lib/mockDraft/savedMock';
import { classGrade, encodeShareQuery, replayDraft, type MockDraftData } from '@/lib/mockDraft/engine';

const data: MockDraftData = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../public/mock/nfl-2027.json'), 'utf8'),
);

function finishedMock(tid: number) {
  const settings = { seed: 7, rounds: 3 as const, userTids: [tid] };
  const userPicks: number[] = [];
  for (;;) {
    const r = replayDraft(data, settings, userPicks);
    if (r.complete) return { settings, userPicks, replay: r };
    userPicks.push(r.available[0].pid);
  }
}

describe('savedMockFor', () => {
  it('keeps only the team’s picks, with the class grade and share params', () => {
    const team = data.teams[0];
    const { settings, userPicks, replay } = finishedMock(team.tid);
    const share = encodeShareQuery(data, settings, userPicks);
    const mock = savedMockFor(data, settings, replay, team.tid, share)!;
    const mine = replay.picks.filter((p) => p.slot.tid === team.tid);
    expect(mock.team).toBe(team.abbrev);
    expect(mock.picks.map((p) => p.pid)).toEqual(mine.map((p) => p.prospect.pid));
    expect(mock.grade).toBe(classGrade(mine));
    expect(mock.shareParams).toBe(share);
  });

  it('is null for a team the user did not draft for', () => {
    const { settings, replay } = finishedMock(data.teams[0].tid);
    expect(savedMockFor(data, settings, replay, data.teams[1].tid, 'x')).toBeNull();
  });
});

describe('guest stash', () => {
  beforeEach(() => clearPendingMock());
  const mock = { team: 'LV', picks: [], grade: 'B', shareParams: 's=1&r=7' };

  it('round-trips and clears', () => {
    stashPendingMock(mock, 1000);
    expect(readPendingMock(2000)).toEqual(mock);
    clearPendingMock();
    expect(readPendingMock(2000)).toBeNull();
  });

  it('drops a stash from an abandoned sign-up a day later', () => {
    stashPendingMock(mock, 0);
    expect(readPendingMock(25 * 60 * 60 * 1000)).toBeNull();
  });
});
