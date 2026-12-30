/**
 * BS College Football league model (BUILD-SPEC Phase 2 item 7): creation from
 * the real roster and from nothing, the local database, and the cloud snapshot.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { PROGRAMS } from '@/../apps/bs-college-football/src/lib/data/programs';
import { createLeague, starterOvr, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { deleteLeague, listLeagues, loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { decodeLeague, encodeLeague, fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { applyPatch, mergePatches } from '@/../apps/bs-college-football/src/lib/league/patch';
import { migrateLeague } from '@/../apps/bs-college-football/src/lib/league/migrate';
import { rngFor } from '@/../apps/bs-college-football/src/lib/league/random';
import { buildIndex } from '@/../apps/bs-college-football/src/lib/store/leagueStore';
import { ROSTER_QUOTA, SCHEMA_VERSION, type CollegePlayer, type LeagueState, type Program } from '@/../apps/bs-college-football/src/lib/league/types';
import { simulateGame } from '@bs/sport-football/sim/simulate';
import { COLLEGE_RULES } from '@bs/sport-football/sim/ruleSet';
import { POSITIONS, type SimPlayer, type SimTeam } from '@bs/sport-football/types';

const roster = rosterJson as unknown as RosterFile;
const byId = (league: LeagueState) => new Map(league.players.map(p => [p.id, p]));
/** Deep equality by serialized form: toEqual on 11,730 players takes tens of seconds. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const squad = (league: LeagueState, programId: string) => league.players.filter(p => p.teamId === programId);

// The engines must accept the college shapes as they are.
type Assert<T extends true> = T;
export type PlayerFitsSim = Assert<CollegePlayer extends SimPlayer ? true : false>;
export type ProgramFitsSim = Assert<Program extends SimTeam ? true : false>;

let real: LeagueState;
let generated: LeagueState;
beforeAll(() => {
  real = createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 });
  generated = createLeague({ seed: 2026, userProgramId: 'bois', season: 2030 });
});

describe('createLeague from the real roster', () => {
  it('builds 138 programs with exactly the position quota each', () => {
    expect(real.programs).toHaveLength(138);
    expect(real.players).toHaveLength(138 * 85);
    for (const program of real.programs) {
      const players = squad(real, program.id);
      for (const position of POSITIONS) {
        expect(players.filter(p => p.position === position), `${program.school} ${position}`).toHaveLength(ROSTER_QUOTA[position]);
        expect(program.depthChart[position]).toHaveLength(ROSTER_QUOTA[position]);
      }
    }
  });

  it('keeps real players and fills only what the real roster is short of', () => {
    const realCount = real.players.filter(p => p.real).length;
    expect(realCount).toBeGreaterThan(138 * 85 * 0.9);
    expect(real.meta.rosterSource).toBe('real');
    expect(real.meta.season).toBe(roster.season);
    // A player kept from the file carries the file's name, class and stars.
    const [firstName, lastName] = roster.programs.bois[0];
    const inFile = new Set(roster.programs.bois.map(r => `${r[0]} ${r[1]}`));
    expect(inFile.has(`${firstName} ${lastName}`)).toBe(true);
    for (const p of squad(real, 'bois').filter(x => x.real)) expect(inFile.has(`${p.firstName} ${p.lastName}`)).toBe(true);
  });

  it('gives every player short unique ids and a complete record', () => {
    const ids = new Set(real.players.map(p => p.id));
    expect(ids.size).toBe(real.players.length);
    expect(Math.max(...real.players.map(p => p.id.length))).toBeLessThanOrEqual(4);
    expect(real.meta.nextId).toBeGreaterThan(real.players.length);
    expect(real.meta.id).toBe('l1ka');
    for (const p of real.players) {
      expect(p.ratings.overall).toBeGreaterThanOrEqual(20);
      expect(p.ratings.overall).toBeLessThanOrEqual(99);
      expect(p.subPosition).toBeTruthy();
      expect(p.height).toMatch(/^\d'\d{1,2}"$/);
      expect(p.age).toBeGreaterThanOrEqual(18);
      expect(p.age).toBeLessThanOrEqual(21);
    }
  });

  it('spreads talent the way the Phase 0 spike measured scoring on', () => {
    const players = byId(real);
    const ovr = real.programs.map(p => starterOvr(p, players)).sort((a, b) => b - a);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    if (process.env.COLLEGE_CALIBRATION_REPORT) console.log('starter OVR top10 / mean / bottom10', mean(ovr.slice(0, 10)).toFixed(1), mean(ovr).toFixed(1), mean(ovr.slice(-10)).toFixed(1), 'best', ovr[0].toFixed(1), 'worst', ovr[137].toFixed(1));
    expect(mean(ovr.slice(0, 10))).toBeGreaterThan(70);
    expect(mean(ovr.slice(0, 10))).toBeLessThan(76);
    expect(mean(ovr.slice(-10))).toBeGreaterThan(52);
    expect(mean(ovr.slice(-10))).toBeLessThan(58);
    expect(mean(ovr)).toBeGreaterThan(60);
    expect(mean(ovr)).toBeLessThan(67);
  });

  it('is the same league for the same seed, and a different one for another', () => {
    expect(same(createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 }), real)).toBe(true);
    const other = createLeague({ seed: 7, userProgramId: 'bois', roster, now: 1_000 });
    expect(other.players.map(p => p.ratings.overall)).not.toEqual(real.players.map(p => p.ratings.overall));
  });

  it('leaves Math.random alone', () => {
    const before = Math.random;
    createLeague({ seed: 1, userProgramId: 'bois' });
    expect(Math.random).toBe(before);
  });

  it('rejects a program that does not exist', () => {
    expect(() => createLeague({ seed: 1, userProgramId: 'nope' })).toThrow(/unknown program/);
  });
});

describe('createLeague with no roster file', () => {
  it('generates every player and still fills every quota', () => {
    expect(generated.meta.rosterSource).toBe('generated');
    expect(generated.meta.season).toBe(2030);
    expect(generated.players).toHaveLength(138 * 85);
    expect(generated.players.some(p => p.real)).toBe(false);
    for (const program of generated.programs) {
      const names = squad(generated, program.id).map(p => `${p.firstName} ${p.lastName}`);
      expect(new Set(names).size, `${program.school} has duplicate names`).toBe(names.length);
    }
  });
});

describe('the engines take a college league as it is', () => {
  it('plays a game between two programs under the college rules', () => {
    const [home, away] = [real.programs[0], real.programs[1]];
    const result = simulateGame(
      { id: 'g1', week: 1, season: real.meta.season, homeTeamId: home.id, awayTeamId: away.id, homeScore: 0, awayScore: 0, played: false, playerStats: {} },
      squad(real, home.id), squad(real, away.id), 0, 0, 0, false, false, undefined, home.depthChart, away.depthChart, COLLEGE_RULES,
    );
    expect(result.played).toBe(true);
    expect(result.homeScore).not.toBe(result.awayScore);
    expect(Object.keys(result.playerStats).length).toBeGreaterThan(40);
  });
});

describe('local database', () => {
  it('saves a league as rows and loads the same league back', async () => {
    await saveLeague(real);
    const loaded = await loadLeague(real.meta.id);
    expect(loaded).not.toBeNull();
    const sort = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(loaded!.meta).toEqual(real.meta);
    expect(same(sort(loaded!.players), sort(real.players))).toBe(true);
    expect(same(sort(loaded!.programs), sort(real.programs))).toBe(true);
    expect(loaded!.standings).toHaveLength(138);
    expect(await loadLeague('missing')).toBeNull();
  });

  it('writes only the rows it is given', async () => {
    const one = { ...real.standings[0], wins: 1, pointsFor: 31 };
    await saveChanges(real.meta.id, { standings: [one], meta: { ...real.meta, week: 1, updatedAt: 2_000 } });
    const loaded = (await loadLeague(real.meta.id))!;
    expect(loaded.meta.week).toBe(1);
    expect(loaded.standings.find(s => s.programId === one.programId)!.wins).toBe(1);
    expect(loaded.standings.filter(s => s.wins > 0)).toHaveLength(1);
    expect(loaded.players).toHaveLength(real.players.length);
  });

  it('lists leagues newest first and deletes one without touching another', async () => {
    // Two programs are enough to show one league's rows go and the other's stay.
    const keep = new Set(generated.programs.slice(0, 2).map(p => p.id));
    const second: LeagueState = {
      meta: { ...generated.meta, id: 'second', updatedAt: 5_000 },
      programs: generated.programs.filter(p => keep.has(p.id)), standings: generated.standings.filter(s => keep.has(s.programId)),
      players: generated.players.filter(p => keep.has(p.teamId!)), playerSeasonStats: [], games: [], boxScores: [], history: [], recruits: [], boards: [],
    };
    await saveLeague(second);
    expect((await listLeagues()).map(l => l.id)).toEqual(['second', real.meta.id]);
    await deleteLeague('second');
    expect(await loadLeague('second')).toBeNull();
    expect((await loadLeague(real.meta.id))!.players).toHaveLength(real.players.length);
  });
});

describe('patches', () => {
  it('apply the same way in memory and on disk, and deleted players stay deleted after a reload', async () => {
    // Two programs are enough, and the test database is slow at overwriting a whole league.
    const keep = new Set(['bois', 'ala']);
    const small: LeagueState = {
      meta: { ...real.meta, id: 'small' },
      programs: real.programs.filter(p => keep.has(p.id)), standings: real.standings.filter(s => keep.has(s.programId)),
      players: real.players.filter(p => keep.has(p.teamId!)), playerSeasonStats: [], games: [], boxScores: [], history: [], recruits: [], boards: [],
    };
    await saveLeague(small);
    const [gone, changed] = squad(small, 'bois');
    const patch = {
      meta: { ...small.meta, week: 3, updatedAt: 9_000 },
      players: [{ ...changed, mood: 12 }],
      deletePlayers: [gone.id],
      standings: [{ ...small.standings[0], wins: 2 }],
      playerSeasonStats: [{ playerId: changed.id, season: small.meta.season, teamId: 'bois', gamesPlayed: 1 }],
    };
    const inMemory = applyPatch(small, patch);
    await saveChanges('small', patch);
    const onDisk = (await loadLeague('small'))!;
    for (const league of [inMemory, onDisk]) {
      expect(league.players).toHaveLength(169);
      expect(league.players.some(p => p.id === gone.id)).toBe(false);
      expect(league.players.find(p => p.id === changed.id)!.mood).toBe(12);
      expect(league.meta.week).toBe(3);
      expect(league.standings.filter(s => s.wins === 2)).toHaveLength(1);
      expect(league.playerSeasonStats).toHaveLength(1);
    }
    const sort = (l: LeagueState) => JSON.stringify([...l.players].sort((a, b) => a.id.localeCompare(b.id)));
    expect(sort(onDisk)).toBe(sort(inMemory));
    // The league the patch was applied to is not modified.
    expect(small.players.some(p => p.id === gone.id)).toBe(true);
    expect(small.meta.week).toBe(0);
  });

  it('merge, the later one winning on the same row', () => {
    const p = real.players[0];
    const merged = mergePatches({ players: [{ ...p, mood: 1 }], deletePlayers: ['a'] }, { players: [{ ...p, mood: 2 }], deletePlayers: ['b'] });
    expect(merged.players).toHaveLength(1);
    expect(merged.players![0].mood).toBe(2);
    expect(merged.deletePlayers).toEqual(['a', 'b']);
    expect(merged.meta).toBeUndefined();
  });
});

describe('a league saved by version 1 of the game', () => {
  const v1 = (): LeagueState => ({
    ...real,
    meta: { ...real.meta, id: 'old', schemaVersion: 1 },
    players: squad(real, 'bois').map(p => ({ ...p, redshirted: false }) as CollegePlayer),
    programs: real.programs, standings: [], playerSeasonStats: [], games: [], boxScores: [], history: [], recruits: [], boards: [],
  });

  it('is brought up to date: no redshirt field, current schema version', () => {
    const migrated = migrateLeague(v1())!;
    expect(migrated.state.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.state.players.some(p => 'redshirted' in p)).toBe(false);
    expect(migrated.state.players).toHaveLength(85);
    // It also gets the schedule it never had, the same one each time.
    expect(migrated.state.games).toHaveLength(828);
    expect(JSON.stringify(migrateLeague(v1())!.patch.games)).toBe(JSON.stringify(migrated.patch.games));
    expect(migrateLeague(migrated.state)).toBeNull();
    expect(migrateLeague(real)).toBeNull();
  });

  it('opens from the browser database and is written back migrated', async () => {
    const old = v1();
    await saveChanges(old.meta.id, old);
    const first = (await loadLeague('old'))!;
    expect(first.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(first.players.some(p => 'redshirted' in p)).toBe(false);
    const again = (await loadLeague('old'))!;
    expect(again.games.map(g => g.id).sort()).toEqual(first.games.map(g => g.id).sort());
    expect(again.games).toHaveLength(828);
    expect(again.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(again.players).toHaveLength(85);
  });

  it('opens from a snapshot', () => {
    const state = fromSnapshotJson(toSnapshotJson(v1()));
    expect(state.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.players.some(p => 'redshirted' in p)).toBe(false);
  });
});

describe('store index and random streams', () => {
  it('indexes every player and each program\'s roster', () => {
    const index = buildIndex(real);
    expect(index.playersById.size).toBe(real.players.length);
    expect(index.programsById.size).toBe(138);
    for (const p of real.programs) expect(index.rosterByProgram.get(p.id)).toHaveLength(85);
    for (const p of real.programs) expect(index.gamesByProgram.get(p.id)).toHaveLength(12);
    expect([...index.gamesByWeek.values()].reduce((n, g) => n + g.length, 0)).toBe(828);
  });

  it('rngFor gives the same stream for the same action and a different one otherwise', () => {
    const draw = (...a: Parameters<typeof rngFor>) => { const r = rngFor(...a); return [r(), r(), r()].join(); };
    expect(draw(7, 2026, 5, 'sim')).toBe(draw(7, 2026, 5, 'sim'));
    const others = [draw(8, 2026, 5, 'sim'), draw(7, 2027, 5, 'sim'), draw(7, 2026, 6, 'sim'), draw(7, 2026, 5, 'injuries')];
    expect(new Set([draw(7, 2026, 5, 'sim'), ...others]).size).toBe(5);
  });
});

describe('cloud snapshot', () => {
  it('round-trips through JSON and through the upload encoding', async () => {
    expect(same(fromSnapshotJson(toSnapshotJson(real)), real)).toBe(true);
    expect(same(await decodeLeague(await encodeLeague(real)), real)).toBe(true);
    expect(() => fromSnapshotJson('{"players":[]}')).toThrow(/Not a BS College Football league/);
  });

  it('a new league uploads at under 2 MB (budget: under 5 MB after 10 seasons)', async () => {
    const json = toSnapshotJson(real);
    const uploaded = await encodeLeague(real);
    const mb = (n: number) => Math.round((n / 1048576) * 100) / 100;
    console.log(`new league: ${mb(json.length)} MB of JSON, ${mb(uploaded.length)} MB uploaded, ${real.players.length} players`);
    // Guard against the snapshot quietly growing. The spike's season-1 figure for this shape was 1.26 MB.
    expect(uploaded.startsWith('gz1:') ? uploaded.length : Infinity).toBeLessThan(2 * 1048576);
    // Short ids, not uuids (decision 12).
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
});

describe('programs data', () => {
  it('has 138 programs with a prestige and a roster each', () => {
    expect(PROGRAMS).toHaveLength(138);
    for (const p of PROGRAMS) {
      expect(p.prestige).toBeGreaterThanOrEqual(25);
      expect(p.prestige).toBeLessThanOrEqual(95);
      expect(roster.programs[p.id]?.length ?? 0, `${p.school} has no real roster`).toBeGreaterThan(60);
    }
  });
});
