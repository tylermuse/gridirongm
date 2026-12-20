/**
 * BS Hoops: the grade reveal after a user trade and the dashboard's arrival
 * note (HOOPS-PARITY PR 8).
 *
 * Pure pieces only: the user-side grade the Trade Center cards already show,
 * the line under the letter, and the optional pending-arrivals queue on the
 * league (old saves have no such field and must load unchanged).
 */

import { describe, it, expect } from 'vitest';
import { basketballTradeValue, type BasketballPlayer } from '@bs/sport-basketball';
import type { PlayerId, TeamId } from '@bs/core/adapter';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '../../apps/bs-basketball/src/lib/sim/runSimDay';
import { findDealsForPlayer, type DealSuggestion } from '../../apps/bs-basketball/src/lib/trade/finder';
import { computeTradeGrade, type TradeGrade } from '../../apps/bs-basketball/src/lib/trade/history';
import { getTeamPicks, pickFromId, pickValue } from '../../apps/bs-basketball/src/lib/trade/picks';
import { acceptTradeProposal, getPendingProposals, proposalToDeal } from '../../apps/bs-basketball/src/lib/trade/proposals';
import { proposeTrade, type TradeSideInput } from '../../apps/bs-basketball/src/lib/trade/trade';
import {
  buildTradeGradeReveal,
  formatTradePts,
  gradeTradeForUser,
  tradeAssetsValue,
  tradeGradeLine,
  tradeGradeRevealFromValues,
} from '../../apps/bs-basketball/src/lib/trade/gradeReveal';
import {
  MAX_PENDING_ARRIVALS,
  addPendingArrivals,
  arrivalLine,
  arrivalsFromTrade,
  clearPendingArrivals,
  describeArrivals,
  getPendingArrivals,
  type PendingArrival,
} from '../../apps/bs-basketball/src/lib/trade/arrivals';

type League = ReturnType<typeof createNewBasketballLeague>;

function base(seed = 'grade-reveal'): League {
  const l = createNewBasketballLeague({ rngSeed: seed });
  return { ...l, userTeamId: l.teams[0].id };
}

const playersOf = (l: League) => l.players as Record<string, BasketballPlayer>;

function rosterByOvr(l: League, teamIndex: number): BasketballPlayer[] {
  return (l.teams[teamIndex].playerIds as string[])
    .map(id => playersOf(l)[id])
    .sort((a, b) => b.ratings.overall - a.ratings.overall);
}

function sidesOf(l: League, d: DealSuggestion): TradeSideInput[] {
  return [
    { teamId: l.userTeamId as TeamId, playerIds: d.giveIds as PlayerId[], pickIds: d.givePickIds ?? [] },
    { teamId: d.partnerTeamId as TeamId, playerIds: d.getIds as PlayerId[], pickIds: d.getPickIds ?? [] },
  ];
}

/** A deal the partner accepts, found the way the Trade Finder finds one. */
function acceptableDeal(l: League): DealSuggestion {
  for (const p of rosterByOvr(l, 0)) {
    const deals = findDealsForPlayer(l, p.id);
    if (deals.length > 0) return deals[0];
  }
  throw new Error('no acceptable deal found for the fixture league');
}

