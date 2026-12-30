import { afterEach, describe, expect, it } from 'vitest';
import {
  estimateSalary, marketRating, maxReasonableAAV, ratingsAtReferenceRanks, setLeagueCap, setMarketScale,
  MARKET_REFERENCE_RANKS, type MarketScale,
} from '@/lib/engine/salary';
import { nextMarketScale } from '@/lib/engine/store';
import type { Player, Position, Team } from '@/types';

/**
 * Pay by rank: ratings climb over a league's life (stronger draft classes, young-player growth), and salaries
 * priced on the raw rating climbed with them until 30 of 32 teams sat over the cap. A player is now priced at
 * the rating his rank had when the league started.
 */

afterEach(() => {
  setMarketScale(null);
  setLeagueCap(null);
});

/** A league of `teams` teams whose receivers run from `top` down by `step` a man. */
function league(top: number, step: number, teams = 32, perTeam = 6) {
  const players: Player[] = [];
  const rosters: string[][] = Array.from({ length: teams }, () => []);
  for (let i = 0; i < teams * perTeam; i++) {
    const id = `wr-${i}`;
    players.push({ id, position: 'WR' as Position, retired: false, ratings: { overall: Math.round(top - i * step) } } as Player);
    rosters[i % teams].push(id);
  }
  const teamList = rosters.map((roster, i) => ({ id: `t${i}`, roster, salaryCap: 300 }) as unknown as Team);
  return { players, teams: teamList };
}

const scale = (base: number[], now: number[], season = 2030): MarketScale => ({
  season, teamCount: 32, base: { WR: base }, now: { WR: now },
});

describe('ratingsAtReferenceRanks', () => {
  it('reads the rating at each rank, best first', () => {
    const { players } = league(90, 0.25);
    const wr = ratingsAtReferenceRanks(players, 32).WR!;
    expect(wr).toHaveLength(MARKET_REFERENCE_RANKS.WR!.length);
    expect(wr[0]).toBe(89); // 5th best: 90 - 4 * 0.25
    expect(wr[2]).toBe(Math.round(90 - 31 * 0.25)); // 32nd best
    for (let i = 1; i < wr.length; i++) expect(wr[i]).toBeLessThanOrEqual(wr[i - 1]);
  });

  it('scales the ranks to the size of the league', () => {
    const { players } = league(90, 0.5, 16);
    // 16 teams: the "32nd best" rank is the 16th best.
    expect(ratingsAtReferenceRanks(players, 16).WR![2]).toBe(Math.round(90 - 15 * 0.5));
  });

  it('leaves out a position too thin to measure', () => {
    expect(ratingsAtReferenceRanks([], 32)).toEqual({});
  });
});

describe('marketRating', () => {
  it('is the rating itself with no scale, and when nothing has drifted', () => {
    expect(marketRating(72, 'WR')).toBe(72);
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [81, 70, 61, 55, 50, 46]));
    for (const ovr of [95, 81, 75, 61, 52, 40]) expect(marketRating(ovr, 'WR')).toBeCloseTo(ovr, 5);
  });

  it('prices a rank at the rating that rank started with', () => {
    // Six seasons of drift on the real roster: the 32nd-best receiver went from a 61 to a 75.
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    expect(marketRating(86, 'WR')).toBe(81);
    expect(marketRating(75, 'WR')).toBe(61);
    expect(marketRating(62, 'WR')).toBe(46);
    expect(marketRating(77.5, 'WR')).toBeCloseTo(65.5, 5); // halfway between two ranks
    expect(marketRating(92, 'WR')).toBe(87); // above the best rank: moved as far as the best rank moved
    expect(marketRating(50, 'WR')).toBe(34); // below the last
  });

  it('never ranks a better player below a worse one', () => {
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    let last = -Infinity;
    for (let ovr = 40; ovr <= 99; ovr++) {
      const rated = marketRating(ovr, 'WR');
      expect(rated).toBeGreaterThanOrEqual(last);
      last = rated;
    }
  });

  it('leaves positions without a scale alone', () => {
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    expect(marketRating(70, 'K')).toBe(70);
    expect(marketRating(70, 'QB')).toBe(70);
  });
});

