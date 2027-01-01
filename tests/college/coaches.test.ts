/**
 * Coaches (step 19): staffs, their effect on development and recruiting, the
 * winter carousel, job offers, and the player being fired.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import coachesJson from '@/../apps/bs-college-football/src/lib/data/coaches.json';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import {
  FIRE_AFTER, HIRES_PER_WINTER, STAFF_ROLES, WELL_UNDER, candidatesFor, generateStaff, coachOf, coachingBonus, expectedWins, fillHeadCoach, hireAssistant, newHeadCoach,
  overUnder, runCarousel, staffOf, staffView, takeJob, teachingScore, weeklyPoints, type CoachesFile,
} from '@/../apps/bs-college-football/src/lib/league/coaches';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { nilView, potOf } from '@/../apps/bs-college-football/src/lib/league/nil';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { inPortal } from '@/../apps/bs-college-football/src/lib/league/portal';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { createRng } from '@/../apps/bs-college-football/src/lib/league/random';
import { boardView, userBoard } from '@/../apps/bs-college-football/src/lib/league/recruiting';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import type { LeaguePatch, LeagueState, Program } from '@/../apps/bs-college-football/src/lib/league/types';

const roster = rosterJson as unknown as RosterFile;
const coaches = coachesJson as unknown as CoachesFile;
const ME = 'bois';
const step = (s: LeagueState) => applyPatch(s, advanceOffseason(s)!.patch);
const ok = (r: { patch: LeaguePatch } | { error: string }) => { if ('error' in r) throw new Error(r.error); return r.patch; };
const err = (r: { patch: LeaguePatch } | { error: string }) => ('error' in r ? r.error : '');
const season = (s: LeagueState) => {
  for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); }
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  return s;
};
const toPreseason = (s: LeagueState) => { while (s.meta.phase !== 'preseason') s = step(s); return s; };
/** The same league with the coach's season rewritten to a given record. */
const withRecord = (s: LeagueState, programId: string, wins: number, losses: number): LeagueState =>
  ({ ...s, standings: s.standings.map(row => (row.programId === programId && row.season === s.meta.season ? { ...row, wins, losses } : row)) });
const me = (s: LeagueState) => s.programs.find(p => p.id === s.meta.userProgramId)!;

let fresh: LeagueState;
let played: LeagueState;    // season one played, before departures
let winter: LeagueState;    // departures done: jobs are open
/** Each winter of a five-season run: the league just after departures. */
const winters: LeagueState[] = [];

beforeAll(() => {
  fresh = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
  played = season(fresh);
  winter = step(played);
  winters.push(winter);
  let s = winter;
  for (let y = 1; y < 5; y++) { s = step(season(toPreseason(s))); winters.push(s); }
}, 600_000);