describe('the user-side trade grade', () => {
  const league = base();
  const mine = rosterByOvr(league, 0);
  const theirs = rosterByOvr(league, 1);
  const myPick = getTeamPicks(league, league.teams[0].id)[0];
  const theirPick = getTeamPicks(league, league.teams[1].id)[0];

  it('values a side exactly as the Trade Center cards did: player trade value plus pick value', () => {
    const season = league.currentSeason;
    const playerIds = [mine[0].id, mine[4].id] as string[];
    const expected =
      playerIds.reduce((s, id) => s + basketballTradeValue(playersOf(league)[id], { season }), 0) +
      pickValue(league, pickFromId(league, myPick.id)!);
    expect(tradeAssetsValue(league, playerIds, [myPick.id])).toBe(expected);
    expect(tradeAssetsValue(league, playerIds)).toBe(expected - pickValue(league, myPick));
  });

  it('ignores ids that are not in the league instead of throwing', () => {
    expect(tradeAssetsValue(league, ['nobody'], ['no-such-pick'])).toBe(0);
    expect(tradeAssetsValue(league, [], [])).toBe(0);
  });

  it('grades what the user gets against what the user sends', () => {
    const deal = { giveIds: [mine[6].id as string], getIds: [theirs[0].id as string], givePickIds: [], getPickIds: [theirPick.id] };
    const g = gradeTradeForUser(league, deal);
    expect(g.receiveValue).toBe(tradeAssetsValue(league, deal.getIds, deal.getPickIds));
    expect(g.sendValue).toBe(tradeAssetsValue(league, deal.giveIds, deal.givePickIds));
    expect(g.grade).toBe(computeTradeGrade(g.receiveValue, g.sendValue));
    // A role player for their best player and a pick is a win for the user.
    expect(g.receiveValue).toBeGreaterThan(g.sendValue);
    expect(['A+', 'A']).toContain(g.grade);

    // The same deal seen from the other chair is the mirror image.
    const flipped = gradeTradeForUser(league, { giveIds: deal.getIds, getIds: deal.giveIds, givePickIds: deal.getPickIds, getPickIds: [] });
    expect(flipped.receiveValue).toBe(g.sendValue);
    expect(flipped.sendValue).toBe(g.receiveValue);
    expect(['D', 'F']).toContain(flipped.grade);
  });

  it('builds the reveal from the sides of a trade, user first', () => {
    const sides = [
      { teamId: league.teams[0].id, playerIds: [mine[6].id], pickIds: [] as string[] },
      { teamId: league.teams[1].id, playerIds: [theirs[0].id], pickIds: [theirPick.id] },
    ];
    const reveal = buildTradeGradeReveal(league, sides);
    const g = gradeTradeForUser(league, { giveIds: [mine[6].id], getIds: [theirs[0].id], getPickIds: [theirPick.id] });
    expect(reveal.grade).toBe(g.grade);
    expect(reveal.receiveValue).toBe(g.receiveValue);
    expect(reveal.sendValue).toBe(g.sendValue);
    expect(reveal.partnerTeamId).toBe(league.teams[1].id);
    expect(reveal.partnerName).toBe(`${league.teams[1].city} ${league.teams[1].name}`);
    expect(reveal.line).toBe(tradeGradeLine(g.grade, g.receiveValue, g.sendValue));
  });

  it('still reveals a grade when only draft picks come back', () => {
    const sides = [
      { teamId: league.teams[0].id, playerIds: [mine[8].id], pickIds: [] as string[] },
      { teamId: league.teams[1].id, playerIds: [] as string[], pickIds: [theirPick.id] },
    ];
    const reveal = buildTradeGradeReveal(league, sides);
    expect(reveal.receiveValue).toBe(pickValue(league, theirPick));
    expect(reveal.grade).toBe(computeTradeGrade(reveal.receiveValue, reveal.sendValue));
    // ...and nobody is queued for the arrival note.
    expect(arrivalsFromTrade(league, sides)).toEqual([]);
  });

  it('builds the same reveal from two totals already in hand (draft-day swaps)', () => {
    const r = tradeGradeRevealFromValues(league, league.teams[2].id, 1500, 1000);
    expect(r.grade).toBe(computeTradeGrade(1500, 1000));
    expect(r.partnerName).toBe(`${league.teams[2].city} ${league.teams[2].name}`);
    expect(tradeGradeRevealFromValues(league, 'gone', 10, 10).partnerName).toBe('');
  });
});

describe('the line under the letter', () => {
  it('formats PTS like the Evaluation panel', () => {
    expect(formatTradePts(1234.4)).toBe('1,234');
    expect(formatTradePts(-1500)).toBe('-1,500');
    expect(formatTradePts(0)).toBe('0');
  });

  it('calls an exactly even deal even', () => {
    expect(tradeGradeLine('B', 800, 800)).toBe('Dead even. Nobody got fleeced.');
  });

  it('names the gap in PTS for every grade', () => {
    const cases: [TradeGrade, number, number, string][] = [
      ['A+', 2240, 1000, 'A heist. You came out 1,240 pts ahead.'],
      ['A', 1250, 1000, 'You won this one by 250 pts.'],
      ['B+', 1100, 1000, 'You came out ahead by 100 pts.'],
      ['B', 1010, 1000, 'About even. You are up 10 pts.'],
      ['B', 1000, 1010, 'About even. You gave up 10 pts extra.'],
      ['C', 1000, 1100, 'You paid 100 pts extra to get it done.'],
      ['D', 1000, 1250, 'Ouch. You overpaid by 250 pts.'],
      ['F', 1000, 2240, 'Yikes. You gave up 1,240 pts more than you got back.'],
    ];
    for (const [grade, receive, send, line] of cases) {
      expect(computeTradeGrade(receive, send)).toBe(grade);
      expect(tradeGradeLine(grade, receive, send)).toBe(line);
    }
  });
});

