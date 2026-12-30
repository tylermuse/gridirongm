/**
 * News (step 21): headlines and recaps written from templates, worked out from
 * the save and never stored.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { HELP_SHEET } from '@/../apps/bs-college-football/src/lib/feedback/helpSheet';
import { KIND_LABEL, headlines, newsPage, newsWeeks, type NewsItem } from '@/../apps/bs-college-football/src/lib/league/news';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { rankPrograms } from '@/../apps/bs-college-football/src/lib/league/rankings';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { REGULAR_SEASON_WEEKS, type LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';

const ME = 'bois';
let fresh: LeagueState;
const atWeek = new Map<number, LeagueState>();   // the league just after each regular-season week
let titles: LeagueState;      // conference championships played
let crowned: LeagueState;     // the playoff is over
let departures: LeagueState;
let signed: LeagueState;
const school = (s: LeagueState, id: string) => s.programs.find(p => p.id === id)!.school;

/** Every story is well formed: nothing blank, nothing unfilled, every link goes somewhere. */
function check(state: LeagueState, items: NewsItem[]) {
  expect(items.length).toBeLessThanOrEqual(14);
  expect(new Set(items.map(i => i.id)).size).toBe(items.length);
  for (const item of items) {
    expect(KIND_LABEL[item.kind]).toBeTruthy();
    expect(item.headline.length).toBeGreaterThan(10);
    for (const text of [item.headline, item.body]) {
      expect(text).not.toMatch(/undefined|NaN|null|\[object|A player|  /);
      expect(text).not.toMatch(/^\s|\s$/);
    }
    if (item.gameId) expect(state.games.some(g => g.id === item.gameId)).toBe(true);
    if (item.playerId) expect(state.players.some(p => p.id === item.playerId)).toBe(true);
    if (item.programId) expect(state.programs.some(p => p.id === item.programId)).toBe(true);
  }
}

beforeAll(() => {
  fresh = createLeague({ seed: 2026, userProgramId: ME, roster: rosterJson as unknown as RosterFile, now: 1_000 });
  let s = fresh;
  for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); atWeek.set(s.meta.week, s); }
  s = applyPatch(s, advancePostseason(s)!.patch);
  titles = s;
  for (let i = 0; i < 12 && !s.meta.postseason?.championId; i++) s = applyPatch(s, advancePostseason(s)!.patch);
  crowned = s;
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  departures = applyPatch(s, advanceOffseason(s)!.patch);
  s = departures;
  while (s.meta.phase !== 'incoming') s = applyPatch(s, advanceOffseason(s)!.patch);
  signed = s;
}, 300_000);

describe('before the season', () => {
  it('says who starts on top and where the coach\'s team stands', () => {
    const page = newsPage(fresh);
    expect(page).toMatchObject({ title: '2026 preseason', week: 0, weeks: [0] });
    check(fresh, page.items);
    const order = rankPrograms({ ...fresh, games: [] }).order;
    expect(page.items[0].headline).toBe(`${school(fresh, order[0])} opens the 2026 season at No. 1`);
    expect(page.items[1].headline).toContain('Boise State');
    expect(page.items[1].body).toMatch(/The opener is (at home against|at) .+ in week \d+\./);
    expect(headlines(fresh, 3)).toEqual(page.items.slice(0, 3));
  });
});