describe('staffs', () => {
  it('every program has a head coach, two coordinators and seven position coaches, the player\'s included', () => {
    for (const p of fresh.programs) {
      const staff = staffOf(fresh, p);
      expect(Object.keys(staff).sort()).toEqual([...STAFF_ROLES].sort());
      for (const c of Object.values(staff)) {
        expect(c.name).toMatch(/\S \S/);
        expect(c.dev).toBeGreaterThanOrEqual(20); expect(c.dev).toBeLessThanOrEqual(95);
        expect(c.rec).toBeGreaterThanOrEqual(20); expect(c.rec).toBeLessThanOrEqual(95);
        expect(c.age).toBeGreaterThanOrEqual(32); expect(c.since).toBeLessThanOrEqual(fresh.meta.season);
      }
    }
    expect(fresh.programs.every(p => p.staff)).toBe(true);
  });

  it('bigger programs have better coaches, and the league average is ordinary', () => {
    const mean = (ps: Program[], key: 'dev' | 'rec') => { const all = ps.flatMap(p => Object.values(staffOf(fresh, p))); return all.reduce((n, c) => n + c[key], 0) / all.length; };
    const byPrestige = [...fresh.programs].sort((a, b) => b.prestige - a.prestige);
    const top = mean(byPrestige.slice(0, 20), 'dev'), bottom = mean(byPrestige.slice(-20), 'dev'), all = mean(fresh.programs, 'dev');
    console.log(`teaching: top 20 programs ${top.toFixed(1)}, bottom 20 ${bottom.toFixed(1)}, league ${all.toFixed(1)}; recruiting league ${mean(fresh.programs, 'rec').toFixed(1)}`);
    expect(top).toBeGreaterThan(bottom + 6);
    expect(all).toBeGreaterThan(47); expect(all).toBeLessThan(53);
  });

  it('a league made before coaches existed gets the same staff every time, and keeps it from the first winter', () => {
    const old: LeagueState = { ...played, programs: played.programs.map(p => ({ ...p, staff: undefined })), meta: { ...played.meta, coach: undefined } };
    const a = staffOf(old, old.programs[5]), b = staffOf(old, old.programs[5]);
    expect(a).toEqual(b);
    expect(coachOf(old).since).toBe(old.meta.season - 3);
    const after = step(old);
    expect(after.programs.every(p => p.staff)).toBe(true);
    expect(after.meta.coach).toBeDefined();
    expect(staffOf(after, after.programs.find(p => p.id === ME)!).HC).toBeDefined();
  });

  it('is saved with the league', async () => {
    // Staffs and the carousel live on the programs and the league row. The thousands of player rows
    // an offseason deletes are left out: the in-memory database takes minutes over them.
    await saveLeague({ ...played, players: [], playerSeasonStats: [], recruits: [] });
    const { meta, programs, history } = advanceOffseason(played)!.patch;
    await saveChanges(played.meta.id, { meta, programs, history });
    const loaded = (await loadLeague(played.meta.id))!;
    expect(loaded.meta.coach).toEqual(winter.meta.coach);
    expect(loaded.meta.carousel).toEqual(winter.meta.carousel);
    expect(loaded.programs.find(p => p.id === 'osu')!.staff).toEqual(winter.programs.find(p => p.id === 'osu')!.staff);
  }, 60_000);
});

describe('real coaches', () => {
  let real: LeagueState;
  beforeAll(() => { real = createLeague({ seed: 2026, userProgramId: ME, roster, coaches, now: 1_000 }); });

  it('the file has a head coach for every program, for the roster\'s season', () => {
    expect(coaches.season).toBe(roster.season);
    for (const p of fresh.programs) {
      const hc = coaches.programs[p.id]?.HC;
      expect(hc?.name, p.school).toBeTruthy();
      expect(hc!.since).toBeLessThanOrEqual(coaches.season);
      expect(hc!.since).toBeGreaterThan(1980);
      if (hc!.age !== undefined) { expect(hc!.age).toBeGreaterThanOrEqual(28); expect(hc!.age).toBeLessThanOrEqual(85); }
    }
  });

  it('a league made with the file has every real head coach, with his tenure and record, and his known assistants', () => {
    let named = 0;
    for (const p of real.programs) {
      const staff = staffOf(real, p), file = coaches.programs[p.id];
      expect(Object.keys(staff).sort()).toEqual([...STAFF_ROLES].sort());
      if (p.id !== ME) {
        expect(staff.HC).toMatchObject({ name: file.HC!.name, since: file.HC!.since, wins: file.HC!.wins, losses: file.HC!.losses });
        if (file.HC!.age) expect(staff.HC!.age).toBe(file.HC!.age);
        expect(staff.HC!.under).toBeLessThan(FIRE_AFTER);
      }
      for (const role of STAFF_ROLES) if (role !== 'HC' && file[role]) { expect(staff[role]!.name).toBe(file[role]); named++; }
    }
    expect(named).toBeGreaterThan(300);
    // The player is the general manager: his program has its real head coach like any other.
    expect(staffOf(real, me(real)).HC!.name).toBe(coaches.programs[ME].HC!.name);
  });

  it('real names change nothing else: ratings are the generated ones, and so is everyone the file does not name', () => {
    for (const p of real.programs) {
      const a = staffOf(fresh, fresh.programs.find(q => q.id === p.id)!), b = staffOf(real, p);
      for (const role of STAFF_ROLES) {
        if (!b[role]) continue;
        expect([b[role]!.dev, b[role]!.rec]).toEqual([a[role]!.dev, a[role]!.rec]);
        if (role !== 'HC' && !coaches.programs[p.id][role]) expect(b[role]).toEqual(a[role]);
      }
    }
    expect(real.players.map(p => p.id + p.ratings.overall)).toEqual(fresh.players.map(p => p.id + p.ratings.overall));
  });

  it('a head coach\'s seat follows his last seasons at the school', () => {
    const program = { id: 'x', prestige: 55 };
    const seat = (recent: [number, number][]) => generateStaff(1, program, 2026, true, { HC: { name: 'A B', since: 2020, wins: 0, losses: 0, recent } })!.HC!.under;
    expect(overUnder(55, 3, 9)).toBeLessThanOrEqual(-WELL_UNDER);
    expect(seat([[6, 6], [7, 5]])).toBe(0);
    expect(seat([[8, 4], [3, 9]])).toBe(1);
    expect(seat([[3, 9], [3, 9]])).toBe(2);
    expect(seat([[2, 10], [3, 9], [3, 9]])).toBe(2);
    expect(seat([[3, 9], [3, 9], [8, 4]])).toBe(0);
    // No age in the file: old enough for his tenure.
    expect(generateStaff(1, program, 2026, true, { HC: { name: 'A B', since: 1999, wins: 0, losses: 0 } })!.HC!.age).toBeGreaterThanOrEqual(61);
  });

  it('a season and a winter run with real coaches, and the carousel news names them', () => {
    const after = step(season(real));
    for (const p of after.programs) expect(staffOf(after, p).HC).toBeDefined();
    const names = new Set(Object.values(coaches.programs).map(s => s.HC!.name));
    expect(after.meta.carousel!.moves.some(m => names.has(m.out))).toBe(true);
  }, 300_000);
});

