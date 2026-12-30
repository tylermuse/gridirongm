/**
 * The weekly recruiting loop (step 15): boards, weekly points, the six actions,
 * CPU programs playing by the same rules, and auto-recruit.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { migrateLeague } from '@/../apps/bs-college-football/src/lib/league/migrate';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import {
  BOARD_MAX, COST, SUITOR_MAX, WEEKLY_POINTS, autoRecruit, boardView, ceiling, fit, programProfiles, recruitAction, recruitingWeek,
  scoutingView, setAutoRecruit, userBoard, type RecruitAction, type WeekGame,
} from '@/../apps/bs-college-football/src/lib/league/recruiting';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { SCHEMA_VERSION, type LeagueState, type Recruit } from '@/../apps/bs-college-football/src/lib/league/types';

const roster = rosterJson as unknown as RosterFile;
const ME = 'bois';
let league: LeagueState;
beforeAll(() => {
  league = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
  // The staff may fill the board to its limit; these tests add prospects, so make room for a few.
  for (const row of boardView(league).rows.slice(-4)) {
    const result = recruitAction(league, { type: 'remove', recruitId: row.recruit.id });
    if ('patch' in result) league = applyPatch(league, result.patch);
  }
});

const act = (state: LeagueState, action: RecruitAction): LeagueState => {
  const result = recruitAction(state, action);
  if ('error' in result) throw new Error(result.error);
  return applyPatch(state, result.patch);
};
const errorOf = (state: LeagueState, action: RecruitAction) => { const r = recruitAction(state, action); return 'error' in r ? r.error : null; };
const mine = (state: LeagueState, id: string) => state.recruits.find(r => r.id === id)!.considering.find(s => s.p === ME);
const boardOf = (state: LeagueState, programId: string) => state.recruits.filter(r => !r.committedTo && r.considering.some(s => s.p === programId));
/** A prospect nobody is on yet, so the tests do not depend on who the CPU chose. */
const freeProspect = (state: LeagueState, skip = 0): Recruit => state.recruits.filter(r => !r.considering.length && r.stars === 3)[skip];

describe('opening recruiting', () => {
  it('gives every program a board of at most 35 and every prospect at most 12 suitors', () => {
    for (const p of league.programs) {
      const n = boardOf(league, p.id).length;
      expect(n).toBeLessThanOrEqual(BOARD_MAX);
      expect(n).toBeGreaterThan(10);
    }
    for (const r of league.recruits) {
      expect(r.considering.length).toBeLessThanOrEqual(SUITOR_MAX);
      expect(r.committedTo).toBeNull();
      expect(r.decides).toBeGreaterThanOrEqual(2);
    }
  });

  it('starts the coach with a full week of points, a board his staff drew up, and the staff on auto', () => {
    const board = userBoard(league);
    expect(board).toMatchObject({ programId: ME, points: WEEKLY_POINTS, auto: true, visits: [], log: [] });
    expect(boardOf(league, ME).length).toBeGreaterThan(20);
    expect(boardOf(league, ME).every(r => !r.considering.find(s => s.p === ME)!.o)).toBe(true);
    expect(league.boards).toHaveLength(1);
  });

  it('programs chase prospects at their own level: the best programs are on the five-stars', () => {
    const rank = new Map([...league.programs].sort((a, b) => b.prestige - a.prestige).map((p, i) => [p.id, i + 1]));
    const onFiveStars = league.recruits.filter(r => r.stars === 5).flatMap(r => r.considering.map(s => rank.get(s.p)!));
    expect(onFiveStars.length).toBeGreaterThan(60);
    expect(onFiveStars.filter(n => n <= 40).length / onFiveStars.length).toBeGreaterThan(0.9);
    // ...and the weakest are not left without anyone to recruit.
    const weakest = [...rank].filter(([, n]) => n > 118).map(([id]) => id);
    for (const id of weakest) expect(boardOf(league, id).length).toBeGreaterThan(10);
  });
});