describe('a week of the season', () => {
  it('leads with a recap of the coach\'s game: score, leaders, records and the next opponent', () => {
    let seen = 0;
    for (const [week, s] of atWeek) {
      const game = s.games.find(g => g.season === 2026 && g.week === week && (g.homeId === ME || g.awayId === ME));
      const page = newsPage(s);
      expect(page.title).toBe(`Week ${week}`);
      if (!game) { expect(page.items.some(i => i.kind === 'yours')).toBe(false); continue; }
      seen++;
      const story = page.items[0];
      expect(story.kind).toBe('yours');
      expect(story.gameId).toBe(game.id);
      expect(story.headline).toContain('Boise State');
      expect(story.headline).toContain(`${Math.max(game.homeScore, game.awayScore)}-${Math.min(game.homeScore, game.awayScore)}`);
      expect(story.body).toMatch(/(threw|ran|caught passes) for \d+ yards?/);
      expect(story.body).toMatch(/Boise State is \d+-\d+/);
      if (week < REGULAR_SEASON_WEEKS && s.games.some(g => g.season === 2026 && g.week > week && !g.kind && (g.homeId === ME || g.awayId === ME))) expect(story.body).toMatch(/Next: .+ in week \d+\.$/);
    }
    expect(seen).toBe(12);
  });

  it('every week has well-formed stories, and the same ones each time it is opened', () => {
    const kinds: Record<string, number> = {};
    let total = 0, slowest = 0;
    for (const [week, s] of atWeek) {
      const t0 = performance.now();
      const page = newsPage(s);
      slowest = Math.max(slowest, performance.now() - t0);
      check(s, page.items);
      expect(page.items.length).toBeGreaterThanOrEqual(3);
      expect(newsPage(s)).toEqual(page);
      expect(newsPage(s, week)).toEqual(page);
      for (const item of page.items) kinds[item.kind] = (kinds[item.kind] ?? 0) + 1;
      total += page.items.length;
    }
    console.log(`14 weeks: ${total} stories, ${JSON.stringify(kinds)}; slowest week ${slowest.toFixed(0)} ms`);
    for (const kind of ['yours', 'upset', 'ranked', 'star', 'rivalry']) expect(kinds[kind]).toBeGreaterThan(0);
    expect(slowest).toBeLessThan(200);
  });

  it('an upset is a ranked team losing to an unranked one or one ten places below; ranked games name both ranks', () => {
    let upsets = 0, ranked = 0;
    for (const s of atWeek.values()) for (const item of newsPage(s).items) {
      if (item.kind === 'upset') { upsets++; expect(item.headline).toMatch(/^(Unranked|No\. \d+) .+ (stuns|shocks|knocks off|upsets) No\. \d+ .+, \d+-\d+$/); }
      if (item.kind === 'ranked') { ranked++; expect(item.headline.match(/No\. \d+/g)).toHaveLength(2); }
    }
    expect(upsets).toBeGreaterThan(3);
    expect(ranked).toBeGreaterThan(10);
  });

  it('counts the unbeaten only from week 7, and reports the coach\'s commitments', () => {
    for (const [week, s] of atWeek) if (week < 7) expect(newsPage(s).items.some(i => i.kind === 'unbeaten')).toBe(false);
    const late = [...atWeek].filter(([week]) => week >= 7).flatMap(([, s]) => newsPage(s).items.filter(i => i.kind === 'unbeaten'));
    expect(late.length).toBeGreaterThan(0);
    for (const item of late) expect(item.body).toMatch(/\(\d+-0\)/);
    const commits = [...atWeek.values()].flatMap(s => newsPage(s).items.filter(i => i.kind === 'recruiting'));
    expect(commits.length).toBeGreaterThan(0);
    for (const item of commits) expect(item.headline).toMatch(/^\d-star \w+ .+ commits to Boise State$/);
  });

  it('earlier weeks can be read back during the season, and a week that does not exist shows the latest', () => {
    const s = atWeek.get(10)!;
    expect(newsWeeks(s)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const back = newsPage(s, 4);
    expect(back.title).toBe('Week 4');
    check(s, back.items);
    // The same games as when the week was new.
    const then = newsPage(atWeek.get(4)!);
    expect(back.items.find(i => i.kind === 'yours')?.gameId).toBe(then.items.find(i => i.kind === 'yours')?.gameId);
    expect(newsPage(s, 99).week).toBe(10);
    expect(newsPage(s, 0).title).toBe('2026 preseason');
  });
});

describe('the postseason', () => {
  it('reports every conference championship', () => {
    const page = newsPage(titles);
    expect(page.title).toBe('Conference championships');
    check(titles, page.items);
    const games = titles.games.filter(g => g.kind === 'title' && g.played);
    expect(page.items.filter(i => i.kind === 'title' || i.kind === 'yours')).toHaveLength(games.length);
    for (const item of page.items.filter(i => i.kind === 'title')) expect(item.headline).toMatch(/ wins the .+ championship, \d+-\d+ over /);
  });

  it('names the national champion and the award winners, not the finalists', () => {
    const page = newsPage(crowned);
    check(crowned, page.items);
    const champion = page.items.find(i => i.kind === 'champion')!;
    expect(champion.headline).toBe(`${school(crowned, crowned.meta.postseason!.championId!)} wins the national championship`);
    const awards = page.items.filter(i => i.kind === 'award');
    expect(awards.length).toBeGreaterThan(0);
    for (const item of awards) expect(item.headline).not.toMatch(/finalist/i);
    expect(awards[0].headline).toMatch(/ wins Player of the Year$/);
  });
});

describe('the winter', () => {
  it('shows the offseason\'s news as it happens, and no longer last season\'s weeks', () => {
    const early = newsPage(departures);
    expect(early).toMatchObject({ title: 'The offseason', week: null, weeks: [] });
    check(departures, early.items);
    expect(early.items.some(i => i.kind === 'coach')).toBe(true);
    expect(early.items.some(i => i.headline.includes('left Boise State'))).toBe(true);
    expect(early.items.some(i => i.kind === 'portal' || i.kind === 'signing')).toBe(false);
    expect(newsPage(departures, 8).title).toBe('The offseason');

    const late = newsPage(signed);
    check(signed, late.items);
    expect(late.items[0].headline).toMatch(/ signs the No\. 1 class$/);
    expect(late.items.some(i => /^Boise State's class ranks No\. \d+$/.test(i.headline))).toBe(true);
    expect(late.items.some(i => /^The portal closes: \d+ players have new schools$/.test(i.headline))).toBe(true);
    expect(late.items.some(i => i.kind === 'coach')).toBe(true);
  });

  it('the new season opens with its own preseason page, including the top recruiting class', () => {
    let s = signed;
    while (s.meta.phase !== 'preseason') s = applyPatch(s, advanceOffseason(s)!.patch);
    const page = newsPage(s);
    expect(page).toMatchObject({ title: '2027 preseason', week: 0, weeks: [0] });
    check(s, page.items);
    expect(page.items.some(i => / signed the No\. 1 recruiting class$/.test(i.headline))).toBe(true);
  });
});

describe('cost', () => {
  it('nothing is stored: the league is the same after the news is read', () => {
    const s = atWeek.get(8)!;
    const before = JSON.stringify(s.meta) + s.games.length + s.players.length;
    newsPage(s); newsPage(s, 3); headlines(s);
    expect(JSON.stringify(s.meta) + s.games.length + s.players.length).toBe(before);
    expect(Object.keys(s.meta)).not.toContain('news');
  });

  it('the help sheet still fits', () => {
    console.log(`help sheet: ${HELP_SHEET.length} of 24000 characters`);
    expect(HELP_SHEET.length).toBeLessThan(24_000);
  });
});