describe('what coaches do', () => {
  it('a good teaching staff adds about a third of a point a year, a poor one costs as much, an ordinary one nothing', () => {
    const avg = (score: number) => { const rng = createRng(7); let n = 0; for (let i = 0; i < 20_000; i++) n += coachingBonus(rng, score); return n / 20_000; };
    expect(avg(50)).toBe(0);
    expect(avg(80)).toBeGreaterThan(0.3); expect(avg(80)).toBeLessThan(0.42);
    expect(avg(20)).toBeLessThan(-0.3); expect(avg(20)).toBeGreaterThan(-0.42);
  });

  it('the position coach counts most, then the coordinator, then the head coach', () => {
    const c = (dev: number) => ({ name: 'A B', age: 40, dev, rec: 50, since: 2020 });
    const base = { HC: c(50), OC: c(50), DC: c(50), QB: c(50), DL: c(50) };
    expect(teachingScore(base, 'QB')).toBe(50);
    expect(teachingScore({ ...base, QB: c(90) }, 'QB')).toBeCloseTo(74);
    expect(teachingScore({ ...base, OC: c(90) }, 'QB')).toBeCloseTo(60);
    expect(teachingScore({ ...base, HC: c(90) }, 'QB')).toBeCloseTo(56);
    expect(teachingScore({ ...base, OC: c(90) }, 'DL')).toBe(50);
    expect(teachingScore({ ...base, HC: c(90) }, 'K')).toBe(90);
  });

  it('players at well-coached programs improve more over an offseason', () => {
    // Development over one offseason, by how good the staff is.
    let s = winter;
    while (s.meta.phase !== 'development') s = step(s);
    const before = new Map(winter.players.map(p => [p.id, p]));
    const gain = { good: [0, 0], poor: [0, 0] };
    for (const p of s.players) {
      const was = before.get(p.id);
      if (!p.teamId || !was || was.teamId !== p.teamId) continue;
      const score = teachingScore(staffOf(winter, winter.programs.find(x => x.id === p.teamId)!), p.position);
      const bucket = score >= 58 ? gain.good : score <= 42 ? gain.poor : null;
      if (bucket) { bucket[0] += p.ratings.overall - was.ratings.overall; bucket[1]++; }
    }
    const good = gain.good[0] / gain.good[1], poor = gain.poor[0] / gain.poor[1];
    console.log(`one offseason: +${good.toFixed(2)} OVR under good teachers (${gain.good[1]} players), +${poor.toFixed(2)} under poor ones (${gain.poor[1]})`);
    expect(good).toBeGreaterThan(poor + 0.1);
  });

  it('recruiting points a week follow the staff: 120 when ordinary, 100 to 140', () => {
    const c = (rec: number) => ({ name: 'A B', age: 40, dev: 50, rec, since: 2020 });
    expect(weeklyPoints({ HC: c(50), OC: c(50), DC: c(50) })).toBe(120);
    expect(weeklyPoints({ OC: c(50), DC: c(50) })).toBe(120);
    expect(weeklyPoints({ HC: c(95), OC: c(95), DC: c(95) })).toBe(140);
    expect(weeklyPoints({ HC: c(20), OC: c(20), DC: c(20) })).toBe(105);
    expect(weeklyPoints({ OC: c(70), DC: c(90) })).toBe(135);
    const mine = weeklyPoints(staffOf(fresh, me(fresh)));
    expect(boardView(fresh).weekly).toBe(mine);
    const week1 = applyPatch(fresh, simWeek(fresh)!.patch);
    expect(userBoard(week1).points).toBe(mine);
  });

  it('schools expect more wins the more prestige they have', () => {
    expect(expectedWins(55)).toBe(6);
    expect(expectedWins(95)).toBeGreaterThan(9.5);
    expect(expectedWins(25)).toBeLessThan(3);
    expect(overUnder(55, 9, 3)).toBeCloseTo(3);
    expect(overUnder(55, 3, 9)).toBeCloseTo(-3);
    expect(overUnder(55, 0, 0)).toBe(0);
  });
});

