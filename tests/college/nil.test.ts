/**
 * NIL money (step 18): one budget a year, split between keeping players, the
 * portal and recruits.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { DEFAULT_SPLIT, askOf, nilAction, nilTotal, nilView, portalPrice, potOf } from '@/../apps/bs-college-football/src/lib/league/nil';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { PORTAL_DAYS, inPortal, portalAction, portalView } from '@/../apps/bs-college-football/src/lib/league/portal';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { boardView, setAutoRecruit } from '@/../apps/bs-college-football/src/lib/league/recruiting';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import type { LeaguePatch, LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';

const roster = rosterJson as unknown as RosterFile;
const ME = 'osu';   // a program with players good enough to ask
const step = (s: LeagueState) => applyPatch(s, advanceOffseason(s)!.patch);
const ok = (r: { patch: LeaguePatch } | { error: string }) => { if ('error' in r) throw new Error(r.error); return r.patch; };
const err = (r: { patch: LeaguePatch } | { error: string }) => ('error' in r ? r.error : '');
let fresh: LeagueState;    // preseason, week 0
let winter: LeagueState;   // departures done: the asks are open
let closed: LeagueState;   // portal over

beforeAll(() => {
  fresh = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
  let s = applyPatch(fresh, setAutoRecruit(fresh, false));
  for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); }
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  winter = step(s);
  s = step(winter);
  for (let d = 0; d < PORTAL_DAYS; d++) s = step(s);
  closed = s;
}, 300_000);

describe('the budget', () => {
  it('runs from $1M at the bottom to $18M at the top, by prestige', () => {
    expect(nilTotal(25)).toBe(1000);
    expect(nilTotal(95)).toBe(18000);
    expect(nilTotal(60)).toBe(5250);
    expect(nilTotal(10)).toBe(1000);
  });

  it('prices players by how good they are: nothing below 66, five-star money at the top', () => {
    expect(askOf(65)).toBe(0);
    expect(askOf(66)).toBeGreaterThan(0);
    expect(askOf(70)).toBeGreaterThanOrEqual(100);
    expect(askOf(70)).toBeLessThanOrEqual(400);
    expect(askOf(82)).toBeGreaterThanOrEqual(600);
    expect(askOf(88)).toBeLessThanOrEqual(1500);
    for (const o of [66, 72, 80, 88]) expect(portalPrice(o) / askOf(o)).toBeCloseTo(1.5, 0);
  });

  it('is split 40/20/40 by default, and the three pots add up to the budget', () => {
    const view = nilView(fresh);
    expect(view.split).toEqual(DEFAULT_SPLIT);
    expect(view.pots.retain + view.pots.portal + view.pots.recruits).toBe(view.total);
    expect(view.splitOpen).toBe(true);
    expect(view.retentionOpen).toBe(false);
  });

  it('the coach can move the split before week 1, in steps of 5, and not after', () => {
    const moved = applyPatch(fresh, ok(nilAction(fresh, { type: 'split', split: { retain: 30, portal: 10, recruits: 60 } })));
    const view = nilView(moved);
    expect(view.split).toEqual({ retain: 30, portal: 10, recruits: 60 });
    expect(view.pots.recruits).toBe(Math.round(view.total * 0.6));
    expect(err(nilAction(fresh, { type: 'split', split: { retain: 30, portal: 10, recruits: 50 } }))).toMatch(/add up to 100/);
    expect(err(nilAction(fresh, { type: 'split', split: { retain: 33, portal: 7, recruits: 60 } }))).toMatch(/add up to 100/);
    expect(err(nilAction(fresh, { type: 'split', split: { retain: 120, portal: -20, recruits: 0 } }))).toMatch(/add up to 100/);
    const week1 = applyPatch(moved, simWeek(moved)!.patch);
    expect(err(nilAction(week1, { type: 'split', split: DEFAULT_SPLIT }))).toMatch(/set for the year/);
    // Only the coach's program differs from the default.
    const other = moved.programs.find(p => p.id !== ME)!;
    expect(potOf(moved.meta, other, 'recruits')).toBe(Math.round(nilTotal(other.prestige) * 0.4));
  });

  it('the recruits pot is the money behind NIL offers on the board', () => {
    const me = fresh.programs.find(p => p.id === ME)!;
    const spent = fresh.recruits.reduce((n, r) => n + (r.considering.find(s => s.p === ME)?.n ?? 0), 0);
    expect(boardView(fresh).nilLeft).toBe(potOf(fresh.meta, me, 'recruits') - spent);
    const more = applyPatch(fresh, ok(nilAction(fresh, { type: 'split', split: { retain: 20, portal: 20, recruits: 60 } })));
    expect(boardView(more).nilLeft).toBeGreaterThan(boardView(fresh).nilLeft);
  });

  it('the split is saved with the league', async () => {
    await saveLeague(fresh);
    await saveChanges(fresh.meta.id, ok(nilAction(fresh, { type: 'split', split: { retain: 50, portal: 25, recruits: 25 } })));
    expect((await loadLeague(fresh.meta.id))!.meta.nilSplit).toEqual({ retain: 50, portal: 25, recruits: 25 });
  });
});

describe('keeping players', () => {
  it('after departures the staff has paid the best players first, within the pot', () => {
    const view = nilView(winter);
    expect(view.retentionOpen).toBe(true);
    expect(view.asks.length).toBeGreaterThan(5);
    for (let i = 1; i < view.asks.length; i++) expect(view.asks[i].player.ratings.overall).toBeLessThanOrEqual(view.asks[i - 1].player.ratings.overall);
    for (const row of view.asks) { expect(row.ask).toBe(askOf(row.player.ratings.overall)); expect(row.paid).toBe((row.player.nil ?? 0) === row.ask); }
    expect(view.retainSpent).toBeLessThanOrEqual(view.pots.retain);
    console.log(`${ME}: ${view.asks.length} asking for $${view.asks.reduce((n, r) => n + r.ask, 0)}K, pot $${view.pots.retain}K, paid ${view.asks.filter(r => r.paid).length} for $${view.retainSpent}K`);
    expect(view.asks[0].paid).toBe(true);
    // Nobody who is not asking is paid.
    for (const p of winter.players) if (p.teamId === ME && !askOf(p.ratings.overall)) expect(p.nil ?? 0).toBe(0);
  });

  it('the coach can stop paying one player and pay another, but not past the pot', () => {
    const view = nilView(winter);
    const paid = view.asks.find(r => r.paid)!;
    let s = applyPatch(winter, ok(nilAction(winter, { type: 'drop', playerId: paid.player.id })));
    expect(nilView(s).retainSpent).toBe(view.retainSpent - paid.ask);
    expect(err(nilAction(s, { type: 'drop', playerId: paid.player.id }))).toMatch(/not paying him/);
    s = applyPatch(s, ok(nilAction(s, { type: 'pay', playerId: paid.player.id })));
    expect(nilView(s).retainSpent).toBe(view.retainSpent);
    expect(err(nilAction(s, { type: 'pay', playerId: paid.player.id }))).toMatch(/already paying/);
    const broke = { ...winter, meta: { ...winter.meta, nilSplit: { retain: 0, portal: 50, recruits: 50 } } };
    const asker = nilView(broke).asks.find(r => !r.paid) ?? nilView(broke).asks[0];
    const dropped = asker.paid ? applyPatch(broke, ok(nilAction(broke, { type: 'drop', playerId: asker.player.id }))) : broke;
    expect(err(nilAction(dropped, { type: 'pay', playerId: asker.player.id }))).toMatch(/left for keeping players/);
    const nobody = winter.players.find(p => p.teamId === ME && !askOf(p.ratings.overall))!;
    expect(err(nilAction(winter, { type: 'pay', playerId: nobody.id }))).toMatch(/not asking/);
    expect(err(nilAction(fresh, { type: 'pay', playerId: paid.player.id }))).toMatch(/only ask for money in the winter/);
  });

  it('players he turns down enter the portal far more often than players he pays', () => {
    const askers = nilView(winter).asks;
    let none = winter;
    for (const row of askers) if (row.paid) none = applyPatch(none, ok(nilAction(none, { type: 'drop', playerId: row.player.id })));
    // One opening is a handful of players, so count over 20 rolls of the same winter.
    const ROLLS = 20;
    const leftWhen = (s: LeagueState) => {
      const openings = Array.from({ length: ROLLS }, (_, i) => step({ ...s, meta: { ...s.meta, seed: s.meta.seed + i } }));
      return { opened: openings[0], gone: openings.flatMap(o => inPortal(o).filter(p => p.portal!.from === ME && askOf(p.ratings.overall) > 0)) };
    };
    const paid = leftWhen(winter), unpaid = leftWhen(none);
    console.log(`${askers.length} askers, ${ROLLS} rolls: ${paid.gone.length} entered the portal when the staff paid ${askers.filter(r => r.paid).length}, ${unpaid.gone.length} when nobody was paid`);
    expect(unpaid.gone.length).toBeGreaterThan(paid.gone.length * 2);
    expect(unpaid.gone.some(p => p.portal!.why === 'money')).toBe(true);
    expect(unpaid.opened.meta.offseason!.unpaid).toBe(askers.length);
    expect(paid.opened.meta.offseason!.unpaid).toBe(askers.filter(r => !r.paid).length);
  });
});

describe('the portal pot', () => {
  it('every transfer costs his price, and no program spends more than its pot', () => {
    const spent = new Map<string, number>();
    const moved = closed.players.filter(p => p.transfer?.season === 2026 && p.teamId);
    for (const p of moved) { expect(p.nil ?? 0).toBe(portalPrice(p.ratings.overall)); spent.set(p.teamId!, (spent.get(p.teamId!) ?? 0) + (p.nil ?? 0)); }
    let most = 0;
    for (const program of closed.programs) { const pot = potOf(closed.meta, program, 'portal'); expect(spent.get(program.id) ?? 0).toBeLessThanOrEqual(pot); most = Math.max(most, (spent.get(program.id) ?? 0) / pot); }
    const total = [...spent.values()].reduce((a, b) => a + b, 0);
    console.log(`${moved.length} transfers cost $${total}K in all; ${moved.filter(p => p.nil).length} cost something; the heaviest spender used ${Math.round(most * 100)}% of its portal pot`);
    expect(moved.length).toBeGreaterThan(150);
  });

  it('the coach sees each price and cannot offer a player he cannot afford', () => {
    const opened = step(winter);
    const view = portalView(opened);
    const me = opened.programs.find(p => p.id === ME)!;
    expect(view.money).toBe(potOf(opened.meta, me, 'portal'));
    for (const row of view.rows.slice(0, 30)) expect(row.price).toBe(portalPrice(row.player.ratings.overall));
    const broke = { ...opened, meta: { ...opened.meta, nilSplit: { retain: 50, portal: 0, recruits: 50 } } };
    const costly = portalView(broke).rows.find(r => r.price > 0 && r.player.portal!.from !== ME)!;
    expect(err(portalAction(broke, { type: 'offer', playerId: costly.player.id }))).toMatch(/portal money left/);
    const free = portalView(broke).rows.find(r => r.price === 0 && r.player.portal!.from !== ME);
    if (free && portalView(broke).spots > 0) expect('patch' in portalAction(broke, { type: 'offer', playerId: free.player.id })).toBe(true);
  });
});

describe('the next year', () => {
  it('nothing carries over: the asks are worked out afresh every winter', () => {
    let s = closed;
    while (s.meta.phase !== 'preseason') s = step(s);
    expect(nilView(s).splitOpen).toBe(true);
    for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); }
    for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
    s = step(s);
    const view = nilView(s);
    expect(view.retentionOpen).toBe(true);
    for (const row of view.asks) expect(row.paid ? row.player.nil : 0).toBe(row.paid ? row.ask : 0);
    for (const p of s.players) if (p.teamId === ME && !askOf(p.ratings.overall)) expect(p.nil ?? 0).toBe(0);
    expect(view.retainSpent).toBeLessThanOrEqual(view.pots.retain);
  }, 300_000);
});
