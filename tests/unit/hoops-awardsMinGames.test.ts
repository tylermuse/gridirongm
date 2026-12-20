/**
 * Hoops: award eligibility scales with the games that have box scores.
 *
 * A full fictional season asks for 50 of 82 games (20 for All-Rookie). A
 * real-season league imports the results so far as scores only, so player
 * games only count from the first simmed game: its bar keeps the same share of
 * the games a player can actually log this season.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { emptyBasketballStats, type BasketballPlayer, type BasketballStats } from '@bs/sport-basketball';
import type { PlayerId } from '@bs/core/adapter';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { applySeasonInProgress } from '../../apps/bs-basketball/src/lib/league/importSeason';
import type { ImportedSeasonInProgress } from '../../apps/bs-basketball/src/lib/data/leagueImport';
import {
  awardMinGames, scaledMinGames, seasonStatGames,
} from '../../apps/bs-basketball/src/lib/awards/minGames';
import { computeSeasonAwards } from '../../apps/bs-basketball/src/lib/awards/computeAwards';
import { computeHonors } from '../../apps/bs-basketball/src/lib/awards/honors';

type League = ReturnType<typeof createNewBasketballLeague>;

const dayOf = (g: League['games'][number]) => (g.sportData as { dayOfSeason: number }).dayOfSeason;

/** Feed a fresh league's schedule through the real import path, with every
 *  game up to `throughDay` as a score-only real result. */
function importScoresThrough(fresh: League, throughDay: number): League {
  const sip: ImportedSeasonInProgress = {
    games: fresh.games.map((g, i) => ({
      day: dayOf(g),
      date: g.date ?? null,
      homeTeamId: g.homeTeamId,
      awayTeamId: g.awayTeamId,
      finalScore: dayOf(g) <= throughDay ? { home: 100 + (i % 7), away: 98 } : null,
    })),
  };
  return applySeasonInProgress(fresh, sip);
}

/** A monster single-game line. */
function bigLine(): BasketballStats {
  return {
    ...emptyBasketballStats(),
    gamesPlayed: 1, gamesStarted: 1, minutes: 38,
    points: 34, fieldGoalsMade: 12, fieldGoalsAttempted: 22, threePointsMade: 3, threePointsAttempted: 7,
    freeThrowsMade: 7, freeThrowsAttempted: 8, assists: 9, offensiveRebounds: 2, defensiveRebounds: 9,
    totalRebounds: 11, steals: 2, blocks: 1, turnovers: 3, plusMinus: 9,
  };
}

/** Play `n` of `player`'s team's unplayed regular-season games, with box
 *  scores in which only `player` logs a line. */
function playWithStar(league: League, player: BasketballPlayer, n: number): League {
  const teamId = player.rosterSlot!.teamId;
  let left = n;
  const games = league.games.map(g => {
    if (left <= 0 || g.status === 'played' || (g.homeTeamId !== teamId && g.awayTeamId !== teamId)) return g;
    left--;
    return {
      ...g,
      status: 'played' as const,
      finalScore: { home: 110, away: 100 },
      boxScores: { [player.id]: bigLine() } as Record<PlayerId, BasketballStats>,
    };
  });
  expect(left).toBe(0);
  return { ...league, games };
}

