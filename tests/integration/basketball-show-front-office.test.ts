/**
 * BS Hoops — the video show's front-office topics. The viewer is the GM, so
 * the episode leads with his moves, the contracts coming up and the league's
 * trades, built from the save with facts only (no stock debate lines).
 */
import { describe, it, expect } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '@/../apps/bs-basketball/src/lib/sim/runSimDay';
import { boothFetchOptions } from '@/../apps/bs-basketball/src/lib/show/booth';
import { buildSpotlight } from '@/../apps/bs-basketball/src/lib/show/spotlight';
import { appendTransaction } from '@/../apps/bs-basketball/src/lib/transactions/transactions';
import {
  buildFrontOfficeTopics, expiringContracts, orderStories, storyNotes, MOVE_WINDOW_DAYS,
} from '@/../apps/bs-basketball/src/lib/videoShow/showFrontOffice';
import { capShowTopics } from '@/../apps/bs-basketball/src/lib/videoShow/showScript';
import type { BasketballLeagueState } from '@/../apps/bs-basketball/src/lib/persistence/db';

function league(days = 20): BasketballLeagueState {
  const base = createNewBasketballLeague({ rngSeed: 'front-office' });
  let l: BasketballLeagueState = { ...base, userTeamId: base.teams[0].id };
  for (let i = 0; i < days; i++) { const r = simNextDay(l); if (!r) break; l = r.league; }
  return l;
}

const nameOf = (l: BasketballLeagueState, id: string) => { const p = l.players[id]; return `${p.firstName} ${p.lastName}`; };
const label = (t: BasketballLeagueState['teams'][number]) => `${t.city} ${t.name}`;

/** A trade in the log's own wording (lib/trade/trade.ts). */
function withTrade(l: BasketballLeagueState, a: number, b: number, day?: number): BasketballLeagueState {
  const [ta, tb] = [l.teams[a], l.teams[b]];
  return appendTransaction(l as never, {
    kind: 'trade', season: l.currentSeason, teamIds: [ta.id, tb.id], ...(day == null ? {} : { day }),
    summary: `Trade: ${label(ta)} ↔ ${label(tb)}`,
    detail: `${label(ta)} send ${nameOf(l, ta.playerIds[0] as string)}; ${label(tb)} send ${nameOf(l, tb.playerIds[0] as string)}.`,
  }) as unknown as BasketballLeagueState;
}

describe('Hoops video show — front office topics', () => {
  const base = league();

  it("leads with the GM's own trade and names who moved", () => {
    const l = withTrade(base, 0, 1);
    const topics = buildFrontOfficeTopics(boothFetchOptions(l));
    expect(topics[0].kind).toBe('moves');
    expect(topics[0].headline).toBe(`${l.teams[0].city} make a trade with the ${l.teams[1].name}`);
    const notes = topics[0].exchanges.map(e => e.text).join('\n');
    expect(notes).toContain(nameOf(l, l.teams[0].playerIds[0] as string));
    expect(notes).toContain(nameOf(l, l.teams[1].playerIds[0] as string));
    expect(notes).toMatch(/points, .* rebounds and .* assists a game/);
    expect(notes).toContain(` for ${l.teams[0].city}, at `);
    // Players are matched by name, and two generated players can share one.
    expect(topics[0].playerIds).toEqual(expect.arrayContaining([l.teams[0].playerIds[0], l.teams[1].playerIds[0]]));
    expect(notes).not.toMatch(/undefined|NaN|↔/);
  });

  it('drops a move once it is old news', () => {
    const l = withTrade(base, 0, 1, base.currentTick - MOVE_WINDOW_DAYS - 1);
    expect(buildFrontOfficeTopics(boothFetchOptions(l)).some(t => t.kind === 'moves')).toBe(false);
  });

  it('covers the contracts that run out, with pay and cap room', () => {
    const opts = boothFetchOptions(base)!;
    const expiring = expiringContracts(opts);
    const topic = buildFrontOfficeTopics(opts).find(t => t.kind === 'contracts');
    if (!expiring.length) { expect(topic).toBeUndefined(); return; }
    expect(topic).toBeDefined();
    const notes = topic!.exchanges.map(e => e.text).join('\n');
    expect(notes).toContain(`${expiring[0].firstName} ${expiring[0].lastName}`);
    expect(notes).toMatch(/He makes \$\d+\.\dM this season, the last year of his deal/);
    expect(notes).toMatch(/Payroll is \$[\d.]+M against a \$[\d.]+M cap/);
    expect(topic!.headline).toMatch(/headed for free agency this summer/);
    expect(notes).not.toMatch(/undefined|NaN/);
  });

  it("picks up a trade elsewhere in the league, but not the GM's own", () => {
    const l = withTrade(base, 2, 3);
    const topics = buildFrontOfficeTopics(boothFetchOptions(l));
    const t = topics.find(x => x.kind === 'leagueTrade');
    expect(t).toBeDefined();
    expect(t!.headline).toContain('on the move');
    expect(topics.some(x => x.kind === 'moves')).toBe(false);
  });

  it('gives the front office the episode when there is news', () => {
    const l = withTrade(withTrade(base, 2, 3), 0, 1);
    const front = buildFrontOfficeTopics(boothFetchOptions(l));
    const stories = orderStories(buildSpotlight(l)!.stories, { hasGame: true, hasContracts: front.some(t => t.kind === 'contracts') });
    const episode = capShowTopics([...front, ...stories.map(s => ({ headline: s.headline }))]);
    expect(episode[0].headline).toBe(front[0].headline);
    expect(episode.slice(0, front.length).map(t => t.headline)).toEqual(front.map(t => t.headline));
  });

  it('orders the fallback storylines specific-first and never repeats the game', () => {
    const stories = buildSpotlight(base)!.stories;
    const ordered = orderStories(stories, { hasGame: true, hasContracts: true });
    const cats = ordered.map(s => s.category);
    expect(cats).not.toContain('Your Team');
    expect(cats).not.toContain('Cap');
    if (cats.includes('Star Watch') && cats.includes('Record')) expect(cats.indexOf('Star Watch')).toBeLessThan(cats.indexOf('Record'));
    // Notes are the headline's fact, not the stock debate.
    for (const s of ordered) {
      const notes = storyNotes(s);
      expect(notes).toHaveLength(1);
      expect(notes[0].text).not.toMatch(/[A-Z]{5,}!|Marcus|Tony/);
    }
  });
});
