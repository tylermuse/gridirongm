/**
 * Star usage (packages/sport-basketball/src/sim/possession.ts).
 *
 * A lineup's shots are shared by each player's shot-creation weight, and that
 * weight leans on perimeter skills: three-point shooting and handles are 40% of
 * it. A perimeter star's weight sits at or above his overall. The best big men's
 * sat 4 to 8 points under theirs, so the engine gave them a second option's
 * shots. Measured on the real NBA roster over 36 leagues: the three best big men
 * (97, 95 and 93 overall) scored 22.3, 22.4 and 23.4 points a game, 18th to 23rd
 * in the league, on 14.5 to 17.0 shots per 36 minutes.
 *
 * The fix raises a star's weight to his overall + 2 when his skills alone put it
 * lower, fading in from 84 overall to full strength at 88 (same measurement:
 * 27.8, 27.8 and 27.3 points, 7th to 8th, on 18.6 to 20.1 shots per 36 minutes;
 * team scoring 121.1 a game before and 121.3 after).
 * These tests pin what makes it a floor for stars and nothing else:
 *   1. nobody at 84 overall or under is affected, whatever his skills;
 *   2. a star whose skills already carry his overall + 2 is not affected;
 *   3. a star under it is raised to it, part of the way from 85 to 87;
 *   4. the shots come from his teammates, and his own shooting stays as good as
 *      his ratings;
 *   5. the late-career ceiling still has the last word;
 *   6. a three the offense has to take is still handed out on shooting alone.
 *
 * Every run uses the same seed, so each comparison is deterministic: "identical"
 * means the two runs produced the same stat line for all ten players.
 */
