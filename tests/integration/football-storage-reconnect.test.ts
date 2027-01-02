/**
 * The save connection must survive the browser closing it.
 *
 * Event data, Dec 18 2026 - Jan 1 2027: 43 devices reported "The database
 * connection is closing". The storage layer opened IndexedDB once per visit and
 * kept that connection, so from then on every autosave failed, "Try saving
 * again" failed the same way, and a reload lost everything since the last save.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { getItem, setItem, removeItem, getWriteFailure, queueWrite, flushPendingWrites } from '@bs/core/storage';

/** Close the connection the storage layer is holding, the way a browser does. */
async function closeConnection(): Promise<void> {
  const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
  await getItem('probe');
  const held = spy.mock.contexts.at(-1) as IDBDatabase;
  spy.mockRestore();
  held.close();
  expect(() => held.transaction('saves')).toThrow(expect.objectContaining({ name: 'InvalidStateError' }));
}

afterEach(() => { vi.restoreAllMocks(); });

describe('storage reopens a closed connection', () => {
  it('an autosave after the connection closes lands, with no failure reported', async () => {
    queueWrite('rc', { state: { week: 1 }, version: 1 });
    await flushPendingWrites();
    await closeConnection();
    queueWrite('rc', { state: { week: 2 }, version: 1 });
    await flushPendingWrites();
    expect(getWriteFailure('rc')).toBeNull();
    expect(JSON.parse((await getItem('rc'))!).state.week).toBe(2);
  });

  it('reads, direct writes and deletes recover too, including several at once', async () => {
    await setItem('rc-a', 'a');
    await closeConnection();
    expect(await getItem('rc-a')).toBe('a');
    await closeConnection();
    await Promise.all([setItem('rc-b', 'b'), setItem('rc-c', 'c'), getItem('rc-a')]);
    expect([await getItem('rc-b'), await getItem('rc-c')]).toEqual(['b', 'c']);
    await closeConnection();
    await removeItem('rc-a');
    expect(await getItem('rc-a')).toBeNull();
  });

  it('still refuses an empty roster over a real save after reconnecting', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = JSON.stringify({ state: { teams: [{}], players: [{}] } });
    await setItem('rc-guard', good);
    await closeConnection();
    await setItem('rc-guard', JSON.stringify({ state: { teams: [], players: [] } }));
    expect(await getItem('rc-guard')).toBe(good);
  });

  it('a failed open is not remembered: the next save opens again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await closeConnection();
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('Internal error opening backing store', 'UnknownError');
    });
    queueWrite('rc-open', { state: { week: 1 }, version: 1 });
    await flushPendingWrites();
    expect(getWriteFailure('rc-open')).toMatchObject({ name: 'UnknownError' });
    open.mockRestore();
    queueWrite('rc-open', { state: { week: 2 }, version: 1 });
    await flushPendingWrites();
    expect(getWriteFailure('rc-open')).toBeNull();
    expect(JSON.parse((await getItem('rc-open'))!).state.week).toBe(2);
  });

  it('a full store is not retried', async () => {
    await setItem('rc-full', 'x');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    await expect(setItem('rc-full', 'y')).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(put).toHaveBeenCalledTimes(1);
  });
});