describe('the six actions', () => {
  it('add puts a prospect on the board, and remove takes him off', () => {
    const r = freeProspect(league);
    const added = act(league, { type: 'add', recruitId: r.id });
    expect(mine(added, r.id)!.i).toBeGreaterThan(0);
    expect(userBoard(added).points).toBe(WEEKLY_POINTS);
    expect(errorOf(added, { type: 'add', recruitId: r.id })).toMatch(/already on your board/);
    expect(mine(act(added, { type: 'remove', recruitId: r.id }), r.id)).toBeUndefined();
    expect(errorOf(league, { type: 'contact', recruitId: r.id })).toMatch(/not on your board/);
  });

  it('contact, offer and pitch each cost points, raise interest and say by how much', () => {
    const r = freeProspect(league);
    let s = act(league, { type: 'add', recruitId: r.id });
    const start = mine(s, r.id)!.i;
    s = act(s, { type: 'contact', recruitId: r.id });
    s = act(s, { type: 'offer', recruitId: r.id });
    s = act(s, { type: 'pitch', recruitId: r.id, priority: 'proximity' });
    expect(userBoard(s).points).toBe(WEEKLY_POINTS - COST.contact - COST.offer - COST.pitch);
    expect(mine(s, r.id)!.i).toBeGreaterThan(start);
    expect(mine(s, r.id)!.o).toBe(1);
    const log = userBoard(s).log.filter(e => e.recruitId === r.id);
    expect(log.map(e => e.text.split(' ')[0])).toEqual(['Added', 'Contact', 'Offer', 'Pitch']);
    expect(log.slice(1).every(e => e.delta > 0)).toBe(true);
    expect(Math.abs(log.slice(1).reduce((n, e) => n + e.delta, 0) - (mine(s, r.id)!.i - start))).toBeLessThan(0.31);
    // Once a week each.
    expect(errorOf(s, { type: 'contact', recruitId: r.id })).toMatch(/already contacted/);
    expect(errorOf(s, { type: 'pitch', recruitId: r.id, priority: 'nil' })).toMatch(/already made your pitch/);
    expect(errorOf(s, { type: 'offer', recruitId: r.id })).toMatch(/already has your offer/);
  });

  it('a pitch lands harder on what he cares about most', () => {
    const r = freeProspect(league);
    const s = act(league, { type: 'add', recruitId: r.id });
    const pf = programProfiles(s).get(ME)!;
    const gains = r.priorities.map((_, k) => mine(act(s, { type: 'pitch', recruitId: r.id, priority: (['playingTime', 'proximity', 'prestige', 'nil', 'coachStability', 'proPipeline'] as const)[k] }), r.id)!.i - mine(s, r.id)!.i);
    expect(Math.max(...gains)).toBeGreaterThan(Math.min(...gains) * 1.5);
    expect(fit(pf, r)).toBeGreaterThan(0);
  });

  it('scouting narrows his ratings to a range that holds the truth, and names what he wants', () => {
    const r = freeProspect(league);
    let s = act(league, { type: 'add', recruitId: r.id });
    expect(scoutingView(s.meta.seed, r, 0).overall).toBeNull();
    let width = Infinity;
    for (let level = 1; level <= 3; level++) {
      s = act(s, { type: 'scout', recruitId: r.id });
      const view = scoutingView(s.meta.seed, r, userBoard(s).scouted[r.id]);
      expect(view.overall![0]).toBeLessThanOrEqual(r.overall);
      expect(view.overall![1]).toBeGreaterThanOrEqual(r.overall);
      expect(view.potential![0]).toBeLessThanOrEqual(r.potential);
      expect(view.potential![1]).toBeGreaterThanOrEqual(r.potential);
      expect(view.overall![1] - view.overall![0]).toBeLessThan(width);
      width = view.overall![1] - view.overall![0];
      expect(view.priorities).toHaveLength([1, 3, 6][level - 1]);
    }
    expect(width).toBe(0);
    expect(scoutingView(s.meta.seed, r, 3).priorities[0].weight).toBe(Math.max(...r.priorities));
    expect(errorOf(s, { type: 'scout', recruitId: r.id })).toMatch(/nothing more to learn/);
    expect(userBoard(s).points).toBe(WEEKLY_POINTS - 3 * COST.scout);
  });

  it('an NIL offer comes out of the class budget, moves a prospect who wants money, and can only go up', () => {
    const r = league.recruits.filter(x => !x.considering.length && x.stars === 3).sort((a, b) => b.priorities[3] - a.priorities[3])[0];
    let s = act(league, { type: 'add', recruitId: r.id });
    const before = boardView(s).nilLeft;
    const at = mine(s, r.id)!.i;
    s = act(s, { type: 'nil', recruitId: r.id, amount: 30 });
    expect(mine(s, r.id)).toMatchObject({ n: 30 });
    expect(mine(s, r.id)!.i).toBeGreaterThan(at);
    expect(boardView(s).nilLeft).toBe(before - 30);
    expect(errorOf(s, { type: 'nil', recruitId: r.id, amount: 20 })).toMatch(/only go up/);
    expect(errorOf(s, { type: 'nil', recruitId: r.id, amount: before + 1 })).toMatch(/NIL money left/);
  });

  it('refuses what the week cannot pay for, and a board past 35', () => {
    let s = league;
    const free = league.recruits.filter(r => !r.considering.length);
    const room = BOARD_MAX - boardOf(s, ME).length;
    for (let k = 0; k < room; k++) s = act(s, { type: 'add', recruitId: free[k].id });
    expect(boardOf(s, ME)).toHaveLength(BOARD_MAX);
    expect(errorOf(s, { type: 'add', recruitId: free[room].id })).toMatch(/board is full/);
    const onBoard = boardOf(s, ME);
    for (let k = 0; k < Math.floor(WEEKLY_POINTS / COST.scout); k++) s = act(s, { type: 'scout', recruitId: onBoard[k].id });
    expect(userBoard(s).points).toBeLessThan(COST.scout);
    expect(errorOf(s, { type: 'scout', recruitId: onBoard[20].id })).toMatch(/costs 8 points/);
  });

  it('a visit needs a home game, is settled by the result, and says who you beat', () => {
    // Find the coach's first home week.
    let s = applyPatch(league, setAutoRecruit(league, false));
    while (!boardView(s).homeGame) s = applyPatch(s, simWeek(s)!.patch);
    const away = applyPatch(league, setAutoRecruit(league, false));
    const r = freeProspect(s);
    if (!boardView(away).homeGame) {
      const a = act(away, { type: 'add', recruitId: r.id });
      expect(errorOf(a, { type: 'visit', recruitId: r.id })).toMatch(/home game/);
    }
    s = act(s, { type: 'add', recruitId: r.id });
    s = act(s, { type: 'offer', recruitId: r.id });
    const before = mine(s, r.id)!.i;
    s = act(s, { type: 'visit', recruitId: r.id });
    expect(mine(s, r.id)!.i).toBe(before);
    expect(userBoard(s).visits).toEqual([r.id]);
    expect(errorOf(s, { type: 'visit', recruitId: r.id })).toMatch(/already set/);
    const result = simWeek(s)!;
    const after = applyPatch(s, result.patch);
    const event = userBoard(after).log.find(e => e.recruitId === r.id && e.text.startsWith('Visit:'))!;
    const won = result.userGame!.homeScore > result.userGame!.awayScore;
    expect(event.text).toMatch(won ? /^Visit: you beat / : /^Visit: you lost to /);
    expect(event.delta > 0).toBe(won || event.delta > 0);
    if (!after.recruits.find(x => x.id === r.id)!.committedTo) expect(mine(after, r.id)!.v).toBe(1);
    expect(userBoard(after).visits).toEqual([]);
    expect(userBoard(after).points).toBe(WEEKLY_POINTS);
  });
});