describe('an accepted user trade', () => {
  const league = base('trade-finder');
  const deal = acceptableDeal(league);
  const sides = sidesOf(league, deal);

  it('returns the reveal, graded on the league as it was before the trade', () => {
    const result = proposeTrade(league, sides);
    expect(result.accepted).toBe(true);
    expect(result.reveal).toEqual(buildTradeGradeReveal(league, sides));
    expect(result.reveal!.grade).toBe(gradeTradeForUser(league, deal).grade);
    expect(result.reveal!.partnerTeamId).toBe(deal.partnerTeamId);
  });

  it('queues the incoming players, and only players, for the arrival note', () => {
    const result = proposeTrade(league, sides);
    const expected: PendingArrival[] = deal.getIds.map(playerId => ({ playerId, fromTeamId: deal.partnerTeamId, day: league.currentTick }));
    expect(getPendingArrivals(result.league)).toEqual(expected);
    const views = describeArrivals(result.league);
    expect(views.map(v => v.playerId).sort()).toEqual([...deal.getIds].sort());
    for (const v of views) {
      const p = playersOf(result.league)[v.playerId];
      expect(v.overall).toBe(p.ratings.overall);
      expect(v.position).toBe(p.sportData.position);
      expect(v.fromTeamId).toBe(deal.partnerTeamId);
      expect(v.fromTeamName.length).toBeGreaterThan(0);
      expect(v.line).toBe(arrivalLine(v.rosterRank));
    }
  });

  it('does neither when the partner turns the deal down', () => {
    const worst = rosterByOvr(league, 0).at(-1)!;
    const best = rosterByOvr(league, 1)[0];
    const lopsided: TradeSideInput[] = [
      { teamId: league.teams[0].id, playerIds: [worst.id], pickIds: [] },
      { teamId: league.teams[1].id, playerIds: [best.id], pickIds: [] },
    ];
    const result = proposeTrade(league, lopsided);
    expect(result.accepted).toBe(false);
    expect(result.reveal).toBeUndefined();
    expect(getPendingArrivals(result.league)).toEqual([]);
    expect('pendingArrivals' in (result.league.sportData as object)).toBe(false);
  });

  it('does neither for a trade that is not the user team’s own', () => {
    const spectator = { ...league, userTeamId: null };
    const result = proposeTrade(spectator, sides);
    expect(result.reveal).toBeUndefined();
    expect(getPendingArrivals(result.league)).toEqual([]);
  });

  it('carries the reveal through an accepted incoming offer', () => {
    let l: League = base('proposals');
    let found: { league: League; id: string } | null = null;
    for (let i = 0; i < 60 && !found; i++) {
      const r = simNextDay(l);
      if (!r) break;
      l = r.league;
      const p = getPendingProposals(l)[0];
      if (p) found = { league: l, id: p.id };
    }
    expect(found).toBeTruthy();
    const before = found!.league;
    const prop = getPendingProposals(before).find(p => p.id === found!.id)!;
    const res = acceptTradeProposal(before, prop.id);
    expect(res.ok).toBe(true);
    expect(res.reveal).toEqual(buildTradeGradeReveal(before, sidesOf(before, proposalToDeal(prop))));
    expect(getPendingArrivals(res.league).map(a => a.playerId)).toEqual(prop.aiGives.playerIds);
  });
});

