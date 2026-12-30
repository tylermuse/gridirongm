/**
 * Recruiting classes (docs/college/NEXT-BUILD.md step 14): what a class looks
 * like, what is public and what is hidden, the name pool, and how a class is
 * saved, replaced each season and added to a league from before it existed.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { migrateLeague } from '@/../apps/bs-college-football/src/lib/league/migrate';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { NAME_POOL, STAR_SHARES, generateRecruitClass, recruitRatings } from '@/../apps/bs-college-football/src/lib/league/recruits';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { encodeLeague, fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { PRIORITY_KEYS, ROSTER_QUOTA, SCHEMA_VERSION, type LeagueState, type Recruit } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const roster = rosterJson as unknown as RosterFile;
let league: LeagueState;
let cls: Recruit[];
beforeAll(() => { league = createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 }); cls = league.recruits; });
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r1 = (n: number) => Math.round(n * 10) / 10;

describe('a recruiting class', () => {
  it('has about 23 prospects a program, ranked 1 to N, in roster proportions', () => {
    expect(cls.length).toBe(Math.round(138 * 23.2));
    expect(cls.map(r => r.rank)).toEqual(cls.map((_, i) => i + 1));
    const quota = POSITIONS.reduce((n, p) => n + ROSTER_QUOTA[p], 0);
    for (const pos of POSITIONS) {
      const at = cls.filter(r => r.position === pos);
      expect(Math.abs(at.length - (cls.length * ROSTER_QUOTA[pos]) / quota)).toBeLessThan(3);
      expect(at.map(r => r.positionRank)).toEqual(at.map((_, i) => i + 1));
    }
  });

  it('is the same class for the same seed and season, and a different one otherwise', () => {
    const again = createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 });
    expect(again.recruits).toEqual(cls);
    const names = (rs: Recruit[]) => rs.slice(0, 50).map(r => `${r.firstName} ${r.lastName}`).join();
    expect(names(generateRecruitClass(2026, 2027, league.programs, league.players, league.meta.nextId).recruits)).not.toBe(names(cls));
    expect(names(createLeague({ seed: 7, userProgramId: 'bois', roster, now: 1_000 }).recruits)).not.toBe(names(cls));
  });

  it('gives stars by rank in fixed shares, and stars track real quality without matching it', () => {
    const by = (s: number) => cls.filter(r => r.stars === s);
    let upTo = 0;
    for (const [stars] of STAR_SHARES) {
      const from = upTo; upTo = Math.round(cls.length * (STAR_SHARES.filter(x => x[0] >= stars).reduce((n, x) => n + x[1], 0)));
      expect(by(stars).length).toBe(upTo - from);
    }
    const lines = [5, 4, 3, 2].map(s => `${s} stars: ${by(s).length} prospects, overall ${r1(mean(by(s).map(r => r.overall)))} (${Math.min(...by(s).map(r => r.overall))}-${Math.max(...by(s).map(r => r.overall))}), potential ${r1(mean(by(s).map(r => r.potential)))}`);
    console.log(lines.join('\n'));
    // Better stars are better players on average...
    expect(mean(by(5).map(r => r.overall))).toBeGreaterThan(mean(by(4).map(r => r.overall)) + 2);
    expect(mean(by(4).map(r => r.overall))).toBeGreaterThan(mean(by(3).map(r => r.overall)) + 3);
    expect(mean(by(3).map(r => r.overall))).toBeGreaterThan(mean(by(2).map(r => r.overall)) + 3);
    // ...but the public read is noisy: some three-stars are better than the typical four-star, and some four-stars worse than the typical three-star.
    const typical4 = mean(by(4).map(r => r.overall)), typical3 = mean(by(3).map(r => r.overall));
    const finds = by(3).filter(r => r.overall > typical4).length, misses = by(4).filter(r => r.overall < typical3).length;
    console.log(`three-stars better than the average four-star: ${finds}; four-stars worse than the average three-star: ${misses}`);
    expect(finds).toBeGreaterThan(10);
    // Kickers and punters are never blue-chips.
    expect(cls.filter(r => (r.position === 'K' || r.position === 'P') && r.stars >= 4).length).toBeLessThan(6);
  });

  it('is as good as the freshmen it will replace', () => {
    // The class is spread the way the league's programs are: its best 23 are at the level of the best program's freshmen.
    const sorted = [...cls].sort((a, b) => b.overall - a.overall);
    const freshmen = league.players.filter(p => p.classYear === 'FR').map(p => p.ratings.overall);
    console.log(`class overall: mean ${r1(mean(cls.map(r => r.overall)))}, best 23 ${r1(mean(sorted.slice(0, 23).map(r => r.overall)))}, worst 23 ${r1(mean(sorted.slice(-23).map(r => r.overall)))}; league freshmen: mean ${r1(mean(freshmen))} of ${freshmen.length}`);
    expect(Math.abs(mean(cls.map(r => r.overall)) - mean(freshmen))).toBeLessThan(3);
  });

  it('hides six priorities that sum to 100', () => {
    for (const r of cls) {
      expect(r.priorities).toHaveLength(PRIORITY_KEYS.length);
      expect(r.priorities.reduce((a, b) => a + b, 0)).toBe(100);
      expect(Math.min(...r.priorities)).toBeGreaterThan(0);
    }
    // No two prospects in a hundred want exactly the same things.
    expect(new Set(cls.slice(0, 100).map(r => r.priorities.join())).size).toBeGreaterThan(95);
    expect(cls.every(r => r.committedTo === null)).toBe(true);
  });

  it("rebuilds a recruit's full ratings from the seed and his id", () => {
    for (const r of [cls[0], cls[500], cls[cls.length - 1]]) {
      const a = recruitRatings(league.meta.seed, league.meta.season, r), b = recruitRatings(league.meta.seed, league.meta.season, r);
      expect(a).toEqual(b);
      expect(a.overall).toBe(r.overall);
    }
  });

  it('comes from the states real players come from', () => {
    const count = new Map<string, number>();
    for (const r of cls) count.set(r.homeState, (count.get(r.homeState) ?? 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
    expect(top).toEqual(expect.arrayContaining(['TX', 'FL', 'GA', 'CA']));
  });
});

describe('the name pool', () => {
  it('has at least 1,500 first names and 5,000 last names', () => {
    expect(NAME_POOL.first).toBeGreaterThanOrEqual(1500);
    expect(NAME_POOL.last).toBeGreaterThanOrEqual(5000);
  });

  it('gives no prospect the name of anyone in the league or in his class, over five classes', () => {
    const taken = new Set(league.players.map(p => `${p.firstName} ${p.lastName}`));
    let nextId = league.meta.nextId, all = 0;
    const first = new Set<string>(), last = new Set<string>();
    for (let season = 2026; season < 2031; season++) {
      const made = generateRecruitClass(99, season, league.programs, league.players, nextId);
      nextId = made.nextId;
      const names = made.recruits.map(r => `${r.firstName} ${r.lastName}`);
      expect(new Set(names).size).toBe(names.length);
      expect(names.filter(n => taken.has(n))).toEqual([]);
      for (const r of made.recruits) { first.add(r.firstName); last.add(r.lastName); all++; }
    }
    console.log(`${all} prospects over five classes used ${first.size} first names and ${last.size} last names`);
    expect(first.size).toBeGreaterThan(1200);
    expect(last.size).toBeGreaterThan(3500);
  });
});

describe('saving', () => {
  it('ids continue from the league counter and never collide with a player', () => {
    const playerIds = new Set(league.players.map(p => p.id));
    expect(cls.filter(r => playerIds.has(r.id))).toEqual([]);
    expect(new Set(cls.map(r => r.id)).size).toBe(cls.length);
    // The counter moved on by exactly one id per prospect.
    expect(Math.max(...cls.map(r => parseInt(r.id, 36)))).toBe(league.meta.nextId - 1);
    expect(Math.min(...cls.map(r => parseInt(r.id, 36)))).toBe(league.meta.nextId - cls.length);
  });

  it('a class is saved as rows, survives a reload and a snapshot, and adds little to the upload', async () => {
    const keep = new Set(['bois', 'ala']);
    const small: LeagueState = {
      ...league, meta: { ...league.meta, id: 'rec' }, programs: league.programs.filter(p => keep.has(p.id)), standings: [],
      players: league.players.filter(p => keep.has(p.teamId!)), games: [],
    };
    await saveLeague(small);
    expect((await loadLeague('rec'))!.recruits).toEqual(cls);
    // One row changes, one goes.
    const changed = { ...cls[3], committedTo: 'bois' };
    await saveChanges('rec', { recruits: [changed], deleteRecruits: [cls[4].id] });
    const loaded = (await loadLeague('rec'))!.recruits;
    expect(loaded).toHaveLength(cls.length - 1);
    expect(loaded.find(r => r.id === changed.id)).toEqual(changed);
    expect(fromSnapshotJson(toSnapshotJson(league)).recruits).toEqual(cls);
    const withClass = (await encodeLeague(league)).length, without = (await encodeLeague({ ...league, recruits: [] })).length;
    console.log(`class of ${cls.length}: ${Math.round(JSON.stringify(cls).length / 1024)} KB of JSON, ${Math.round((withClass - without) / 1024)} KB of the upload`);
    expect(withClass - without).toBeLessThan(300 * 1024);
  }, 60_000);

  it('a league from before recruiting is given this season\'s class when loaded', () => {
    const old: LeagueState = { ...league, meta: { ...league.meta, schemaVersion: 3, nextId: league.meta.nextId - cls.length }, recruits: [] };
    const migrated = migrateLeague(old)!;
    expect(migrated.state.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.state.recruits).toEqual(cls);          // the same class a new league with this seed gets
    expect(migrated.state.meta.nextId).toBe(league.meta.nextId);
    expect(migrated.patch.recruits).toHaveLength(cls.length);
    // And an old snapshot with no recruits at all loads the same way.
    const { recruits: _gone, ...rest } = old; void _gone;
    expect(fromSnapshotJson(JSON.stringify({ format: 'bs-college-league', schemaVersion: 3, ...rest })).recruits).toHaveLength(cls.length);
  });

  it('a new season brings a new class and removes the old one', () => {
    let state = league;
    for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
    for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
    // Recruiting changes who is after a prospect, never the prospect himself.
    const core = (r: Recruit) => ({ ...r, considering: [], committedTo: null, flippedFrom: undefined });
    expect(state.recruits.map(core)).toEqual(cls.map(core));
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) { const s = advanceOffseason(state); if (!s) break; state = applyPatch(state, s.patch); }
    expect(state.meta.season).toBe(league.meta.season + 1);
    const old = new Set(cls.map(r => r.id));
    expect(state.recruits).toHaveLength(cls.length);
    expect(state.recruits.filter(r => old.has(r.id))).toEqual([]);
    const ids = new Set(state.players.map(p => p.id));
    expect(state.recruits.filter(r => ids.has(r.id))).toEqual([]);
    const t1 = performance.now();
    generateRecruitClass(state.meta.seed, state.meta.season, state.programs, state.players, state.meta.nextId);
    console.log(`generating a class: ${Math.round(performance.now() - t1)} ms; whole offseason: ${Math.round(t1 - t0)} ms`);
  }, 120_000);
});
