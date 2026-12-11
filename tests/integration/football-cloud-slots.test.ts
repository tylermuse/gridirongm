/**
 * Football save slots follow the account (src/lib/saves/cloudSlots.ts).
 *
 * A player signed in on a laptop and a phone used to see each browser's own
 * five slots. These tests run two "devices" against one in-memory account and
 * check that a slot saved on one shows up, loads, renames and deletes on the
 * other, that old local slots get uploaded without overwriting the account,
 * and that a local save the player didn't delete is never removed.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row { user_id: string; slot: string; payload: string; device_id: string | null; updated_at: string }

const table = new Map<string, Row>();
let signedIn = true;

vi.mock('../../packages/core/src/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'user-1' } : null } }) },
    from: () => ({
      upsert: async (row: Row) => {
        table.set(row.slot, { ...row });
        return { error: null };
      },
      delete: () => {
        const filters: ((r: Row) => boolean)[] = [];
        const chain = {
          eq: (col: keyof Row, val: string) => { filters.push(r => r[col] === val); return chain; },
          then: (resolve: (v: unknown) => void) => {
            for (const [k, r] of table) if (filters.every(f => f(r))) table.delete(k);
            resolve({ error: null });
          },
        };
        return chain;
      },
      select: (columns: string) => {
        const filters: ((r: Row) => boolean)[] = [];
        const project = (r: Row) =>
          columns === '*'
            ? r
            : Object.fromEntries(columns.split(',').map(c => c.trim()).map(c => [c, r[c as keyof Row]]));
        const rows = () => [...table.values()].filter(r => filters.every(f => f(r))).map(project);
        const chain = {
          eq: (col: keyof Row, val: string) => { filters.push(r => r[col] === val); return chain; },
          in: (col: keyof Row, vals: string[]) => { filters.push(r => vals.includes(String(r[col]))); return chain; },
          maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({ data: rows(), error: null }),
        };
        return chain;
      },
    }),
  }),
}));

import { getItem, removeItem, setItem } from '@bs/core/storage';
import { setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import {
  cloudMetaKey,
  cloudSlotKey,
  deleteSlot,
  downloadSlot,
  listSlots,
  markSlotSaved,
  renameSlot,
  resolveSlot,
  uploadPendingSlots,
  type SlotMeta,
} from '@/lib/saves/cloudSlots';

function league(abbr: string, wins: number): string {
  return JSON.stringify({
    state: {
      season: 2026,
      userTeamId: 't1',
      teams: [{ id: 't1', abbreviation: abbr, record: { wins, losses: 1 } }],
      players: [{ id: 'p1' }],
    },
    version: 1,
  });
}

// --- two browsers, one account -------------------------------------------

const SLOT_KEYS = [1, 2, 3, 4, 5].flatMap(n => [`gridiron-gm-save-${n}`, `gridiron-gm-save-${n}-name`, `gridiron-gm-save-${n}-meta`]);
const devices: Record<string, { idb: Map<string, string>; ls: Map<string, string> }> = {};
let current = '';

async function useDevice(name: string) {
  if (current) {
    const idb = new Map<string, string>();
    for (const k of SLOT_KEYS) {
      const v = await getItem(k);
      if (v !== null) idb.set(k, v);
    }
    const ls = new Map<string, string>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      ls.set(k, localStorage.getItem(k)!);
    }
    devices[current] = { idb, ls };
  }
  for (const k of SLOT_KEYS) await removeItem(k);
  localStorage.clear();
  const next = devices[name] ?? { idb: new Map(), ls: new Map([['bs-cloud-device-id', `device-${name}`]]) };
  for (const [k, v] of next.idb) await setItem(k, v);
  for (const [k, v] of next.ls) localStorage.setItem(k, v);
  current = name;
}

/** What the Save button does: copy the league into the slot and record it. */
async function saveSlot(n: number, data: string) {
  await setItem(`gridiron-gm-save-${n}`, data);
  await markSlotSaved(n, data);
  await uploadPendingSlots();
  await new Promise(r => setTimeout(r, 0));
}

async function settle() {
  // markSlotSaved uploads in the background; let it finish.
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
}

beforeEach(async () => {
  table.clear();
  signedIn = true;
  for (const k of Object.keys(devices)) delete devices[k];
  current = '';
  await useDevice('laptop');
});

