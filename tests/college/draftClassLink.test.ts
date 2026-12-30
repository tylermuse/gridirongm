/**
 * Account link (docs/college/NEXT-BUILD.md step 13): a class exported in the
 * college game is saved to the signed-in user's draft_classes rows and read
 * back by BS Football. Supabase is replaced by an in-memory table that applies
 * the same rules as the migration (one row per user, league and draft year;
 * a user only ever sees their own rows); the real gzip + base64 encoding runs.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

interface Row { id: string; user_id: string; league_id: string; league_name: string; season: number; draft_year: number; payload: string; created_at: string }
const db = { rows: [] as Row[], user: 'user-a' as string | null, configured: true, tableExists: true, nextId: 1 };

vi.mock('@bs/core/supabase/client', () => ({
  createClient: () => {
    if (!db.configured) return null;
    const missing = { data: null, error: { message: 'relation "public.draft_classes" does not exist' } };
    return {
      auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null } }) },
      from: (table: string) => {
        if (table !== 'draft_classes') throw new Error(`unexpected table ${table}`);
        return {
          upsert: async (row: Omit<Row, 'id'>, opts: { onConflict: string }) => {
            if (!db.tableExists) return missing;
            // Row-level security: with check (auth.uid() = user_id).
            if (row.user_id !== db.user) return { data: null, error: { message: 'new row violates row-level security policy' } };
            expect(opts.onConflict).toBe('user_id,league_id,draft_year');
            const at = db.rows.findIndex(r => r.user_id === row.user_id && r.league_id === row.league_id && r.draft_year === row.draft_year);
            if (at >= 0) db.rows[at] = { ...db.rows[at], ...row }; else db.rows.push({ id: `row-${db.nextId++}`, ...row });
            return { data: null, error: null };
          },
          select: (cols: string) => {
            const filters: [keyof Row, unknown][] = [];
            // Row-level security: using (auth.uid() = user_id).
            const visible = () => db.rows.filter(r => r.user_id === db.user && filters.every(([k, v]) => r[k] === v));
            const pick = (r: Row) => Object.fromEntries(cols.split(',').map(c => c.trim()).map(c => [c, r[c as keyof Row]]));
            const q = {
              eq: (k: keyof Row, v: unknown) => { filters.push([k, v]); return q; },
              order: (k: keyof Row, o: { ascending: boolean }) => ({
                limit: async (n: number) => db.tableExists
                  ? { data: visible().sort((a, b) => (o.ascending ? 1 : -1) * String(a[k]).localeCompare(String(b[k]))).slice(0, n).map(pick), error: null }
                  : missing,
              }),
              maybeSingle: async () => (db.tableExists ? { data: visible().map(pick)[0] ?? null, error: null } : missing),
            };
            return q;
          },
        };
      },
    };
  },
}));

import { MAX_DRAFT_CLASS_CHARS, listDraftClasses, loadDraftClass, saveDraftClass } from '@bs/core/supabase/draft-classes';
import { readDraftClassJson } from '@/lib/engine/draftClassFile';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { buildDraftClassFile, type DraftClassFile } from '@/../apps/bs-college-football/src/lib/league/draftClass';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { seed, unseed } from './_league';

let exported: DraftClassFile | null = null;
function classFile(): DraftClassFile {
  if (exported) return exported;
  seed(5);
  let state = createLeague({ seed: 11, userProgramId: 'osu', roster: rosterJson as unknown as RosterFile, now: 1_000 });
  for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
  for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
  state = applyPatch(state, advanceOffseason(state)!.patch);
  unseed();
  return (exported = buildDraftClassFile(state, 2026, '2027-01-20T00:00:00.000Z')!.file);
}
const input = (file: DraftClassFile, over: Partial<{ leagueId: string; leagueName: string }> = {}) => ({
  leagueId: over.leagueId ?? 'lg1', leagueName: over.leagueName ?? 'Ohio State 2026', season: 2026, draftYear: file.draftYear, json: JSON.stringify(file),
});

describe('draft class account link', () => {
  beforeEach(() => { Object.assign(db, { rows: [], user: 'user-a', configured: true, tableExists: true, nextId: 1 }); });

  it('saves a signed-in export and BS Football reads the same file back', async () => {
    const file = classFile();
    expect(await saveDraftClass(input(file))).toEqual({ ok: true });
    expect(db.rows).toHaveLength(1);
    const json = JSON.stringify(file);
    console.info(`draft class: ${file.prospects.length} players, ${(json.length / 1024).toFixed(0)} KB as JSON, ${(db.rows[0].payload.length / 1024).toFixed(0)} KB stored`);
    expect(db.rows[0].payload.length).toBeLessThan(MAX_DRAFT_CLASS_CHARS / 10);

    const list = await listDraftClasses();
    expect(list).toEqual([{ id: 'row-1', leagueId: 'lg1', leagueName: 'Ohio State 2026', season: 2026, draftYear: 2027, createdAt: db.rows[0].created_at }]);
    const back = await loadDraftClass(list[0].id);
    expect(back).toBe(json);
    const read = readDraftClassJson(JSON.parse(back!))!;
    expect(read.isV1).toBe(true);
    expect(read.prospects).toHaveLength(file.prospects.length);
  }, 120_000);

  it('keeps one row per league and draft year, and lists newest first', async () => {
    const file = classFile();
    await saveDraftClass(input(file));
    await new Promise(r => setTimeout(r, 5));
    await saveDraftClass(input(file, { leagueName: 'Renamed' }));
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].league_name).toBe('Renamed');
    await new Promise(r => setTimeout(r, 5));
    await saveDraftClass(input(file, { leagueId: 'lg2', leagueName: 'Second league' }));
    await new Promise(r => setTimeout(r, 5));
    await saveDraftClass({ ...input(file), season: 2027, draftYear: 2028 });
    expect(db.rows).toHaveLength(3);
    expect((await listDraftClasses()).map(c => `${c.leagueId}:${c.draftYear}`)).toEqual(['lg1:2028', 'lg2:2027', 'lg1:2027']);
  }, 120_000);

  it('another account sees and loads nothing', async () => {
    await saveDraftClass(input(classFile()));
    const id = db.rows[0].id;
    db.user = 'user-b';
    expect(await listDraftClasses()).toEqual([]);
    expect(await loadDraftClass(id)).toBeNull();
  }, 120_000);

  it('signed out, not configured, or before the migration: plain results, never a throw', async () => {
    const file = classFile();
    db.user = null;
    expect(await saveDraftClass(input(file))).toEqual({ ok: false, reason: 'signed-out' });
    expect(await listDraftClasses()).toEqual([]);
    expect(await loadDraftClass('row-1')).toBeNull();
    db.user = 'user-a'; db.configured = false;
    expect(await saveDraftClass(input(file))).toEqual({ ok: false, reason: 'signed-out' });
    expect(await listDraftClasses()).toEqual([]);
    db.configured = true; db.tableExists = false;
    expect(await saveDraftClass(input(file))).toEqual({ ok: false, reason: 'failed' });
    expect(await listDraftClasses()).toEqual([]);
    expect(await loadDraftClass('row-1')).toBeNull();
    expect(db.rows).toHaveLength(0);
  }, 120_000);

  it('refuses a payload over the cap without sending it', async () => {
    // Random text does not compress, so this stays over the cap after gzip.
    let big = ''; seed(3); while (big.length < MAX_DRAFT_CLASS_CHARS * 1.2) big += Math.random().toString(36).slice(2); unseed();
    expect(await saveDraftClass({ leagueId: 'lg1', leagueName: 'x', season: 2026, draftYear: 2027, json: big })).toEqual({ ok: false, reason: 'too-large' });
    expect(db.rows).toHaveLength(0);
  }, 120_000);
});
