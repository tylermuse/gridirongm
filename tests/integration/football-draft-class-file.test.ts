/**
 * Draft-class files (docs/college/NEXT-BUILD.md step 12): a class exported by
 * BS College Football imports into a BS Football league on this league's
 * scale, and a file in the old format imports exactly as it did before.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { useGameStore } from '@/lib/engine/store';
import { generateDraftClass, recalculateOvr } from '@/lib/engine/playerGen';
import { DRAFT_SLOT_TARGET_OVR, REMAP_TOLERANCE, describeSource, readDraftClassJson, remapByRank, targetOvrForRank } from '@/lib/engine/draftClassFile';
import type { ImportedProspect, Player, PlayerRatings } from '@/types';
import { resetUsedNames } from '@bs/sport-football/players/names';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { buildDraftClassFile, type DraftClassFile } from '@/../apps/bs-college-football/src/lib/league/draftClass';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { seed, unseed } from '../college/_league';
import { OLD_FILE, describeImported } from './_draftClassFixtures';

const st = () => useGameStore.getState();
const SLOTS = [1, 32, 100, 224];
/** What importing OLD_FILE produced before this change, with Math.random seeded as below. */
const OLD_FILE_HASH = '80fb09e8b1203c5f52ca3e219a5a7083b74d47bf9160bb44349348913d1bf657';

function exportedClass(): DraftClassFile {
  let state = createLeague({ seed: 11, userProgramId: 'osu', roster: rosterJson as unknown as RosterFile, now: 1_000 });
  for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
  for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
  state = applyPatch(state, advanceOffseason(state)!.patch);
  return buildDraftClassFile(state, 2026, '2027-01-20T00:00:00.000Z')!.file;
}
const imported = (before: Set<string>): Player[] => st().players.filter(p => !before.has(p.id)).sort((a, b) => a.projectedRank! - b.projectedRank!);

