/**
 * Import Draft Class: Replace vs Add (Discord request, Dec 2026: "replace or add option when importing a draft class").
 *
 * Add is the old behaviour. Replace removes the class's un-drafted prospects first, only once the file has produced a
 * valid prospect, and only until the draft's first pick.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { useGameStore, draftHasStarted, replaceableProspectIds } from '@/lib/engine/store';
import type { ImportedProspect, Position } from '@/types';

const st = () => useGameStore.getState();
const POS: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S'];
const myClass = (n: number): ImportedProspect[] =>
  Array.from({ length: n }, (_, i) => ({ firstName: 'Imported', lastName: `Prospect${i}`, position: POS[i % POS.length], overall: 60 + (i % 25) }));
const board = () => {
  const s = st();
  const byId = new Map(s.players.map(p => [p.id, p]));
  return s.freeAgents.map(id => byId.get(id)!).filter(p => p && p.experience === 0);
};

async function onTheClock() {
  await st().newLeague('DAL'); // offseason start: re-signing → free agency → draft
  st().advanceToFreeAgency();
  st().advanceToDraft();
  expect(st().phase).toBe('draft');
  expect(st().draftResults).toHaveLength(0);
}

describe('Import Draft Class: Replace vs Add', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('Add leaves the generated class in place', async () => {
    await onTheClock();
    const before = board().length;
    const res = st().importDraftClass(myClass(10), st().season);
    expect(res).toEqual({ count: 10, skipped: 0 });
    expect(board()).toHaveLength(before + 10);
  }, 120_000);

  it('Replace leaves exactly the imported prospects, and the draft runs on them', async () => {
    await onTheClock();
    const veterans = st().freeAgents.length - board().length;
    const before = board().length;
    expect(before).toBeGreaterThan(200);
    expect(replaceableProspectIds(st(), st().season)).toHaveLength(before);
    const scoutedBefore = Object.keys(st().draftScoutingData).length;
    expect(scoutedBefore).toBeGreaterThan(0);

    const res = st().importDraftClass(myClass(240), st().season, 'replace');
    expect(res).toEqual({ count: 240, skipped: 0, removed: before });

    const now = board();
    expect(now).toHaveLength(240);
    expect(now.every(p => p.firstName === 'Imported')).toBe(true);
    expect(now.every(p => p.draftYear === (st().currentDraftYear ?? st().season))).toBe(true);
    // Veteran free agents are untouched, and nothing still points at a removed prospect.
    expect(st().freeAgents.length - now.length).toBe(veterans);
    const ids = new Set(st().players.map(p => p.id));
    expect(Object.keys(st().draftScoutingData).every(id => ids.has(id))).toBe(true);
    expect((st().nflMockDraft ?? []).every(m => ids.has(m.playerId))).toBe(true);

    st().simToEndDraft({ skipAdvance: true });
    const picked = st().draftResults.map(r => st().players.find(p => p.id === r.playerId));
    expect(picked).toHaveLength(224);
    expect(picked.every(p => p?.firstName === 'Imported')).toBe(true);
  }, 120_000);

  it('a file with no valid prospects changes nothing in Replace mode', async () => {
    await onTheClock();
    const before = board().map(p => p.id);
    const bad = [{ firstName: '', lastName: 'X', position: 'QB' }, { firstName: 'A', lastName: 'B', position: 'ZZ' }] as unknown as ImportedProspect[];
    const res = st().importDraftClass(bad, st().season, 'replace');
    expect(res).toEqual({ count: 0, skipped: 2 });
    expect(board().map(p => p.id)).toEqual(before);
  }, 120_000);

  it('Replace is refused once a pick has been made; Add still works', async () => {
    await onTheClock();
    st().simDraftPick();
    expect(st().draftResults.length).toBeGreaterThan(0);
    expect(draftHasStarted(st())).toBe(true);
    const before = board().map(p => p.id);

    const res = st().importDraftClass(myClass(5), st().season, 'replace');
    expect(res).toEqual({ count: 0, skipped: 0, blocked: true });
    expect(board().map(p => p.id)).toEqual(before);

    expect(st().importDraftClass(myClass(5), st().season, 'add').count).toBe(5);
    expect(board()).toHaveLength(before.length + 5);
  }, 120_000);

  it('before the draft opens, Replace swaps out a class imported earlier for the same year', async () => {
    await st().newLeague('DAL');
    expect(st().phase).not.toBe('draft');
    const year = st().season;
    const waiting = () => st().players.filter(p => p.teamId === null && p.experience === 0 && p.draftYear === year && p.contract.yearsLeft === 0);
    const already = waiting().length;

    st().importDraftClass(myClass(30), year);
    expect(waiting()).toHaveLength(already + 30);

    const res = st().importDraftClass(myClass(12), year, 'replace');
    expect(res).toEqual({ count: 12, skipped: 0, removed: already + 30 });
    expect(waiting()).toHaveLength(12);
    // A different year's prospects are not touched.
    st().importDraftClass(myClass(7), year + 1);
    expect(st().importDraftClass(myClass(3), year, 'replace').removed).toBe(12);
    expect(st().players.filter(p => p.draftYear === year + 1 && p.firstName === 'Imported')).toHaveLength(7);
  }, 120_000);
});