describe('salaries after ratings drift', () => {
  it('the 32nd-best receiver asks the same whatever his rating has become', () => {
    const start = estimateSalary(61, 'WR', 27, 61, 1);
    const unscaled = estimateSalary(75, 'WR', 27, 75, 1);
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    expect(estimateSalary(75, 'WR', 27, 75, 1)).toBeCloseTo(start, 1);
    // Priced on the rating alone, that 75 asked for more than double.
    expect(unscaled).toBeGreaterThan(start * 2);
  });

  it('upside is still paid for: the gap to potential moves with the player', () => {
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    expect(estimateSalary(75, 'WR', 23, 85, 1)).toBeGreaterThan(estimateSalary(75, 'WR', 23, 75, 1));
  });

  it('the ceiling on an ask follows the same scale', () => {
    const start = maxReasonableAAV(61, 'WR', 1);
    setMarketScale(scale([81, 70, 61, 55, 50, 46], [86, 80, 75, 70, 66, 62]));
    expect(maxReasonableAAV(75, 'WR', 1)).toBeCloseTo(start, 5);
  });
});

describe('the league cap is the default cap', () => {
  it('an estimate given no cap uses the league in play', () => {
    const base = estimateSalary(80, 'WR', 27, 80);
    setLeagueCap(450);
    expect(estimateSalary(80, 'WR', 27, 80)).toBeCloseTo(base * 1.5, 0);
    // A caller that passes a cap is not overridden.
    expect(estimateSalary(80, 'WR', 27, 80, 1)).toBeCloseTo(base, 1);
  });
});

describe('nextMarketScale', () => {
  it('a league with no scale is anchored where it stands', () => {
    const l = league(90, 0.25);
    const s = nextMarketScale({ ...l, marketScale: null, season: 2026, phase: 'regular' })!;
    expect(s.season).toBe(2026);
    expect(s.base).toEqual(s.now);
    expect(s.base.WR![2]).toBe(Math.round(90 - 31 * 0.25));
  });

  it('is left alone for the rest of the season', () => {
    const l = league(90, 0.25);
    const s = nextMarketScale({ ...l, marketScale: null, season: 2026, phase: 'regular' })!;
    const better = league(95, 0.25);
    expect(nextMarketScale({ ...better, marketScale: s, season: 2026, phase: 'regular' })).toBe(s);
    expect(nextMarketScale({ ...better, marketScale: s, season: 2026, phase: 'freeAgency' })).toBe(s);
  });

  it('a new season re-measures the present and keeps the start', () => {
    const s = nextMarketScale({ ...league(90, 0.25), marketScale: null, season: 2026, phase: 'regular' })!;
    const next = nextMarketScale({ ...league(95, 0.25), marketScale: s, season: 2027, phase: 'preseason' })!;
    expect(next.season).toBe(2027);
    expect(next.base).toEqual(s.base);
    expect(next.now.WR![0]).toBe(s.base.WR![0] + 5);
  });

  it('is not measured in the offseason, when rosters are part empty', () => {
    const l = league(90, 0.25);
    expect(nextMarketScale({ ...l, marketScale: null, season: 2026, phase: 'freeAgency' })).toBeNull();
    const s = nextMarketScale({ ...l, marketScale: null, season: 2026, phase: 'regular' })!;
    // The new season's number arrives only once it is back in preseason.
    expect(nextMarketScale({ ...league(95, 0.25), marketScale: s, season: 2027, phase: 'draft' })).toBe(s);
  });

  it("drops another league's scale", () => {
    const s = nextMarketScale({ ...league(90, 0.25), marketScale: null, season: 2026, phase: 'regular' })!;
    const other = nextMarketScale({ ...league(70, 0.25), marketScale: s, season: 2040, phase: 'regular' })!;
    expect(other.base).toEqual(other.now);
    expect(other.base.WR![0]).toBe(69);
  });
});