describe('a week of recruiting', () => {
  const games = new Map<string, WeekGame>();

  it('is the same every time for the same league and week', () => {
    const a = recruitingWeek(league, 1, games), b = recruitingWeek(league, 1, games);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.recruits!.length).toBeGreaterThan(1000);
  });

  it('for all 138 programs takes far less than the 300 ms budget', () => {
    let s = league;
    const times: number[] = [];
    for (let week = 1; week <= 6; week++) {
      const t = performance.now();
      const patch = recruitingWeek(s, week, games);
      times.push(performance.now() - t);
      s = applyPatch(s, patch);
    }
    console.log(`CPU recruiting, ms a week: ${times.map(t => t.toFixed(0)).join(' ')}`);
    expect(Math.max(...times.slice(1))).toBeLessThan(300);
  });

  it('tells the coach why a prospect moved, and drops interest in one he ignores', () => {
    const r = freeProspect(league);
    let s = applyPatch(league, setAutoRecruit(league, false));
    s = act(s, { type: 'add', recruitId: r.id });
    const start = mine(s, r.id)!.i;
    s = applyPatch(s, recruitingWeek(s, 1, games));
    const pf = programProfiles(s).get(ME)!;
    const expected = start + 0.05 * (fit(pf, r) - start);
    // He was worked this week (adding him counts for nothing, so he was not): the pull toward fit, less neglect.
    expect(mine(s, r.id)!.i).toBeCloseTo(expected - 1.2, 0);
    const event = userBoard(s).log.find(e => e.recruitId === r.id && e.week === 1 && e.delta !== 0);
    if (event) expect(event.text).toMatch(/quiet on him|suits what he wants/);
  });

  it('effort cannot push interest past the ceiling his fit sets', () => {
    expect(ceiling(30, false)).toBeLessThan(ceiling(70, false));
    expect(ceiling(50, true)).toBeGreaterThan(ceiling(50, false));
    let s = applyPatch(league, setAutoRecruit(league, false));
    const r = freeProspect(s);
    s = act(s, { type: 'add', recruitId: r.id });
    s = act(s, { type: 'offer', recruitId: r.id });
    for (let week = 1; week <= 12; week++) {
      if (s.recruits.find(x => x.id === r.id)!.committedTo) break;
      s = act(s, { type: 'contact', recruitId: r.id });
      s = act(s, { type: 'pitch', recruitId: r.id, priority: 'proximity' });
      const top = ceiling(fit(programProfiles(s).get(ME)!, r), false);
      expect(mine(s, r.id)!.i).toBeLessThan(top + 3);
      s = applyPatch(s, { ...recruitingWeek(s, week, games), meta: { ...s.meta, week } });
    }
  });
});