describe('the carousel', () => {
  it('every program always has a head coach, the player\'s is never changed for him, and each winter has its news', () => {
    const counts: string[] = [];
    for (const s of winters) {
      for (const p of s.programs) expect(staffOf(s, p).HC).toBeDefined();
      expect(s.meta.carousel!.moves.some(m => m.programId === s.meta.userProgramId)).toBe(false);
      expect(staffOf(s, me(s)).HC!.name).toBe(staffOf(fresh, me(fresh)).HC!.name);
      const moves = s.meta.carousel!.moves;
      expect(s.meta.carousel!.season).toBe(s.meta.season);
      for (const m of moves) {
        const hc = staffOf(s, s.programs.find(p => p.id === m.programId)!).HC!;
        expect(hc.since).toBe(s.meta.season + 1);
        expect(newHeadCoach(s, s.programs.find(p => p.id === m.programId)!)).toBe(true);
        if (m.from && m.fromRole === 'HC') expect(moves.some(x => x.programId === m.from && x.why === 'left')).toBe(true);
      }
      expect(new Set(moves.map(m => m.programId)).size).toBe(moves.length);
      const why = (w: string) => moves.filter(m => m.why === w).length;
      counts.push(`${s.meta.season}: ${moves.length} (${why('fired')} fired, ${why('retired')} retired, ${why('left')} left)`);
    }
    console.log(`head coaching changes by winter: ${counts.join('; ')}`);
    expect(winters[winters.length - 1].meta.carousel!.moves.length).toBeGreaterThan(3);
    expect(winters[winters.length - 1].meta.carousel!.moves.length).toBeLessThan(40);
  });

  it('a head coach is fired after three seasons well under expectations, and not for meeting them', () => {
    // Coaches young enough not to retire first, starting with a clean slate.
    const bad = played.programs.filter(p => p.id !== ME && staffOf(played, p).HC!.age < 50).slice(0, 6).map(p => p.id);
    const records: Record<string, [number, number]> = Object.fromEntries(played.programs.map(p => [p.id, [Math.round(expectedWins(p.prestige)), 12 - Math.round(expectedWins(p.prestige))]]));
    for (const id of bad) records[id] = [0, 12];
    let programs = played.programs.map(p => (p.id === ME ? p : { ...p, staff: { ...staffOf(played, p), HC: { ...staffOf(played, p).HC!, under: 0 } } }));
    const fired = new Set<string>();
    for (let y = 0; y < FIRE_AFTER; y++) {
      const out = runCarousel({ ...played, programs, meta: { ...played.meta, season: played.meta.season + y } }, records, createRng(11 + y));
      for (const m of out.moves) if (m.why === 'fired') fired.add(m.programId);
      // Nobody who met expectations is fired.
      for (const m of out.moves) if (m.why === 'fired') expect(bad).toContain(m.programId);
      programs = out.programs;
    }
    for (const id of bad) expect(fired.has(id)).toBe(true);
  });

  it('players enter the portal more often the winter their head coach changes', () => {
    const rate = { changed: [0, 0], same: [0, 0] };
    for (const s of winters) {
      const opened = step(s);
      const entered = new Map<string, number>();
      for (const p of inPortal(opened)) entered.set(p.portal!.from, (entered.get(p.portal!.from) ?? 0) + 1);
      const size = new Map<string, number>();
      for (const p of s.players) if (p.teamId) size.set(p.teamId, (size.get(p.teamId) ?? 0) + 1);
      for (const p of s.programs) { const b = newHeadCoach(s, p) ? rate.changed : rate.same; b[0] += entered.get(p.id) ?? 0; b[1] += size.get(p.id) ?? 0; }
    }
    const changed = rate.changed[0] / rate.changed[1], same = rate.same[0] / rate.same[1];
    console.log(`portal entry: ${(100 * changed).toFixed(1)}% of players where the head coach changed, ${(100 * same).toFixed(1)}% elsewhere`);
    expect(changed).toBeGreaterThan(same * 1.15);
  });
});

