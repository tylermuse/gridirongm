/**
 * Cloud saves (docs/college/NEXT-BUILD.md step 10b): the round trip through the
 * shared cloud_saves table, the index row, the conflict rule, and the size of a
 * league after ten seasons. Supabase is replaced by an in-memory table; the real
 * gzip + base64 encoding and the real size cap are used.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const table = new Map<string, { payload: string; updated_at: string }>();
const account = { signedIn: true, allowed: true };
vi.mock('@bs/core/supabase/cloud-saves', async importOriginal => {
  const real = await importOriginal<typeof import('@bs/core/supabase/cloud-saves')>();
  return {
    ...real,
    isCloudSyncAllowed: () => account.allowed,
    pushCloudSave: async (slot: string, payload: string) => {
      if (!account.allowed) return { ok: false, reason: 'disabled' };
      if (payload.length > real.MAX_CLOUD_PAYLOAD_CHARS) return { ok: false, reason: 'too-large' };
      if (!account.signedIn) return { ok: false, reason: 'signed-out' };
      table.set(slot, { payload, updated_at: new Date().toISOString() });
      return { ok: true };
    },
    pullCloudSave: async (slot: string) => (account.signedIn && table.has(slot) ? { slot, ...table.get(slot)! } : null),
    deleteCloudSave: async (slot: string) => { table.delete(slot); return { ok: true }; },
  };
});

import { MAX_CLOUD_PAYLOAD_CHARS } from '@bs/core/supabase/cloud-saves';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import {
  compareCopies, flushLeaguePushes, leagueSlot, pullLeague, pullLeagueIndex, pushLeague, pushUnsyncedLeagues, leaguesToUpload, removeCloudLeague, restoreLeague, scheduleLeaguePush,
} from '@/../apps/bs-college-football/src/lib/league/cloud';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { encodeLeague, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import type { LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';

const real = createLeague({ seed: 7, userProgramId: 'bois', roster: rosterJson as unknown as RosterFile, now: 1_000 });
// Two programs: the test database is slow at writing a whole league.
const keep = new Set(['bois', 'ala']);
const small = (id: string, updatedAt: number, week = 0): LeagueState => ({
  meta: { ...real.meta, id, updatedAt, week },
  programs: real.programs.filter(p => keep.has(p.id)), standings: real.standings.filter(s => keep.has(s.programId)),
  players: real.players.filter(p => keep.has(p.teamId!)), playerSeasonStats: [], games: [], boxScores: [], history: [], recruits: [], boards: [],
});
const mb = (n: number) => Math.round((n / 1048576) * 100) / 100;

beforeEach(() => { table.clear(); account.signedIn = true; account.allowed = true; vi.stubGlobal('window', globalThis); });

describe('cloud saves', () => {
  it('round-trips a league and lists it in the index, newest first', async () => {
    const a = small('a', 5_000, 3), b = small('b', 9_000, 7);
    expect((await pushLeague(a)).ok).toBe(true);
    expect((await pushLeague(b)).ok).toBe(true);
    expect(toSnapshotJson((await pullLeague('a'))!)).toBe(toSnapshotJson(a));
    expect((await pullLeagueIndex()).map(e => [e.id, e.week, e.updatedAt])).toEqual([['b', 7, 9_000], ['a', 3, 5_000]]);
    // Pushing again replaces the entry rather than adding a second one.
    await pushLeague({ ...a, meta: { ...a.meta, week: 4, updatedAt: 12_000 } });
    expect((await pullLeagueIndex()).map(e => [e.id, e.week])).toEqual([['a', 4], ['b', 7]]);
  });

  it('keeps both index entries when two leagues are pushed at once', async () => {
    await Promise.all([pushLeague(small('a', 1)), pushLeague(small('b', 2)), pushLeague(small('c', 3))]);
    expect((await pullLeagueIndex()).map(e => e.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('uploads once after a burst of changes, and only the latest state', async () => {
    for (let week = 1; week <= 13; week++) scheduleLeaguePush(small('a', 1_000 + week, week), 60_000);
    expect(table.size).toBe(0);
    await flushLeaguePushes();
    expect((await pullLeague('a'))!.meta.week).toBe(13);
    expect((await pullLeagueIndex())).toHaveLength(1);
  });

  it('does nothing when sync is off on this device, and reports why when signed out', async () => {
    account.allowed = false;
    scheduleLeaguePush(small('a', 1), 60_000);
    await flushLeaguePushes();
    expect(table.size).toBe(0);
    account.allowed = true; account.signedIn = false;
    expect(await pushLeague(small('a', 1))).toEqual({ ok: false, reason: 'signed-out' });
    expect(await pullLeague('a')).toBeNull();
  });

  it('applies the conflict rule from last-played times', () => {
    expect(compareCopies(undefined, 5)).toBe('account-only');
    expect(compareCopies(4, 5)).toBe('account-newer');
    expect(compareCopies(6, 5)).toBe('device-newer');
    expect(compareCopies(5, 5)).toBe('same');
  });

  it('restore replaces this device\'s copy with the account\'s, whole', async () => {
    const onAccount = small('a', 9_000, 7);
    await pushLeague(onAccount);
    // This device has an older copy with a player the account copy does not have.
    const stale = small('a', 5_000, 3);
    stale.players = [...stale.players, { ...stale.players[0], id: 'ghost' }];
    await saveLeague(stale);
    const restored = await restoreLeague('a');
    expect(restored!.meta.week).toBe(7);
    const loaded = (await loadLeague('a'))!;
    expect(loaded.meta.week).toBe(7);
    expect(loaded.players.some(p => p.id === 'ghost')).toBe(false);
    expect(loaded.players).toHaveLength(onAccount.players.length);
    expect(await restoreLeague('missing')).toBeNull();
  }, 60_000);

  it('removing a league from the account leaves the device copy and the other leagues', async () => {
    await pushLeague(small('a', 1)); await pushLeague(small('b', 2));
    await saveLeague(small('a', 1));
    expect(await removeCloudLeague('a')).toBe(true);
    expect(table.has(leagueSlot('a'))).toBe(false);
    expect((await pullLeagueIndex()).map(e => e.id)).toEqual(['b']);
    expect(await loadLeague('a')).not.toBeNull();
  }, 60_000);
});

describe('leagues the account is missing', () => {
  it('picks the ones the account lacks or is behind on, and never one the account has newer', () => {
    const device = [{ id: 'new', updatedAt: 5 }, { id: 'ahead', updatedAt: 9 }, { id: 'same', updatedAt: 4 }, { id: 'behind', updatedAt: 2 }];
    const onAccount = [{ id: 'ahead', updatedAt: 3 }, { id: 'same', updatedAt: 4 }, { id: 'behind', updatedAt: 8 }, { id: 'elsewhere', updatedAt: 1 }];
    expect(leaguesToUpload(device, onAccount)).toEqual(['new', 'ahead']);
    expect(leaguesToUpload([], onAccount)).toEqual([]);
    expect(leaguesToUpload(device, [])).toEqual(['new', 'ahead', 'same', 'behind']);
  });

  it('on sign-in, uploads leagues made on this device and leaves a newer account copy alone', async () => {
    // Made before signing in: on the device only.
    await saveLeague(small('fresh', 5_000));
    // Played more recently on another device: the account copy must survive.
    await saveLeague(small('older-here', 1_000, 2));
    await pushLeague(small('older-here', 9_000, 7));
    // Already in step.
    await saveLeague(small('in-step', 3_000));
    await pushLeague(small('in-step', 3_000));
    expect(await pullLeague('fresh')).toBeNull();

    // Leagues that earlier tests left in this device's database go up too, so only a floor is checked.
    expect(await pushUnsyncedLeagues()).toBeGreaterThanOrEqual(1);
    expect((await pullLeague('fresh'))?.meta.updatedAt).toBe(5_000);
    expect((await pullLeague('older-here'))?.meta.week).toBe(7);
    const index = await pullLeagueIndex();
    expect(index.map(e => e.id)).toEqual(expect.arrayContaining(['fresh', 'in-step', 'older-here']));
    expect(index.find(e => e.id === 'older-here')?.updatedAt).toBe(9_000);
    // A second run has nothing left to do.
    expect(await pushUnsyncedLeagues()).toBe(0);
  }, 120_000);

  it('does nothing signed out or with sync off, and never throws', async () => {
    await saveLeague(small('quiet', 5_000));
    account.signedIn = false;
    expect(await pushUnsyncedLeagues()).toBe(0);
    account.signedIn = true; account.allowed = false;
    expect(await pushUnsyncedLeagues()).toBe(0);
    expect(table.size).toBe(0);
  }, 120_000);
});

describe('size after ten seasons', () => {
  it('a full league stays under the 5 MB budget and far under the hard cap', async () => {
    let state = real;
    const sizes: string[] = [];
    for (let n = 1; n <= 10; n++) {
      for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
      for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
      // Measured at the largest point of the year: after the title game, before the offseason trims box scores.
      if (n === 1 || n === 5 || n === 10) sizes.push(`season ${n}: ${mb(toSnapshotJson(state).length)} MB of JSON, ${mb((await encodeLeague(state)).length)} MB uploaded`);
      if (n === 10) break;
      for (let i = 0; i < 20; i++) { const s = advanceOffseason(state); if (!s) break; state = applyPatch(state, s.patch); }
    }
    console.log(sizes.join('\n'));
    const uploaded = (await encodeLeague(state)).length;
    expect(uploaded).toBeLessThan(5 * 1048576);
    expect(uploaded).toBeLessThan(MAX_CLOUD_PAYLOAD_CHARS / 4);
    expect((await pushLeague(state)).ok).toBe(true);
  }, 300_000);
});