describe('the pending-arrivals queue', () => {
  const league = base();
  const a = (playerId: string, day = 3): PendingArrival => ({ playerId, fromTeamId: league.teams[1].id, day });

  it('is empty for a league saved before the field existed', () => {
    const old = JSON.parse(JSON.stringify(league)) as League;
    expect('pendingArrivals' in (old.sportData as object)).toBe(false);
    expect(getPendingArrivals(old)).toEqual([]);
    expect(describeArrivals(old)).toEqual([]);
    // Clearing nothing and adding nothing leave the save untouched.
    expect(clearPendingArrivals(old)).toBe(old);
    expect(addPendingArrivals(old, [])).toBe(old);
    expect(JSON.parse(JSON.stringify(old))).toEqual(JSON.parse(JSON.stringify(league)));
  });

  it('tolerates a league with no sportData at all, and junk in the field', () => {
    const bare = { ...league, sportData: undefined } as unknown as League;
    expect(getPendingArrivals(bare)).toEqual([]);
    expect(clearPendingArrivals(bare)).toBe(bare);
    expect(getPendingArrivals(addPendingArrivals(bare, [a('p1')]))).toEqual([a('p1')]);
    expect(getPendingArrivals(null)).toEqual([]);
    const junk = { ...league, sportData: { ...(league.sportData as object), pendingArrivals: 'nope' } } as unknown as League;
    expect(getPendingArrivals(junk)).toEqual([]);
    const mixed = { ...league, sportData: { ...(league.sportData as object), pendingArrivals: [null, { playerId: 7 }, a('ok')] } } as unknown as League;
    expect(getPendingArrivals(mixed)).toEqual([a('ok')]);
  });

  it('adds without touching the rest of the league', () => {
    const next = addPendingArrivals(league, [a('p1'), a('p2')]);
    expect(next).not.toBe(league);
    expect(getPendingArrivals(league)).toEqual([]);
    expect(getPendingArrivals(next)).toEqual([a('p1'), a('p2')]);
    const rest = { ...(next.sportData as Record<string, unknown>) };
    delete rest.pendingArrivals;
    expect(rest).toEqual(league.sportData);
    expect(next.players).toBe(league.players);
    expect(next.teams).toBe(league.teams);
  });

  it('keeps one entry per player, the latest', () => {
    const first = addPendingArrivals(league, [a('p1', 3), a('p2', 3)]);
    const again = addPendingArrivals(first, [{ playerId: 'p1', fromTeamId: league.teams[2].id, day: 9 }]);
    expect(getPendingArrivals(again)).toEqual([a('p2', 3), { playerId: 'p1', fromTeamId: league.teams[2].id, day: 9 }]);
  });

  it('caps the queue at the newest entries', () => {
    const many = Array.from({ length: MAX_PENDING_ARRIVALS + 4 }, (_, i) => a(`p${i}`));
    const queued = getPendingArrivals(addPendingArrivals(league, many));
    expect(queued).toHaveLength(MAX_PENDING_ARRIVALS);
    expect(queued.at(-1)).toEqual(a(`p${MAX_PENDING_ARRIVALS + 3}`));
  });

  it('clears back to a league without the field', () => {
    const queued = addPendingArrivals(league, [a('p1')]);
    const cleared = clearPendingArrivals(queued);
    expect(getPendingArrivals(cleared)).toEqual([]);
    expect('pendingArrivals' in (cleared.sportData as object)).toBe(false);
    expect(cleared.sportData).toEqual(league.sportData);
    // Nothing left to clear the second time.
    expect(clearPendingArrivals(cleared)).toBe(cleared);
  });
});

describe('describing arrivals', () => {
  const league = base();
  const mine = rosterByOvr(league, 0);
  const from = league.teams[1];
  const queue = (l: League, ids: string[]) => addPendingArrivals(l, ids.map(playerId => ({ playerId, fromTeamId: from.id, day: l.currentTick })));

  it('ranks each arrival on the user roster by rating, best first', () => {
    const views = describeArrivals(queue(league, [mine[7].id, mine[0].id]));
    expect(views.map(v => v.playerId)).toEqual([mine[0].id, mine[7].id]);
    expect(views[0].rosterRank).toBe(1);
    expect(views[0].line).toBe('Your new top-rated player.');
    expect(views[0].fromTeamName).toBe(`${from.city} ${from.name}`);
    expect(views[0].fromAbbreviation).toBe(from.abbreviation);
    const better = mine.filter(p => p.ratings.overall > mine[7].ratings.overall).length;
    expect(views[1].rosterRank).toBe(better + 1);
    expect(views[1].firstName).toBe(mine[7].firstName);
    expect(views[1].age).toBe(mine[7].age);
  });

  it('leaves out a player who is no longer on the user team', () => {
    const elsewhere = rosterByOvr(league, 3)[0];
    const views = describeArrivals(queue(league, [elsewhere.id, 'deleted-player', mine[2].id]));
    expect(views.map(v => v.playerId)).toEqual([mine[2].id]);
  });

  it('shows nothing to a spectator', () => {
    expect(describeArrivals({ ...queue(league, [mine[0].id]), userTeamId: null })).toEqual([]);
    expect(describeArrivals(null)).toEqual([]);
  });

  it('words the fit by roster rank', () => {
    expect(arrivalLine(1)).toBe('Your new top-rated player.');
    expect(arrivalLine(3)).toBe('No. 3 on your roster by rating. Starter material.');
    expect(arrivalLine(5)).toContain('Starter material.');
    expect(arrivalLine(6)).toBe('No. 6 on your roster by rating. A rotation piece.');
    expect(arrivalLine(9)).toContain('A rotation piece.');
    expect(arrivalLine(10)).toBe('No. 10 on your roster by rating. Depth for the bench.');
  });
});