describe('draft-class files', () => {
  beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(() => unseed());

  it('an old-format file gives exactly the players it gave before', async () => {
    await st().newLeague('DAL');
    const before = new Set(st().players.map(p => p.id));
    const read = readDraftClassJson(JSON.parse(JSON.stringify(OLD_FILE)))!;
    expect(read.isV1).toBe(false);
    expect(describeSource(read)).toBeNull();
    resetUsedNames(); seed(4242);
    const res = st().importDraftClass(read.prospects as ImportedProspect[], 2031);
    unseed();
    expect(res).toEqual({ count: 40, skipped: 2 });
    const added = st().players.filter(p => !before.has(p.id));
    expect(added.every(p => p.collegeCareer === undefined)).toBe(true);
    expect(createHash('sha256').update(describeImported(added)).digest('hex')).toBe(OLD_FILE_HASH);
  }, 120_000);

  it('reads a v1 file and refuses anything else', () => {
    const file = { format: 'bs-draft-class', version: 1, draftYear: 2027, source: { game: 'bs-college-football', leagueName: 'Ohio State 2026', season: 2026 }, prospects: [{ firstName: 'A', lastName: 'B', position: 'QB' }] };
    const read = readDraftClassJson(file)!;
    expect(read).toMatchObject({ isV1: true, draftYear: 2027 });
    expect(read.prospects).toHaveLength(1);
    expect(describeSource(read)).toBe('From BS College Football: “Ohio State 2026”, 2026 season.');
    for (const bad of [null, 5, 'x', {}, { prospects: [] }, { format: 'other', prospects: [] }, { format: 'bs-draft-class' }]) expect(readDraftClassJson(bad)).toBeNull();
    expect(targetOvrForRank(1)).toBe(DRAFT_SLOT_TARGET_OVR[0]);
    expect(targetOvrForRank(900)).toBe(DRAFT_SLOT_TARGET_OVR[223]);
    expect(DRAFT_SLOT_TARGET_OVR).toHaveLength(224);
    expect([...DRAFT_SLOT_TARGET_OVR].sort((a, b) => b - a)).toEqual([...DRAFT_SLOT_TARGET_OVR]);
  });

  it('the target curve still matches what this game generates', () => {
    const RUNS = 40, sums = SLOTS.map(() => 0);
    seed(7);
    for (let r = 0; r < RUNS; r++) { resetUsedNames(); const cls = generateDraftClass(224); SLOTS.forEach((slot, i) => { sums[i] += cls[slot - 1].ratings.overall; }); }
    unseed();
    const generated = sums.map(s => s / RUNS);
    console.info(`generated class at slots ${SLOTS.join(', ')}: ${generated.map(g => g.toFixed(1)).join(', ')}; targets ${SLOTS.map(s => targetOvrForRank(s)).join(', ')}`);
    SLOTS.forEach((slot, i) => expect(Math.abs(generated[i] - targetOvrForRank(slot))).toBeLessThan(2));
  }, 120_000);

  it('a college class imports on this league\'s scale, in the college game\'s order, with its story', async () => {
    const file = exportedClass();
    const read = readDraftClassJson(JSON.parse(JSON.stringify(file)))!;
    const raw = read.prospects as ImportedProspect[];
    const mapped = remapByRank(raw);
    expect(mapped).toHaveLength(314);
    // Order and identity are kept; ratings keep their shape.
    expect(mapped.map(p => p.id)).toEqual(raw.map(p => p.id));
    const top = raw[0].ratings!, topMapped = mapped[0].ratings!;
    const order = (r: Partial<PlayerRatings>) => Object.keys(r).sort((a, b) => (r[b as keyof PlayerRatings] as number) - (r[a as keyof PlayerRatings] as number) || a.localeCompare(b)).slice(0, 4);
    expect(order(topMapped)).toEqual(order(top));

    await st().newLeague('DAL');
    const year = st().season;
    const before = new Set(st().players.map(p => p.id));
    seed(31);
    const res = st().importDraftClass(mapped, year, 'replace');
    unseed();
    expect(res.count).toBe(314);
    expect(res.skipped).toBe(0);
    const players = imported(before);
    expect(players.map(p => `${p.firstName} ${p.lastName}`)).toEqual(raw.map(p => `${p.firstName} ${p.lastName}`));

    const lines: string[] = [];
    players.forEach((p, i) => {
      const target = targetOvrForRank(i + 1);
      expect(p.ratings.overall).toBe(recalculateOvr(p.ratings, p.position));
      expect(Math.abs(p.ratings.overall - target), `rank ${i + 1} ${p.position} ${p.ratings.overall} vs ${target}`).toBeLessThanOrEqual(REMAP_TOLERANCE);
      expect(p.potential).toBeGreaterThanOrEqual(p.ratings.overall);
      expect(p.draftYear).toBe(year);
      expect(p.teamId).toBeNull();
      if (SLOTS.includes(i + 1)) lines.push(`slot ${i + 1}: college ${raw[i].overall} → ${p.ratings.overall} (target ${target})`);
    });
    console.info(lines.join('; '));
    const avg = (from: number, to: number) => players.slice(from, to).reduce((s, p) => s + p.ratings.overall, 0) / (to - from);
    expect(avg(0, 32)).toBeGreaterThan(avg(96, 128) + 8);

    // The story came with them.
    // Matched by export id: two real players in a class can share a name.
    const byId = new Map(raw.map(p => [p.id, p]));
    const coached = players.filter(p => p.collegeCareer?.coachedByUser);
    expect(coached.length).toBe(raw.filter(p => p.coachedByUser).length);
    expect(coached.length).toBeGreaterThan(0);
    expect(coached.every(p => p.college === 'Ohio State')).toBe(true);
    for (const p of players) {
      const from = byId.get(p.collegeCareer?.exportId)!;
      expect(from).toBeTruthy();
      expect(p.college).toBe(from.college);
      expect(p.collegeStats).toEqual(from.collegeStats);
      expect(p.collegeCareer?.stars).toBe(from.stars);
      if (from.height) expect(p.height).toBe(from.height);
      if (from.weight) expect(p.weight).toBe(from.weight);
      expect(!!p.heismanWinner).toBe(!!from.heismanWinner);
    }
    expect(players.some(p => p.collegeCareer?.awards?.length)).toBe(true);
  }, 300_000);

  it('with the re-map off, ratings come in as the file has them', async () => {
    const raw = readDraftClassJson(exportedClass())!.prospects as ImportedProspect[];
    await st().newLeague('DAL');
    const before = new Set(st().players.map(p => p.id));
    st().importDraftClass(raw, st().season, 'replace');
    const players = imported(before);
    expect(players[0].ratings.overall).toBe(raw[0].overall);
    expect(players.slice(0, 32).reduce((s, p) => s + p.ratings.overall, 0) / 32).toBeGreaterThan(75);
  }, 300_000);

  it('re-mapping leaves a prospect already near his slot alone, and handles files without ratings or ranks', () => {
    const near: ImportedProspect = { firstName: 'A', lastName: 'B', position: 'QB', overall: 73, potential: 80, rank: 1 };
    expect(remapByRank([near])[0]).toEqual(near);
    const [high, low] = remapByRank([{ firstName: 'A', lastName: 'B', position: 'WR', overall: 95, potential: 99 }, { firstName: 'C', lastName: 'D', position: 'CB', overall: 40 }]);
    expect(high).toMatchObject({ rank: 1, overall: Math.round(targetOvrForRank(1) + REMAP_TOLERANCE - 0.5) });
    expect(high.potential).toBeLessThan(99);
    expect(low).toMatchObject({ rank: 2, overall: Math.round(targetOvrForRank(2) - REMAP_TOLERANCE + 0.5) });
  });
});
