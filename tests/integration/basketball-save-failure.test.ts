/**
 * BS Hoops: a save the browser refuses must tell the player, in plain words.
 *
 * Player report, 2027-01-01 ("quota used", Chromebook): sims and a trade were
 * blocked by the raw browser error, with no advice. About 15 other actions
 * (God Mode, league rules, trade offers) only logged a failed save.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn(), flushEvents: vi.fn() }));

import { trackEvent } from '@bs/core/analytics/track';
import { useLeagueStore } from '@/../apps/bs-basketball/src/lib/store/leagueStore';
import { loadLeague } from '@/../apps/bs-basketball/src/lib/persistence/db';

const store = () => useLeagueStore.getState();
const RAW = 'The quota has been exceeded.';

function refuseWrites(name: string, message: string) {
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException(message, name);
  });
}

describe('BS Hoops when the browser refuses a save', () => {
  beforeAll(async () => {
    await store().newLeague({ displayName: 'Full Disk' } as Parameters<ReturnType<typeof store>['newLeague']>[0]);
    await store().pickUserTeam(store().league!.teams[0].id);
    expect(store().error).toBeNull();
  }, 120_000);

  afterEach(() => { vi.restoreAllMocks(); });

  it('a sim and a trade are held back with plain text, and work once there is room', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = store().league!;
    const full = refuseWrites('QuotaExceededError', RAW);

    expect(await store().simDay()).toBeNull();
    expect(store().error).toMatch(/^This browser is out of storage space, so that was not saved\./);
    expect(store().error).not.toContain(RAW);
    expect(store().league).toBe(before);
    expect(store().loading).toBe(false);

    const [mine, theirs] = before.teams;
    await store().proposeTrade([
      { teamId: mine.id, playerIds: [], pickIds: [] },
      { teamId: theirs.id, playerIds: [], pickIds: [] },
    ] as unknown as Parameters<ReturnType<typeof store>['proposeTrade']>[0]);
    expect(store().error).toMatch(/^This browser is out of storage space, so that was not saved\./);
    expect(store().league).toBe(before);

    full.mockRestore();
    expect(await store().simDay()).not.toBeNull();
    expect(store().error).toBeNull();
    expect(await loadLeague(before.id)).toEqual(JSON.parse(JSON.stringify(store().league)));

    const sent = vi.mocked(trackEvent).mock.calls.filter(c => c[0] === 'save_write_failed');
    expect(sent).toHaveLength(1);
    expect(sent[0][1]).toMatchObject({ name: 'QuotaExceededError', season: before.currentSeason, mb: expect.any(Number) });
  }, 120_000);

  it('a change already on screen says a reload will lose it, and the next good save clears that', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const full = refuseWrites('QuotaExceededError', RAW);
    await store().setGodMode(true);
    const playerId = Object.keys(store().league!.players)[0];
    await store().godEditPlayer(playerId as Parameters<ReturnType<typeof store>['godEditPlayer']>[0], { age: 31 } as never);
    expect(store().error).toMatch(/your last change is not saved and will be lost if you reload/);
    expect(store().error).not.toContain(RAW);

    full.mockRestore();
    await store().setTradeBlock([]);
    expect(store().error).toBeNull();
  }, 60_000);

  it('a long sim that fails after showing days says a reload will lose them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = store().league!;
    // Publishing is time-based (150ms); make every day count as long enough.
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 200));
    const full = refuseWrites('QuotaExceededError', RAW);
    expect(await store().simRange('allstar')).toBeNull();
    expect(store().league).not.toBe(before);
    expect(store().error).toMatch(/will be lost if you reload/);
    expect(store().simProgress).toBeNull();

    full.mockRestore();
    await store().setTradeBlock([]);
    expect(store().error).toBeNull();
    expect(await loadLeague(before.id)).toEqual(JSON.parse(JSON.stringify(store().league)));
  }, 120_000);

  it('recognises a full store inside an AbortError, and words other failures plainly', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const blocked = refuseWrites('UnknownError', 'Internal error.');
    await store().setTradeBlock([]);
    expect(store().error).toMatch(/^This browser could not save your league.*\(UnknownError\)$/);
    blocked.mockRestore();

    // Chrome can accept the put and run out of room as the transaction commits.
    const real = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      const req = real.apply(this, args as Parameters<typeof real>);
      const tx = this.transaction;
      Object.defineProperty(tx, 'error', { get: () => new DOMException(RAW, 'QuotaExceededError') });
      tx.abort();
      return req;
    });
    await store().setTradeBlock([]);
    expect(store().error).toMatch(/out of storage space/);
  }, 60_000);
});