describe('auto-recruit', () => {
  it('fills the board, spends the week and plays by the rules', () => {
    const patch = autoRecruit(league);
    const s = applyPatch(league, patch);
    const board = boardOf(s, ME);
    expect(board.length).toBeGreaterThan(20);
    expect(board.length).toBeLessThanOrEqual(BOARD_MAX);
    expect(userBoard(s).points).toBeLessThan(COST.pitch + COST.contact);
    expect(userBoard(s).points).toBeGreaterThanOrEqual(0);
    expect(board.filter(r => r.considering.find(x => x.p === ME)!.o).length).toBeGreaterThanOrEqual(4);
    // Its targets are prospects a program at this level can get, not the top of the class.
    const ranks = board.map(r => r.rank).sort((a, b) => a - b);
    expect(ranks[0]).toBeGreaterThan(300);
    // Running it again the same week spends nothing more.
    const again = applyPatch(s, autoRecruit(s));
    expect(userBoard(again).points).toBe(userBoard(s).points);
  });

  it('a season on auto lands a class near where a CPU program at that level does', () => {
    let s = league;
    let told = 0, lost = 0, won = 0;
    for (let week = 1; week <= 14; week++) {
      s = applyPatch(s, simWeek(s)!.patch);
      told += userBoard(s).log.filter(e => e.week === week && e.text === 'Committed to you').length;
      lost += userBoard(s).log.filter(e => e.week === week && e.text.startsWith('Flipped to') && !e.text.startsWith('Flipped to you')).length;
      won += userBoard(s).log.filter(e => e.week === week && e.text.startsWith('Flipped to you')).length;
    }
    const classes = new Map<string, Recruit[]>();
    for (const r of s.recruits) if (r.committedTo) classes.set(r.committedTo, [...(classes.get(r.committedTo) ?? []), r]);
    const sizes = [...classes.values()].map(c => c.length).sort((a, b) => a - b);
    const committed = s.recruits.filter(r => r.committedTo).length;
    const rank = new Map([...s.programs].sort((a, b) => b.prestige - a.prestige).map((p, i) => [p.id, i + 1]));
    const five = s.recruits.filter(r => r.stars === 5 && r.committedTo).map(r => rank.get(r.committedTo!)!);
    console.log(`after 14 weeks: ${committed} of ${s.recruits.length} committed; class sizes ${sizes[0]}/${sizes[sizes.length >> 1]}/${sizes[sizes.length - 1]} (min/median/max); ` +
      `user class ${classes.get(ME)?.length ?? 0}; five-stars committed ${five.length}, to programs ranked ${five.sort((a, b) => a - b).join(' ')}`);
    expect(committed / s.recruits.length).toBeGreaterThan(0.6);
    expect(classes.size).toBe(138);
    expect(classes.get(ME)!.length).toBeGreaterThanOrEqual(sizes[Math.floor(sizes.length * 0.2)]);
    expect(five.filter(n => n <= 30).length / five.length).toBeGreaterThan(0.8);
    // Nobody commits without an offer, or to a program that ran out of room.
    for (const r of s.recruits) if (r.committedTo) expect(r.considering.find(x => x.p === r.committedTo)?.o).toBe(1);
    for (const pf of programProfiles(s).values()) expect(pf.room).toBeGreaterThanOrEqual(0);
    // The coach is told about every commitment on his board, and about every one he loses or wins by a flip.
    expect(told - lost + won).toBe(classes.get(ME)!.length);
    expect(userBoard(s).log.length).toBeLessThanOrEqual(300);
  }, 120_000);
});

