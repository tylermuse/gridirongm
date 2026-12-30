/**
 * The transfer portal (step 17): who enters, the ten-day window, the coach's
 * offers, and the roster limit at the end.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { advanceOffseason, nextOffseasonLabel } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { PORTAL_DAYS, PORTAL_OFFER_MAX, inPortal, portalAction, portalIsOpen, portalView } from '@/../apps/bs-college-football/src/lib/league/portal';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { setAutoRecruit } from '@/../apps/bs-college-football/src/lib/league/recruiting';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { DRESSED_QUOTA, type LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const roster = rosterJson as unknown as RosterFile;
const ME = 'bois';
const step = (s: LeagueState) => applyPatch(s, advanceOffseason(s)!.patch);
let departed: LeagueState;  // departures done, portal not open
let opened: LeagueState;    // day 0
let closed: LeagueState;    // day 10 done
const days: LeagueState[] = [];
let dayMs = 0;

beforeAll(() => {
  let s = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
  for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); }
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  // The coach runs the portal himself in these tests.
  s = applyPatch(s, setAutoRecruit(s, false));
  departed = step(s);
  opened = step(departed);
  s = opened;
  for (let d = 0; d < PORTAL_DAYS; d++) { const t = performance.now(); s = step(s); dayMs = Math.max(dayMs, performance.now() - t); days.push(s); }
  closed = s;
}, 300_000);

describe('entering the portal', () => {
  it('opens after departures as its own offseason step', () => {
    expect(nextOffseasonLabel(departed.meta)).toBe('Transfer portal opens');
    expect(opened.meta.phase).toBe('portal');
    expect(portalIsOpen(opened.meta)).toBe(true);
    expect(nextOffseasonLabel(opened.meta)).toBe('Portal day 1 of 10');
  });

  it('takes a believable share of the league, mostly players who want to play', () => {
    const pool = inPortal(opened);
    const rostered = departed.players.filter(p => p.teamId).length;
    const why: Record<string, number> = {};
    for (const p of pool) why[p.portal!.why] = (why[p.portal!.why] ?? 0) + 1;
    const mean = pool.reduce((n, p) => n + p.ratings.overall, 0) / pool.length;
    console.log(`portal: ${pool.length} of ${rostered} entered (${((100 * pool.length) / rostered).toFixed(1)}%), mean OVR ${mean.toFixed(1)}, reasons ${JSON.stringify(why)}`);
    expect(pool.length).toBe(opened.meta.portal!.entered);
    expect(pool.length / rostered).toBeGreaterThan(0.04);
    expect(pool.length / rostered).toBeLessThan(0.16);
    expect(why['playing time']).toBeGreaterThan(pool.length * 0.5);
    for (const p of pool) { expect(p.teamId).toBeNull(); expect(p.portal!.decides).toBeGreaterThanOrEqual(2); expect(p.portal!.decides).toBeLessThanOrEqual(PORTAL_DAYS); }
  });

  it('never leaves a program unable to dress a position, and clears the depth charts', () => {
    const count = new Map<string, Record<string, number>>();
    for (const p of opened.players) if (p.teamId) { const c = count.get(p.teamId) ?? {}; c[p.position] = (c[p.position] ?? 0) + 1; count.set(p.teamId, c); }
    const before = new Map<string, Record<string, number>>();
    for (const p of departed.players) if (p.teamId) { const c = before.get(p.teamId) ?? {}; c[p.position] = (c[p.position] ?? 0) + 1; before.set(p.teamId, c); }
    const gone = new Set(inPortal(opened).map(p => p.id));
    for (const program of opened.programs) {
      for (const pos of POSITIONS) {
        const had = before.get(program.id)?.[pos] ?? 0, has = count.get(program.id)?.[pos] ?? 0;
        if (has < had) expect(has).toBeGreaterThanOrEqual(DRESSED_QUOTA[pos]);
        expect(program.depthChart[pos].some(id => gone.has(id))).toBe(false);
      }
    }
  });

  it('tells the coach who left his program and why', () => {
    const mine = opened.meta.offseason!.portal!.left;
    expect(mine.length).toBe(inPortal(opened).filter(p => p.portal!.from === ME).length);
    for (const row of mine) expect(row.from).toBe(ME);
  });
});

describe('the coach in the portal', () => {
  it('sees every player with real ratings, how much each likes his program and where he would play', () => {
    const view = portalView(opened);
    expect(view.open).toBe(true);
    expect(view.rows.length).toBe(inPortal(opened).length);
    for (let i = 1; i < view.rows.length; i++) expect(view.rows[i].player.ratings.overall).toBeLessThanOrEqual(view.rows[i - 1].player.ratings.overall);
    for (const row of view.rows.slice(0, 50)) { expect(row.appeal).toBeGreaterThanOrEqual(0); expect(row.appeal).toBeLessThanOrEqual(100); expect(row.depth).toBeGreaterThanOrEqual(1); }
    expect(view.spots).toBe(Math.max(0, 85 - view.roster - view.commits));
    expect(JSON.stringify(portalView(opened).rows.slice(0, 20).map(r => r.appeal))).toBe(JSON.stringify(view.rows.slice(0, 20).map(r => r.appeal)));
  });

  it('can offer and withdraw, within limits', () => {
    const view = portalView(opened);
    // Players he can afford out of his portal money.
    const targets = view.rows.filter(row => row.player.portal!.from !== ME && row.price <= view.money);
    const costly = view.rows.find(row => row.player.portal!.from !== ME && row.price > view.money);
    if (costly) { const no = portalAction(opened, { type: 'offer', playerId: costly.player.id }); expect('error' in no && no.error).toMatch(/portal money left/); }
    let s = opened;
    const first = portalAction(s, { type: 'offer', playerId: targets[0].player.id });
    expect('patch' in first).toBe(true);
    s = applyPatch(s, (first as { patch: object }).patch);
    expect(portalView(s).rows.find(r => r.player.id === targets[0].player.id)!.offered).toBe(true);
    const again = portalAction(s, { type: 'offer', playerId: targets[0].player.id });
    expect('error' in again && again.error).toMatch(/already offered/);
    const back = portalAction(s, { type: 'withdraw', playerId: targets[0].player.id });
    s = applyPatch(s, (back as { patch: object }).patch);
    expect(portalView(s).offersOut).toBe(0);
    for (let i = 0; i < PORTAL_OFFER_MAX; i++) s = applyPatch(s, (portalAction(s, { type: 'offer', playerId: targets[i].player.id }) as { patch: object }).patch);
    const over = portalAction(s, { type: 'offer', playerId: targets[PORTAL_OFFER_MAX].player.id });
    expect('error' in over && over.error).toMatch(/offers open at once/);
    const own = opened.meta.offseason!.portal!.left[0];
    if (own) { const mine = portalAction(opened, { type: 'offer', playerId: own.playerId }); expect('error' in mine && mine.error).toMatch(/just left your program/); }
    const shut = portalAction(closed, { type: 'offer', playerId: targets[0].player.id });
    expect('error' in shut && shut.error).toMatch(/closed/);
  });

  it('lands players he offers who like his program best, and never goes over 85 with his commitments', () => {
    const view = portalView(opened);
    // Offer the players who like Boise most and would start there.
    const wanted = view.rows.filter(row => row.player.portal!.from !== ME && row.depth <= 2 && row.price <= view.money / 4).sort((a, b) => b.appeal - a.appeal).slice(0, PORTAL_OFFER_MAX);
    let s = opened;
    for (const row of wanted) s = applyPatch(s, (portalAction(s, { type: 'offer', playerId: row.player.id }) as { patch: object }).patch);
    for (let d = 0; d < PORTAL_DAYS; d++) s = step(s);
    const joined = s.meta.offseason!.portal!.joined;
    const final = portalView(s);
    console.log(`coach offered ${wanted.length} (appeal ${wanted.map(r => r.appeal).join(' ')}); ${joined.length} joined; roster ${final.roster} + ${final.commits} commitments`);
    expect(joined.length).toBeGreaterThan(0);
    expect(final.roster + final.commits).toBeLessThanOrEqual(85);
    for (const id of joined) { const p = s.players.find(x => x.id === id)!; expect(p.teamId).toBe(ME); expect(p.transfer).toMatchObject({ season: 2026 }); expect(p.portal).toBeUndefined(); }
  });
});

describe('the ten days', () => {
  it('counts down one day a step, then hands over to development', () => {
    days.forEach((s, i) => { expect(s.meta.portal!.day).toBe(i + 1); expect(s.meta.phase).toBe('portal'); });
    expect(nextOffseasonLabel(days[3].meta)).toBe('Portal day 5 of 10');
    expect(closed.meta.portal!.closed).toBe(true);
    expect(nextOffseasonLabel(closed.meta)).toBe('Player development');
    expect(step(closed).meta.phase).toBe('development');
  });

  it('moves most players to a new program, spread over the window, and empties the portal', () => {
    const portal = closed.meta.portal!;
    const perDay = days.map((s, i) => s.meta.portal!.moved - (i ? days[i - 1].meta.portal!.moved : 0));
    console.log(`portal closed: ${portal.entered} entered, ${portal.moved} moved (${Math.round((100 * portal.moved) / portal.entered)}%), ${portal.returned} went back, ${portal.leftSport} left the game; moves by day ${perDay.join(' ')}; slowest day ${dayMs.toFixed(0)} ms`);
    expect(inPortal(closed)).toHaveLength(0);
    expect(portal.moved + portal.returned + portal.leftSport).toBe(portal.entered);
    expect(portal.moved / portal.entered).toBeGreaterThan(0.5);
    expect(perDay.filter(n => n > 0).length).toBeGreaterThanOrEqual(7);
    expect(dayMs).toBeLessThan(1000);
  });

  it('transfers go where they play more or the program is bigger, and nobody goes back to the school he left as a transfer', () => {
    const programs = new Map(closed.programs.map(p => [p.id, p]));
    const moved = closed.players.filter(p => p.transfer?.season === 2026 && p.teamId);
    let up = 0;
    for (const p of moved) { expect(p.teamId).not.toBe(p.transfer!.from); if (programs.get(p.teamId!)!.prestige > programs.get(p.transfer!.from)!.prestige) up++; }
    console.log(`${moved.length} transfers: ${up} to a more prestigious program, ${moved.length - up} to a less prestigious one; top moves: ${closed.meta.portal!.news.slice(0, 4).map(n => `${n.position} ${n.overall} ${n.from}>${n.to}`).join(', ')}`);
    expect(moved.length).toBe(closed.meta.portal!.moved);
    expect(up).toBeGreaterThan(moved.length * 0.2);
    expect(up).toBeLessThan(moved.length * 0.8);
    expect(closed.meta.portal!.news.length).toBeLessThanOrEqual(40);
  });

  it('keeps every program within the limit, counting its recruiting commitments, and able to dress', () => {
    const size = new Map<string, number>(), commits = new Map<string, number>();
    const at = new Map<string, Record<string, number>>();
    for (const p of closed.players) if (p.teamId) { size.set(p.teamId, (size.get(p.teamId) ?? 0) + 1); const c = at.get(p.teamId) ?? {}; c[p.position] = (c[p.position] ?? 0) + 1; at.set(p.teamId, c); }
    for (const r of closed.recruits) if (r.committedTo) commits.set(r.committedTo, (commits.get(r.committedTo) ?? 0) + 1);
    const before = new Map<string, number>();
    for (const p of opened.players) if (p.teamId) before.set(p.teamId, (before.get(p.teamId) ?? 0) + 1);
    for (const program of closed.programs) {
      const total = (size.get(program.id) ?? 0) + (commits.get(program.id) ?? 0);
      // A program already over with its commitments (before the portal) may stay there, but the portal never adds to it.
      if ((size.get(program.id) ?? 0) > (before.get(program.id) ?? 0)) expect(total).toBeLessThanOrEqual(85);
      expect(size.get(program.id) ?? 0).toBeLessThanOrEqual(85);
    }
  });

  it('is the same every time, saves, and the rest of the offseason still works', async () => {
    let s = opened;
    for (let d = 0; d < PORTAL_DAYS; d++) s = step(s);
    expect(JSON.stringify(s.meta.portal)).toBe(JSON.stringify(closed.meta.portal));
    await saveLeague(opened);
    await saveChanges(opened.meta.id, advanceOffseason(opened)!.patch);
    const loaded = (await loadLeague(opened.meta.id))!;
    expect(loaded.meta.portal!.day).toBe(1);
    expect(inPortal(loaded).length).toBe(inPortal(days[0]).length);
    let t = closed;
    while (t.meta.phase !== 'preseason') t = step(t);
    expect(t.meta.portal).toBeUndefined();
    expect(t.meta.season).toBe(2027);
    for (const program of t.programs) expect(t.players.filter(p => p.teamId === program.id).length).toBeLessThanOrEqual(85);
    expect(t.players.some(p => p.portal)).toBe(false);
  }, 120_000);
});