describe('resolveSlot', () => {
  const meta = (o: Partial<SlotMeta>): SlotMeta => ({ v: 1, saveId: 'a', savedAt: 10, name: null, teamAbbr: 'DAL', season: 1, wins: 0, losses: 0, ...o });

  it('shows the account copy over an old local slot with no time', () => {
    const v = resolveSlot(1, meta({ saveId: null, savedAt: 0, teamAbbr: 'NYG' }), meta({}));
    expect(v.source).toBe('cloud');
    expect(v.meta?.teamAbbr).toBe('DAL');
  });
  it('uploads a local slot the account does not have', () => {
    expect(resolveSlot(1, meta({ saveId: null, savedAt: 0 }), null)).toMatchObject({ source: 'local', needsUpload: true });
  });
  it('keeps a newer local save and uploads it', () => {
    expect(resolveSlot(1, meta({ saveId: 'b', savedAt: 20 }), meta({}))).toMatchObject({ source: 'local', needsUpload: true });
  });
  it('treats matching ids as in sync and takes the account name', () => {
    expect(resolveSlot(1, meta({ name: 'old' }), meta({ name: 'Dynasty' }))).toMatchObject({ source: 'local', needsUpload: false, meta: { name: 'Dynasty' } });
  });
  it('hides a copy deleted on another device, unless saved after the delete', () => {
    expect(resolveSlot(1, meta({}), meta({ savedAt: 15, deleted: true })).source).toBe('empty');
    expect(resolveSlot(1, meta({ savedAt: 20, saveId: 'b' }), meta({ savedAt: 15, deleted: true })).source).toBe('local');
  });
});

describe('slots across devices', () => {
  it('a slot saved on the laptop loads on the phone', async () => {
    await saveSlot(2, league('DAL', 9));
    await settle();
    expect(table.has(cloudSlotKey(2))).toBe(true);
    expect(table.get(cloudSlotKey(2))!.payload.startsWith('gz1:') || typeof CompressionStream === 'undefined').toBe(true);

    await useDevice('phone');
    const { account, slots } = await listSlots();
    expect(account).toBe('synced');
    expect(slots[1]).toMatchObject({ source: 'cloud', meta: { teamAbbr: 'DAL', wins: 9 } });

    const json = await downloadSlot(2, slots[1].meta!);
    expect(json).toBe(league('DAL', 9));
    expect(await getItem('gridiron-gm-save-2')).toBe(league('DAL', 9));
    expect((await listSlots()).slots[1]).toMatchObject({ source: 'local', needsUpload: false });
  });

  it('uploads slots saved before sync existed without overwriting the account', async () => {
    // Laptop and phone each hold old, untimed slots.
    await setItem('gridiron-gm-save-1', league('DAL', 9));
    await useDevice('phone');
    await setItem('gridiron-gm-save-1', league('NYG', 2));
    await setItem('gridiron-gm-save-3', league('PHI', 5));

    await useDevice('laptop');
    await uploadPendingSlots();
    await useDevice('phone');
    await uploadPendingSlots();

    const { slots } = await listSlots();
    expect(slots[0]).toMatchObject({ source: 'cloud', meta: { teamAbbr: 'DAL' } }); // laptop got there first
    expect(slots[2]).toMatchObject({ source: 'local', meta: { teamAbbr: 'PHI' }, needsUpload: false });
    // The phone's own slot 1 is hidden, not deleted.
    expect(await getItem('gridiron-gm-save-1')).toBe(league('NYG', 2));

    await useDevice('laptop');
    expect((await listSlots()).slots[2]).toMatchObject({ source: 'cloud', meta: { teamAbbr: 'PHI' } });
  });

  it('a newer save on the phone replaces the slot everywhere', async () => {
    await saveSlot(1, league('DAL', 9));
    await settle();
    await useDevice('phone');
    await new Promise(r => setTimeout(r, 5));
    await saveSlot(1, league('SF', 12));
    await settle();
    await useDevice('laptop');
    expect((await listSlots()).slots[0]).toMatchObject({ source: 'cloud', meta: { teamAbbr: 'SF' } });
  });

  it('rename and delete carry to the other device', async () => {
    await saveSlot(4, league('DAL', 9));
    await settle();
    await useDevice('phone');
    let view = (await listSlots()).slots[3];
    await downloadSlot(4, view.meta!);
    view = (await listSlots()).slots[3];
    await renameSlot(4, 'Dynasty', view);

    await useDevice('laptop');
    view = (await listSlots()).slots[3];
    expect(view.meta?.name).toBe('Dynasty');

    await deleteSlot(4, view.meta);
    expect(table.has(cloudSlotKey(4))).toBe(false);
    expect(table.has(cloudMetaKey(4))).toBe(true); // tombstone

    await useDevice('phone');
    expect((await listSlots()).slots[3].source).toBe('empty');
    // Hidden on the phone, but its copy is still on disk.
    expect(await getItem('gridiron-gm-save-4')).not.toBeNull();
    // And it does not come back from the phone's upload.
    await uploadPendingSlots();
    await useDevice('laptop');
    expect((await listSlots()).slots[3].source).toBe('empty');
  });

  it('does nothing in the cloud when sync is off on the device, or signed out', async () => {
    setCloudSyncEnabled(false);
    await saveSlot(1, league('DAL', 9));
    await settle();
    expect(table.size).toBe(0);
    expect((await listSlots()).account).toBe('off');

    setCloudSyncEnabled(true);
    signedIn = false;
    await saveSlot(2, league('NYG', 2));
    await settle();
    expect(table.size).toBe(0);
    const { account, slots } = await listSlots();
    expect(account).toBe('signed-out');
    expect(slots.map(s => s.source)).toEqual(['local', 'local', 'empty', 'empty', 'empty']);
  });
});
