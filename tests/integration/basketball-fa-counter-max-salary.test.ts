/**
 * A max-salary free agent's counter must never exceed his max salary.
 *
 * Reported by Tyler 2026-12-20 on an Ace Bailey negotiation: asking $50.5M/yr
 * (his max), offering exactly that drew a counter at $51.6M/yr, and meeting the
 * counter was rejected as "above the max salary … the most he can start at is
 * $50.5M/yr" — an unsignable player.
 *
 * Root cause: `acceptanceThreshold` applies a star / weak-team premium (up to
 * 1.2x) to a market ask that is already clamped to the max, so the bar and the
 * counter built from it landed above what the max-salary rule allows.
 */

import { describe, it, expect } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import {
  freeAgentInfo,
  negotiateOffer,
  acceptanceThreshold,
  acceptanceProbability,
} from '@/../apps/bs-basketball/src/lib/freeAgency';
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';
import type { PlayerId } from '@bs/core/adapter';

function leagueWithMaxStarAsFa(seed: string) {
  const base = createNewBasketballLeague({ rngSeed: seed });
  const team = base.teams[0] as BasketballTeam;
  const sorted = [...team.playerIds].sort(
    (a, b) => (base.players[b] as BasketballPlayer).ratings.overall - (base.players[a] as BasketballPlayer).ratings.overall,
  );
  const pid = sorted[0];
  const players = { ...base.players } as Record<string, BasketballPlayer>;
  const star = players[pid];
  players[pid] = {
    ...star,
    age: 24,
    ratings: { ...star.ratings, overall: 95, potential: 95 },
    rosterSlot: null,
    contract: null,
    sportData: { ...star.sportData, yearsInLeague: 5 }, // his max is 25% of the cap
  };
  // A cellar team: the worst appeal, so the premium is at its largest.
  const teams = base.teams.map(t =>
    t.id !== team.id
      ? t
      : {
          ...t,
          record: { ...t.record, wins: 0, losses: 60 },
          playerIds: t.playerIds.filter(id => id !== pid),
          rosterBuckets: {
            ...t.rosterBuckets,
            active: (t.rosterBuckets.active ?? []).filter(id => id !== pid),
          },
        },
  );
  // Day 0 of the market, when asks are at full price (a new league opens in season, where they are half).
  const sportData = { ...(base.sportData as object), faDay: 0 };
  const league = { ...base, sportData, players, teams, freeAgentIds: [...base.freeAgentIds, pid], userTeamId: team.id };
  return { league, pid: pid as PlayerId };
}

describe('max-salary free agent: the counter never exceeds the max', () => {
  it('caps the acceptance bar and the counter at the max salary', () => {
    const { league, pid } = leagueWithMaxStarAsFa('fa-counter-max');
    const info = freeAgentInfo(league, pid)!;
    const max = info.maxSalary!;
    expect(info.marketSalary).toBe(max); // precondition: he asks for the max

    expect(acceptanceThreshold(info, 0, 0)).toBeLessThanOrEqual(max * info.desiredYears);

    const low = { years: info.desiredYears, salaryPerYear: Math.round(max * 0.8 / 100_000) * 100_000 };
    const first = negotiateOffer(league, pid, low);
    expect(first.kind).toBe('counter');
    if (first.kind !== 'counter') return;
    expect(first.counter.salaryPerYear).toBeLessThanOrEqual(max);

    // Meeting the counter is never bounced as "above the max salary" or re-countered.
    const second = negotiateOffer(league, pid, {
      years: first.counter.years,
      salaryPerYear: first.counter.salaryPerYear,
    });
    expect(second.kind).toBe('resolved');
    if (second.kind === 'resolved') expect(second.result.message).not.toMatch(/max salary/);
  });

  it('a max offer typed on the $100K grid reads 100% and is not re-countered', () => {
    const { league, pid } = leagueWithMaxStarAsFa('fa-counter-max');
    const info = freeAgentInfo(league, pid)!;
    const typed = { years: info.desiredYears, salaryPerYear: Math.floor(info.maxSalary! / 100_000) * 100_000 };
    expect(acceptanceProbability(info, typed, 0, 0)).toBe(1);
    expect(negotiateOffer(league, pid, typed).kind).toBe('resolved');
  });
});
