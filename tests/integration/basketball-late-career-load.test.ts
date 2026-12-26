/**
 * Late-career load ceiling (packages/sport-basketball/src/sim/possession.ts).
 *
 * Who shoots is decided from six skill ratings, and those are the ratings that
 * age slowest. A real roster file can also hand a 38-year-old the scoring skills
 * of a player in his prime. So the engine had old stars carrying a first option's
 * load. Measured on the real NBA roster over 10 leagues x 4 seasons: players aged
 * 37 or older took 19 of the 400 top-ten scoring places and made All-League First
 * Team in 7 of the 40 seasons.
 *
 * The fix is a ceiling on the load, by age: none through 36, then 90, 86, 82 and
 * 78 (same measurement: 1 of 400 and 2 of 40). Players who grow old inside the
 * game are rarely over it (11 of 131 player-seasons at 37 or older, in seasons
 * 7 to 15 of 4 leagues, most by a point or two), so the game's own aging is left
 * almost as it was.
 * These tests pin what makes it a ceiling and not a nerf:
 *   1. nobody 36 or younger is affected, whatever his ratings;
 *   2. an older player whose load is already under the ceiling is not affected;
 *   3. a load above the ceiling is trimmed, more each year, and the shots go to
 *      his teammates while his own shooting stays as good as his ratings.
 *
 * Every run uses the same seed, so each comparison is deterministic: "identical"
 * means the two runs produced the same stat line for all ten players.
 */
import { describe, it, expect } from 'vitest';
import {
  createRng,
  simPossession,
  lateCareerLoadCeiling,
  type SimLineup,
} from '@bs/sport-basketball/sim';
import {
  emptyBasketballStats,
  type BasketballPlayer,
  type BasketballRatings,
  type BasketballPosition,
} from '@bs/sport-basketball/types';
import type { PlayerId } from '@bs/core/adapter';

const POSSESSIONS = 20_000;

/** Ratings that are `base` everywhere, with the six skills the shot-selection
 *  weight reads set to `load`. Those six weights sum to 1, so the player's
 *  shot-creation weight is exactly `load`. */
function ratings(base: number, load: number): BasketballRatings {
  return {
    overall: base,
    height: 78,
    wingspan: 82,
    speed: base,
    strength: base,
    vertical: base,
    threePoint: load,
    midRange: load,
    finishing: load,
    freeThrow: base,
    postScoring: load,
    handles: load,
    passing: base,
    perimeterDefense: base,
    interiorDefense: base,
    rebounding: base,
    steal: base,
    block: base,
    basketballIQ: load,
    intangibles: base,
  };
}

function player(id: string, position: BasketballPosition, age: number, load: number): BasketballPlayer {
  return {
    id: id as PlayerId,
    firstName: 'Player',
    lastName: id,
    birthDate: '2000-01-01',
    age,
    nationality: 'US',
    kind: 'standard',
    ratings: ratings(72, load),
    seasonStats: emptyBasketballStats(),
    careerStats: emptyBasketballStats(),
    contract: null,
    rosterSlot: null,
    injury: null,
    development: { potential: 75, currentTrajectory: 'plateau', seasonsAtCurrentTrajectory: 1 },
    sportData: {
      position,
      starTier: 'starter',
      yearsInLeague: 4,
      birdRights: 'none',
      isTwoWay: false,
      shootingHand: 'right',
    },
  };
}

type Line = Record<string, number>;

/** Play the same 20,000 possessions with one veteran ("vet") of the given age
 *  and shot-creation load next to four ordinary 27-year-olds, and return every
 *  player's totals. Only the veteran's age and load differ between runs. */
function play(age: number, load: number): Record<string, Line> {
  const offense: SimLineup = {
    players: [
      player('vet', 'PG', age, load),
      player('mate-sg', 'SG', 27, 72),
      player('mate-sf', 'SF', 27, 72),
      player('mate-pf', 'PF', 27, 72),
      player('mate-c', 'C', 27, 72),
    ],
  };
  const defense: SimLineup = {
    players: [
      player('def-pg', 'PG', 27, 72),
      player('def-sg', 'SG', 27, 72),
      player('def-sf', 'SF', 27, 72),
      player('def-pf', 'PF', 27, 72),
      player('def-c', 'C', 27, 72),
    ],
  };
  const rng = createRng('late-career-load');
  const totals: Record<string, Line> = {};
  for (let i = 0; i < POSSESSIONS; i++) {
    for (const e of simPossession(offense, defense, rng).events) {
      const line = (totals[e.playerId] ??= {});
      line[e.field] = (line[e.field] ?? 0) + (e.delta ?? 1);
    }
  }
  return totals;
}