describe('a league from when the player was his own head coach', () => {
  const old = (s: LeagueState): LeagueState => ({ ...s, programs: s.programs.map(p => { if (p.id !== ME) return p; const staff = { ...p.staff! }; delete staff.HC; return { ...p, staff }; }) });

  it('always shows a head coach, the same one every time, and plays on', () => {
    const s = old(winter);
    expect(me(s).staff!.HC).toBeUndefined();
    expect(staffOf(s, me(s)).HC).toEqual(staffOf(s, me(s)).HC);
    expect(staffView(s).rows[0].role).toBe('HC');
    const next = toPreseason(s);
    expect(staffOf(next, me(next)).HC!.name).toBe(staffOf(s, me(s)).HC!.name);
    expect(simWeek(next)).not.toBeNull();
    // The next winter's carousel saves him with the rest of the staff.
    expect(me(step(season(next))).staff!.HC).toBeDefined();
  }, 120_000);

  it('is given its real head coach when loaded, with the seasons played since on his record', () => {
    const s = old(winter);
    const patch = fillHeadCoach(s, coaches)!;
    const hc = applyPatch(s, patch).programs.find(p => p.id === ME)!.staff!.HC!;
    const file = coaches.programs[ME].HC!;
    const [w, l] = winter.history[0].records[ME];
    expect(hc).toMatchObject({ name: file.name, since: file.since, wins: file.wins + w, losses: file.losses + l, under: 0 });
    // Only his program is touched, and only once.
    expect(patch.programs).toHaveLength(1);
    expect(fillHeadCoach(applyPatch(s, patch), coaches)).toBeNull();
    expect(fillHeadCoach(winter, coaches)).toBeNull();
    // After changing schools the real man is not assumed.
    const moved = { ...s, meta: { ...s.meta, coach: { ...coachOf(s), jobs: [{ programId: 'x', from: 2026, to: 2026, wins: 1, losses: 1 }] } } };
    expect(fillHeadCoach(moved, coaches)!.programs![0].staff!.HC!.name).not.toBe(file.name);
  });
});