/** Median of the per-team counts of played score-only games. */
function medianScoreOnly(league: League): number {
  const c = new Map<string, number>(league.teams.map(t => [t.id, 0]));
  for (const g of league.games) {
    if (g.status !== 'played' || Object.keys(g.boxScores ?? {}).length > 0) continue;
    c.set(g.homeTeamId, c.get(g.homeTeamId)! + 1);
    c.set(g.awayTeamId, c.get(g.awayTeamId)! + 1);
  }
  const s = [...c.values()].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

let fresh: League;
/** A real-season league opened mid-year: ~24 score-only games a team. */
let realSeason: League;
let star: BasketballPlayer;

beforeAll(() => {
  fresh = createNewBasketballLeague({ rngSeed: 'awards-min-games' });
  // The first day by which the median team has 24 real (score-only) games.
  const lastDay = Math.max(...fresh.games.map(dayOf));
  let through = 1;
  for (; through <= lastDay; through++) {
    if (medianScoreOnly(importScoresThrough(fresh, through)) >= 24) break;
  }
  realSeason = importScoresThrough(fresh, through);
  star = (Object.values(fresh.players) as BasketballPlayer[])
    .filter(p => p.rosterSlot?.teamId)
    .sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
}, 60_000);

describe('scaledMinGames', () => {
  it('a full 82-game season keeps exactly 50 and 20', () => {
    expect(scaledMinGames(82)).toEqual({ minGames: 50, minRookieGames: 20 });
  });

  it('58 box-score games ask for 35 and 14', () => {
    expect(scaledMinGames(58)).toEqual({ minGames: 35, minRookieGames: 14 });
  });

  it('never drops below 1, so zero box-score games qualifies nobody', () => {
    expect(scaledMinGames(0)).toEqual({ minGames: 1, minRookieGames: 1 });
    expect(scaledMinGames(1)).toEqual({ minGames: 1, minRookieGames: 1 });
  });
});

describe('awardMinGames on a league', () => {
  it('a fictional league with the full schedule asks for 50 and 20 all season', () => {
    expect(awardMinGames(fresh)).toEqual({ seasonStatGames: 82, minGames: 50, minRookieGames: 20 });
    // Playing games (with box scores) does not move the bar.
    const midSeason = playWithStar(fresh, star, 40);
    expect(awardMinGames(midSeason)).toEqual({ seasonStatGames: 82, minGames: 50, minRookieGames: 20 });
  });

  it('an imported real season counts only the games that can have box scores', () => {
    const scoreOnly = medianScoreOnly(realSeason);
    expect(scoreOnly).toBeGreaterThanOrEqual(24);
    expect(scoreOnly).toBeLessThan(27);
    const sg = seasonStatGames(realSeason);
    expect(sg).toBe(82 - scoreOnly);
    const bar = awardMinGames(realSeason);
    expect(bar).toEqual({ seasonStatGames: sg, ...scaledMinGames(sg) });
    expect(bar.minGames).toBeGreaterThanOrEqual(33);
    expect(bar.minGames).toBeLessThanOrEqual(36);
    expect(bar.minRookieGames).toBeGreaterThanOrEqual(13);
    expect(bar.minRookieGames).toBeLessThanOrEqual(14);
  });

  it('uses the median team, so one odd team does not move the bar', () => {
    // Give the team with the shortest real schedule (already above the median
    // in box-score games) 30 extra games against a team outside the league, so
    // no other club's count changes. An average would move; the median does not.
    const scoreOnlyOf = (id: string) => realSeason.games.filter(g => g.status === 'played' && (g.homeTeamId === id || g.awayTeamId === id)).length;
    const odd = [...realSeason.teams].sort((a, b) => scoreOnlyOf(a.id) - scoreOnlyOf(b.id))[0].id;
    const template = realSeason.games.find(g => g.status !== 'played')!;
    const extra = Array.from({ length: 30 }, (_, i) => ({
      ...template, id: `extra-${i}` as typeof template.id, homeTeamId: odd, awayTeamId: 'ghost' as typeof template.awayTeamId,
    }));
    const games = [...realSeason.games, ...extra];
    expect(seasonStatGames({ ...realSeason, games })).toBe(seasonStatGames(realSeason));
  });
});

describe('the awards use the scaled bar', () => {
  it('a 40-game star qualifies in the real-season league, not in a full season', () => {
    const full = playWithStar(fresh, star, 40);
    const real = playWithStar(realSeason, star, 40);

    const fullAwards = computeSeasonAwards(full)!;
    expect(fullAwards.eligibility.minGames).toBe(50);
    expect(fullAwards.seasonStats.get(star.id)?.gamesPlayed).toBe(40);
    expect(fullAwards.winners.mvp?.winnerId).not.toBe(star.id);
    const fullHonors = computeHonors(full)!;
    expect(fullHonors.allNBA.flatMap(t => t.players).map(p => p.playerId)).not.toContain(star.id);

    const realAwards = computeSeasonAwards(real)!;
    expect(realAwards.eligibility.minGames).toBeLessThanOrEqual(40);
    expect(realAwards.winners.mvp?.winnerId).toBe(star.id);
    const realHonors = computeHonors(real)!;
    expect(realHonors.allNBA[0].players.map(p => p.playerId)).toContain(star.id);
  });

  it('just under the scaled bar still misses', () => {
    const bar = awardMinGames(realSeason).minGames;
    const short = playWithStar(realSeason, star, bar - 1);
    expect(computeSeasonAwards(short)!.winners.mvp?.winnerId).not.toBe(star.id);
    const atBar = playWithStar(realSeason, star, bar);
    expect(computeSeasonAwards(atBar)!.winners.mvp?.winnerId).toBe(star.id);
  });
});

describe('a season with no box scores', () => {
  it('day one of a real season: no player awards, no honors, no crash', () => {
    const awards = computeSeasonAwards(realSeason);
    expect(awards).not.toBeNull();
    for (const k of ['mvp', 'dpoy', 'roy', 'sixthMan', 'mip'] as const) expect(awards!.winners[k]).toBeNull();
    expect(computeHonors(realSeason)).toBeNull();
  });

  it('every game score-only (zero box-score games all season): bar of 1, empty slate', () => {
    const allScores = importScoresThrough(fresh, Number.MAX_SAFE_INTEGER);
    expect(seasonStatGames(allScores)).toBe(0);
    expect(awardMinGames(allScores)).toEqual({ seasonStatGames: 0, minGames: 1, minRookieGames: 1 });
    const awards = computeSeasonAwards(allScores);
    expect(awards).not.toBeNull();
    for (const k of ['mvp', 'dpoy', 'roy', 'sixthMan', 'mip'] as const) expect(awards!.winners[k]).toBeNull();
    expect(computeHonors(allScores)).toBeNull();
  });

  it('an empty league does not crash', () => {
    expect(awardMinGames({ ...fresh, teams: [], games: [] })).toEqual({ seasonStatGames: 0, minGames: 1, minRookieGames: 1 });
  });
});
