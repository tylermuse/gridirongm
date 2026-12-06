import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  boardDeltaLabel,
  gradePick,
  inlinePickOption,
  needFitLabel,
  parseQuickStart,
  replayDraft,
  teamDraftNeeds,
  teamSlug,
  type MockDraftData,
  type TeamNeed,
} from '@/lib/mockDraft/engine';

const data: MockDraftData = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../public/mock/nfl-2027.json'), 'utf8'),
);
const q = (s: string) => new URLSearchParams(s);
const withFirst = data.teams.find((t) => data.order.some((s) => s.round === 1 && s.tid === t.tid))!;

describe('inline pick card helpers', () => {
  const needs: TeamNeed[] = [
    { pos: 'QB', reason: 'qb', value: 71, bar: 75, rank: 22 },
    { pos: 'S', reason: 'weak', value: 61, bar: 0, rank: 27 },
    { pos: 'OL', reason: 'thin', value: 7, bar: 9 },
  ];

  it('names the need and its rank, or null off-need', () => {
    expect(needFitLabel(needs, 'S')).toBe('Fills your #2 need: S (starters 27th of 32)');
    expect(needFitLabel(needs, 'QB')).toBe('Fills your #1 need: QB (best QB 71 OVR, 22nd of 32)');
    expect(needFitLabel(needs, 'OL')).toBe('Fills your #3 need: OL (7 on the roster, most teams have 9)');
    expect(needFitLabel(needs, 'WR')).toBeNull();
  });

  it('reads board delta from the user’s side', () => {
    expect(boardDeltaLabel(12, 13)).toBe('+1 board spot of value');
    expect(boardDeltaLabel(10, 15)).toBe('+5 board spots of value');
    expect(boardDeltaLabel(20, 13)).toBe('-7 board spots vs our AI’s pick');
    expect(boardDeltaLabel(13, 13)).toBe('Same board rank as our AI’s pick');
  });

  it('grades with the mock tool’s single-pick grade', () => {
    const first = data.order.find((s) => s.tid === withFirst.tid)!;
    const p = data.prospects[5];
    const opt = inlinePickOption(data, first.pick, teamDraftNeeds(data, withFirst), p);
    expect(opt.grade).toBe(gradePick(data, first.pick, p));
    expect(opt.pid).toBe(p.pid);
    expect(opt.rank).toBe(p.rank);
  });
});

describe('"Keep drafting" link (pick=…&r=7)', () => {
  it('locks the pick, runs all 7 rounds, and stops on the team’s next pick', () => {
    const first = data.order.find((s) => s.tid === withFirst.tid)!;
    const target = replayDraft(data, { seed: 1, rounds: 7, userTids: [withFirst.tid] }, []).available[0];
    const quick = parseQuickStart(data, q(`team=${teamSlug(withFirst)}&go=1&pick=${target.pid}&r=7`), 1)!;
    expect(quick.prefilled).toBe(true);
    expect(quick.settings.rounds).toBe(7);
    const replay = replayDraft(data, quick.settings, quick.userPicks);
    const mine = replay.picks.filter((p) => p.isUser);
    expect(mine).toHaveLength(1);
    expect(mine[0].slot.pick).toBe(first.pick);
    const second = data.order.filter((s) => s.tid === withFirst.tid)[1];
    if (second) expect(replay.onClock?.pick).toBe(second.pick);
  });

  it('ignores a bogus r and never shortens below the default', () => {
    const quick = parseQuickStart(data, q(`team=${teamSlug(withFirst)}&go=1&pick=${data.prospects[0].pid}&r=2`), 1)!;
    expect(quick.settings.rounds).toBeGreaterThanOrEqual(3);
  });

  it('no pick param no longer reads as pid 0', () => {
    const quick = parseQuickStart(data, q(`team=${teamSlug(withFirst)}&go=1`), 1)!;
    expect(quick.prefilled).toBe(false);
    expect(quick.userPicks).toEqual([]);
  });
});