describe('saving', () => {
  it('boards and suitors come back from the database and from a snapshot', async () => {
    let s = act(league, { type: 'add', recruitId: freeProspect(league).id });
    await saveLeague(s);
    const patch = autoRecruit(s);
    await saveChanges(s.meta.id, patch);
    s = applyPatch(s, patch);
    const loaded = await loadLeague(s.meta.id);
    expect(loaded!.boards).toEqual(s.boards);
    expect(loaded!.recruits.map(r => r.considering)).toEqual([...s.recruits].sort((a, b) => a.rank - b.rank).map(r => r.considering));
    const back = fromSnapshotJson(toSnapshotJson(s));
    expect(back.boards).toEqual(s.boards);
  });

  it('a league from before recruiting opened gets boards when loaded', () => {
    const old: LeagueState = {
      ...league, boards: undefined as unknown as LeagueState['boards'], meta: { ...league.meta, schemaVersion: 4 },
      recruits: league.recruits.map(r => { const { decides: _d, ...rest } = r; void _d; return { ...rest, considering: [] } as unknown as Recruit; }),
    };
    const migrated = migrateLeague(old)!;
    expect(migrated.state.meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.state.boards).toHaveLength(1);
    expect(migrated.state.recruits.every(r => r.decides >= 2)).toBe(true);
    expect(migrated.state.recruits.filter(r => r.considering.length).length).toBeGreaterThan(1000);
    expect(migrated.patch.boards).toHaveLength(1);
    expect(migrateLeague(migrated.state)).toBeNull();
  });
});