import { describe, it, expect } from 'vitest';
import {
  createRng,
  simPossession,
  starUsageWeight,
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
const POSITIONS: readonly BasketballPosition[] = ['PG', 'SG', 'SF', 'PF', 'C'];

/** Ratings that are 72 everywhere, with the six skills the shot-selection weight
 *  reads set to `load` and the stored overall set to `overall`. Those six weights
 *  sum to 1, so the player's shot-creation weight is exactly `load`; nothing else
 *  in a possession reads the overall, so it only acts through star usage. */
function ratings(overall: number, load: number): BasketballRatings {
  return {
    overall,
    height: 78,
    wingspan: 82,
    speed: 72,
    strength: 72,
    vertical: 72,
    threePoint: load,
    midRange: load,
    finishing: load,
    freeThrow: 72,
    postScoring: load,
    handles: load,
    passing: 72,
    perimeterDefense: 72,
    interiorDefense: 72,
    rebounding: 72,
    steal: 72,
    block: 72,
    basketballIQ: load,
    intangibles: 72,
  };
}

function player(id: string, position: BasketballPosition, age: number, overall: number, load: number): BasketballPlayer {
  return {
    id: id as PlayerId,
    firstName: 'Player',
    lastName: id,
    birthDate: '2000-01-01',
    age,
    nationality: 'US',
    kind: 'standard',
    ratings: ratings(overall, load),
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

interface Subject {
  overall: number;
  load: number;
  position?: BasketballPosition;
  age?: number;
  /** Every possession is one where the offense has to take a three. */
  forceThree?: boolean;
}

type Line = Record<string, number>;

/** Play the same 20,000 possessions with one player ("star", a center unless
 *  told otherwise) of the given overall and shot-creation load next to four
 *  ordinary 72s, and return every player's totals. Only what `subject` says
 *  differs between runs. */
function play(subject: Subject): Record<string, Line> {
  const spot = subject.position ?? 'C';
  const five = (prefix: string, star: boolean) => POSITIONS.map(position =>
    star && position === spot
      ? player('star', position, subject.age ?? 27, subject.overall, subject.load)
      : player(`${prefix}-${position.toLowerCase()}`, position, 27, 72, 72),
  ) as unknown as SimLineup['players'];
  const offense: SimLineup = { players: five('mate', true), forceThree: subject.forceThree };
  const defense: SimLineup = { players: five('def', false) };
  const rng = createRng('star-usage');
  const totals: Record<string, Line> = {};
  for (let i = 0; i < POSSESSIONS; i++) {
    for (const e of simPossession(offense, defense, rng).events) {
      const line = (totals[e.playerId] ??= {});
      line[e.field] = (line[e.field] ?? 0) + (e.delta ?? 1);
    }
  }
  return totals;
}

const shots = (t: Record<string, Line>, id = 'star'): number => t[id]?.fieldGoalsAttempted ?? 0;
const threes = (t: Record<string, Line>, id = 'star'): number => t[id]?.threePointsAttempted ?? 0;
const mateShots = (t: Record<string, Line>): number =>
  Object.keys(t).filter(id => id.startsWith('mate-')).reduce((sum, id) => sum + shots(t, id), 0);
const fgPct = (t: Record<string, Line>): number => (t.star?.fieldGoalsMade ?? 0) / Math.max(1, shots(t));

describe('basketball sim: star usage', () => {
  it('leaves a weight alone at 84 overall and under, whatever the skills', () => {
    for (const overall of [40, 60, 72, 80, 84]) {
      for (const weight of [45, 62, 80, 95]) expect(starUsageWeight(weight, overall)).toBe(weight);
    }
  });

  it('raises a star to his overall + 2 from 88 up, and never past 100', () => {
    expect(starUsageWeight(78, 88)).toBe(90);
    expect(starUsageWeight(91, 97)).toBe(99);
    expect(starUsageWeight(88.65, 95)).toBe(97);
    // 99 + 2 would be off the 0-100 scale the weights are on.
    expect(starUsageWeight(60, 99)).toBe(100);
  });

  it('fades in from 85 to 87, with no jump at either end', () => {
    expect(starUsageWeight(76, 85)).toBeCloseTo(78.75, 10); // a quarter of the way to 87
    expect(starUsageWeight(76, 86)).toBeCloseTo(82, 10); // half of the way to 88
    expect(starUsageWeight(76, 87)).toBeCloseTo(85.75, 10); // three quarters of the way to 89
    // Overalls are whole numbers; these only show the two ends join up.
    expect(starUsageWeight(76, 84.01)).toBeCloseTo(76, 1);
    expect(starUsageWeight(76, 87.99)).toBeCloseTo(90, 1);
    // More overall never means a smaller share.
    for (const weight of [55, 70, 85, 95]) {
      for (let overall = 41; overall <= 99; overall++) {
        expect(starUsageWeight(weight, overall)).toBeGreaterThanOrEqual(starUsageWeight(weight, overall - 1));
      }
    }
  });

  it('is a floor, not a formula: it never lowers a weight', () => {
    for (let overall = 40; overall <= 99; overall++) {
      for (const weight of [50, 70, 90, 96.6, 99, 100]) {
        expect(starUsageWeight(weight, overall)).toBeGreaterThanOrEqual(weight);
      }
    }
    // A perimeter star already over his overall + 2 keeps exactly what he had.
    expect(starUsageWeight(96.6, 92)).toBe(96.6);
  });

  it('leaves the weight alone when the overall is missing or broken', () => {
    expect(starUsageWeight(70, undefined)).toBe(70);
    expect(starUsageWeight(70, Number.NaN)).toBe(70);
    // ...and a runaway one cannot push the weight off the scale.
    expect(starUsageWeight(70, Number.POSITIVE_INFINITY)).toBe(100);
  });

  it('changes nothing at 84 overall and under: the same possessions play out identically', () => {
    const plain = play({ overall: 72, load: 70 });
    expect(play({ overall: 80, load: 70 })).toEqual(plain);
    expect(play({ overall: 84, load: 70 })).toEqual(plain);
  });

  it('changes nothing for a star whose skills already carry his load', () => {
    // A perimeter star: a 96 load on a 92 overall is over the anchor (94).
    const guard = play({ position: 'SG', overall: 72, load: 96 });
    expect(shots(guard)).toBeGreaterThan(4000); // he really is the first option
    expect(play({ position: 'SG', overall: 92, load: 96 })).toEqual(guard);
  });

  it('gives a star big man the shots of a first option', () => {
    // The same skills (an 86 load) on an 84 overall and on a 95 overall.
    const before = play({ overall: 84, load: 86 });
    const after = play({ overall: 95, load: 86 });
    expect(shots(after)).toBeGreaterThan(shots(before) * 1.25);
    // He now takes what a 97 load earns (95 + 2), give or take the makes and
    // misses that differ between an 86 and a 97 shooter.
    const earned = play({ overall: 72, load: 97 });
    expect(Math.abs(shots(after) - shots(earned))).toBeLessThan(shots(earned) * 0.05);
  });

  it('fades in on the floor too: each point of overall from 84 to 88 adds shots', () => {
    const fga = new Map([84, 85, 86, 87, 88, 92].map(overall => [overall, shots(play({ overall, load: 76 }))] as const));
    for (const overall of [85, 86, 87, 88]) expect(fga.get(overall)!).toBeGreaterThan(fga.get(overall - 1)! * 1.05);
    // From 88 the anchor is overall + 2, so more overall still means more shots.
    expect(fga.get(92)!).toBeGreaterThan(fga.get(88)! * 1.05);
  });

  it('takes the shots from his teammates and leaves his shooting alone', () => {
    const before = play({ overall: 84, load: 86 });
    const after = play({ overall: 95, load: 86 });
    const gained = shots(after) - shots(before);
    const lost = mateShots(before) - mateShots(after);
    expect(gained).toBeGreaterThan(1000);
    // The team still takes its shots: what he picks up, the other four give up.
    expect(Math.abs(lost - gained)).toBeLessThan(gained * 0.2);
    // He makes them at the rate his ratings earn, with or without the extra shots.
    expect(Math.abs(fgPct(after) - fgPct(before))).toBeLessThan(0.02);
  });

  it('stays under the late-career ceiling', () => {
    // At 39 the ceiling is 82. A 95 overall's 97 comes down to it, exactly as
    // his 86 load alone does.
    expect(play({ age: 39, overall: 95, load: 86 })).toEqual(play({ age: 39, overall: 84, load: 86 }));
    // At 37 the ceiling is 90: he is raised above his 86, but only to 90, the
    // same as any overall that asks for more.
    const at37 = play({ age: 37, overall: 95, load: 86 });
    expect(at37).toEqual(play({ age: 37, overall: 99, load: 86 }));
    expect(shots(at37)).toBeGreaterThan(shots(play({ age: 37, overall: 84, load: 86 })) * 1.05);
    expect(shots(at37)).toBeLessThan(shots(play({ age: 30, overall: 95, load: 86 })) * 0.9);
  });

  it('hands out a three the offense has to take on shooting alone', () => {
    // A great big man who cannot shoot (a 60 load) should not be the one
    // launching the three his team needs.
    const before = play({ overall: 84, load: 60, forceThree: true });
    const after = play({ overall: 97, load: 60, forceThree: true });
    expect(threes(before)).toBeGreaterThan(500);
    expect(Math.abs(threes(after) - threes(before))).toBeLessThan(threes(before) * 0.15);
    // On ordinary possessions the same player does get the star's share.
    expect(shots(play({ overall: 97, load: 60 }))).toBeGreaterThan(shots(play({ overall: 84, load: 60 })) * 2);
  });
});