const shots = (t: Record<string, Line>, id = 'vet'): number => t[id]?.fieldGoalsAttempted ?? 0;
const mateShots = (t: Record<string, Line>): number =>
  ['mate-sg', 'mate-sf', 'mate-pf', 'mate-c'].reduce((sum, id) => sum + shots(t, id), 0);
const fgPct = (t: Record<string, Line>): number => (t.vet?.fieldGoalsMade ?? 0) / Math.max(1, shots(t));

describe('basketball sim: late-career load ceiling', () => {
  it('has no ceiling through 36, then 90, 86, 82 and 78 from 40 on', () => {
    for (const age of [18, 26, 30, 35, 36]) expect(lateCareerLoadCeiling(age)).toBe(Infinity);
    expect(lateCareerLoadCeiling(37)).toBe(90);
    expect(lateCareerLoadCeiling(38)).toBe(86);
    expect(lateCareerLoadCeiling(39)).toBe(82);
    expect(lateCareerLoadCeiling(40)).toBe(78);
    expect(lateCareerLoadCeiling(41)).toBe(78);
    expect(lateCareerLoadCeiling(45)).toBe(78);
    // A save with a missing or broken age must not lose the player his shots.
    expect(lateCareerLoadCeiling(undefined)).toBe(Infinity);
    expect(lateCareerLoadCeiling(Number.NaN)).toBe(Infinity);
  });

  it('leaves a star alone through 36: the same possessions play out identically', () => {
    const prime = play(26, 96);
    expect(shots(prime)).toBeGreaterThan(4000); // he really is the first option
    expect(play(33, 96)).toEqual(prime);
    expect(play(36, 96)).toEqual(prime);
  });

  it('trims a star-sized load from 37, more each year, down to the floor at 40', () => {
    const byAge = new Map([36, 37, 38, 39, 40, 41].map(age => [age, play(age, 96)] as const));
    const fga = (age: number): number => shots(byAge.get(age)!);
    // Each year past 36 costs him a clear share of his shots (about a tenth).
    for (const age of [37, 38, 39, 40]) expect(fga(age)).toBeLessThan(fga(age - 1) * 0.97);
    // ...but he is still a real part of the offense at 40, not a spectator.
    expect(fga(40)).toBeGreaterThan(fga(36) * 0.45);
    // The ceiling stops falling at 40, so 41 is the same season as 40.
    expect(byAge.get(41)).toEqual(byAge.get(40));
  });

  it('is a ceiling, not a cut: an older player under it keeps his whole load', () => {
    // An ordinary 72 load is under every ceiling, even at 41.
    expect(play(41, 72)).toEqual(play(30, 72));
    // A second option's 84 load is under the ceiling at 37 (90) and 38 (86)...
    const second = play(30, 84);
    expect(play(37, 84)).toEqual(second);
    expect(play(38, 84)).toEqual(second);
    // ...and over it by 40 (78), where he has given up about a sixth of his shots.
    expect(shots(play(40, 84))).toBeLessThan(shots(second) * 0.92);
  });

  it('gives the shots to his teammates and leaves his shooting alone', () => {
    const at36 = play(36, 96);
    const at40 = play(40, 96);
    const lost = shots(at36) - shots(at40);
    const gained = mateShots(at40) - mateShots(at36);
    expect(lost).toBeGreaterThan(1000);
    // The team still takes its shots: what he gives up, the other four pick up.
    expect(Math.abs(gained - lost)).toBeLessThan(lost * 0.2);
    // He makes them at the rate his ratings earn, with or without the ceiling
    // (51.5% and 50.6% here; a player whose ratings really were 78 shoots 44.1%).
    expect(Math.abs(fgPct(at40) - fgPct(at36))).toBeLessThan(0.04);
  });
});