describe('the player\'s own job', () => {
  it('starts safe, with his record and what the school expects', () => {
    const view = staffView(winter);
    const [w, l] = winter.history[0].records[ME];
    expect(view.record).toEqual([w, l]);
    expect(view.seasons).toBe(1);
    expect(view.expects).toBe(expectedWins(played.programs.find(p => p.id === ME)!.prestige));
    expect(view.rows.map(r => r.role)).toEqual(STAFF_ROLES);
    expect(view.open).toBe(true);
    expect(staffView(fresh).open).toBe(false);
    expect(staffView(fresh).last).toBeNull();
  });

  it('is fired after three seasons well under expectations and must take a smaller job', () => {
    // Two bad seasons already; a third now.
    const twoBad: LeagueState = { ...withRecord(played, ME, 1, 11), meta: { ...played.meta, coach: { since: played.meta.season - 3, under: FIRE_AFTER - 1, offers: [], hires: 0, jobs: [] } } };
    const out = step(twoBad);
    const coach = coachOf(out);
    expect(coach.fired).toBe(true);
    expect(coach.offers).toHaveLength(3);
    for (const id of coach.offers) expect(out.programs.find(p => p.id === id)!.prestige).toBeLessThan(me(out).prestige);
    expect(staffView(out).fired).toBe(true);
    // One bad season is only a warning.
    const oneBad = step(withRecord(played, ME, 1, 11));
    expect(coachOf(oneBad).fired).toBeUndefined();
    expect(coachOf(oneBad).under).toBe(1);
    expect(staffView(oneBad).seat).toBe(1);
    // A good season clears the count.
    const cleared = step({ ...withRecord(played, ME, 12, 0), meta: twoBad.meta });
    expect(coachOf(cleared).under).toBe(0);

    // Pressing on without choosing takes the first offer.
    const moved = step(out);
    expect(moved.meta.phase).toBe('portal');
    expect(moved.meta.userProgramId).toBe(coach.offers[0]);
    // Both schools keep their head coaches: only the general manager moved.
    expect(staffOf(moved, moved.programs.find(p => p.id === ME)!).HC).toEqual(staffOf(out, out.programs.find(p => p.id === ME)!).HC);
    expect(staffOf(moved, me(moved)).HC).toEqual(staffOf(out, me(moved)).HC);
    expect(coachOf(moved)).toMatchObject({ since: out.meta.season + 1, under: 0, offers: [] });
    expect(coachOf(moved).fired).toBeUndefined();
    expect(coachOf(moved).jobs).toEqual([{ programId: ME, from: played.meta.season, to: played.meta.season, wins: 1, losses: 11, fired: true }]);
    // The league plays on from his new school.
    const next = toPreseason(moved);
    expect(next.meta.userProgramId).toBe(coach.offers[0]);
    expect(simWeek(next)).not.toBeNull();
  }, 120_000);

  it('gets offers from bigger schools with openings after beating expectations, and can take one', () => {
    const mine = me(played);
    // Openings at schools a step up: their coaches have had two bad years and now a third.
    const targets = played.programs.filter(p => p.prestige >= mine.prestige + 3 && p.prestige <= mine.prestige + 14).map(p => p.id);
    expect(targets.length).toBeGreaterThan(5);
    let s = withRecord(played, ME, 12, 0);
    s = { ...s, programs: s.programs.map(p => (targets.includes(p.id) ? { ...p, staff: { ...staffOf(s, p), HC: { ...staffOf(s, p).HC!, under: FIRE_AFTER - 1 } } } : p)) };
    for (const id of targets) s = withRecord(s, id, 1, 11);
    const out = step(s);
    const coach = coachOf(out);
    console.log(`after 12-0 at ${mine.school} (prestige ${mine.prestige}) with ${targets.length} openings a step up: offers from ${coach.offers.map(id => `${id} (${out.programs.find(p => p.id === id)!.prestige})`).join(', ')}`);
    expect(coach.offers.length).toBeGreaterThan(0);
    expect(coach.offers.length).toBeLessThanOrEqual(3);
    for (const id of coach.offers) expect(out.programs.find(p => p.id === id)!.prestige).toBeGreaterThanOrEqual(mine.prestige + 3);
    expect(staffView(out).offers.map(o => o.program.id)).toEqual(coach.offers);

    // A losing coach gets none.
    expect(coachOf(step({ ...s, standings: withRecord(s, ME, 5, 7).standings })).offers).toEqual([]);

    const to = coach.offers[0];
    expect(err(takeJob(out, 'osu'))).toMatch(/has not offered/);
    expect(err(takeJob(fresh, to))).toMatch(/in the winter/);
    const moved = applyPatch(out, ok(takeJob(out, to)));
    expect(moved.meta.userProgramId).toBe(to);
    // He is the new general manager: the school keeps the head coach it hired this winter, and his old school keeps its own.
    const theirs = staffOf(out, me(moved)).HC!;
    expect(staffOf(moved, me(moved)).HC).toEqual(theirs);
    expect(staffOf(moved, moved.programs.find(p => p.id === ME)!).HC).toEqual(staffOf(out, me(out)).HC);
    expect(coachOf(moved).jobs).toEqual([{ programId: ME, from: played.meta.season, to: played.meta.season, wins: 12, losses: 0 }]);
    expect(moved.meta.carousel!.moves.find(m => m.why === 'you')).toMatchObject({ programId: to, in: theirs.name });
    // The school's own hire is still in the news, and the player's move is not listed as a head coaching change.
    expect(moved.meta.carousel!.moves.find(m => m.programId === to && m.why !== 'you')).toMatchObject({ in: theirs.name });
    expect(staffView(moved).moves.some(m => m.why === 'you')).toBe(false);
    // His new board is empty and keeps his auto setting; his new players have asked for money and the best are paid.
    expect(userBoard(moved)).toMatchObject({ programId: to, scouted: {}, auto: userBoard(out).auto });
    const nil = nilView(moved);
    expect(nil.split).toEqual({ retain: 40, portal: 20, recruits: 40 });
    expect(nil.retainSpent).toBeLessThanOrEqual(potOf(moved.meta, me(moved), 'retain'));
    if (nil.asks.length) expect(nil.asks[0].paid).toBe(true);
    expect(moved.players.filter(p => p.teamId === ME && p.nil).length).toBe(0);
    // The school had just hired its head coach, so prospects see a staff that has just changed.
    expect(newHeadCoach(moved, me(moved))).toBe(true);
    const next = toPreseason(moved);
    expect(next.meta.userProgramId).toBe(to);
    expect(coachOf(next).offers).toEqual([]);
    expect(staffView(next).seasons).toBe(0);
    expect(simWeek(next)).not.toBeNull();
  }, 120_000);

  it('can replace two coaches a winter, the head coach included, from three candidates each', () => {
    const three = candidatesFor(winter, 'OC');
    expect(three).toHaveLength(3);
    expect(candidatesFor(winter, 'OC')).toEqual(three);
    let s = applyPatch(winter, ok(hireAssistant(winter, 'OC', 1)));
    expect(staffOf(s, me(s)).OC).toEqual(three[1]);
    expect(staffView(s).hiresLeft).toBe(HIRES_PER_WINTER - 1);
    expect(candidatesFor(s, 'OC')).not.toEqual(three);
    expect(err(hireAssistant(s, 'DC', 7))).toMatch(/No such candidate/);
    // The head coach is his to replace: the new man starts next season with a clean record, and the roster notices.
    const heads = candidatesFor(s, 'HC');
    expect(newHeadCoach(s, me(s))).toBe(false);
    s = applyPatch(s, ok(hireAssistant(s, 'HC', 2)));
    expect(staffOf(s, me(s)).HC).toEqual(heads[2]);
    expect(staffOf(s, me(s)).HC).toMatchObject({ since: winter.meta.season + 1, under: 0, wins: 0, losses: 0 });
    expect(heads[2].age).toBeGreaterThanOrEqual(38);
    expect(newHeadCoach(s, me(s))).toBe(true);
    expect(err(hireAssistant(s, 'DL', 0))).toMatch(/2 staff changes a winter/);
    expect(err(hireAssistant(fresh, 'DL', 0))).toMatch(/in the winter/);
    // Next winter he can hire again.
    expect(coachOf(winters[1]).hires).toBe(0);
  });
});
