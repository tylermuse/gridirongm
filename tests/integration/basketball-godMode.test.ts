/**
 * God Mode (parity 3.1): a save-level toggle that unlocks editing a player's
 * overall, age, and potential — and edits are no-ops while it's off.
 */

import { describe, it, expect } from 'vitest';
import { computeOverall } from '@bs/sport-basketball';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { isGodMode, setGodMode, editPlayer, editCoachRatings, setAwardOverride, awardOverridesFor } from '@/../apps/bs-basketball/src/lib/godMode/godMode';
import { getHeadCoach, getDevCoach, coachOverall } from '@/../apps/bs-basketball/src/lib/coaching/coaches';
import type { BasketballPlayer } from '@bs/sport-basketball';

function firstPlayer(league: ReturnType<typeof createNewBasketballLeague>) {
  const id = league.teams[0].playerIds[0];
  return { id, p: league.players[id] as BasketballPlayer };
}

describe('god mode', () => {
  it('edits are no-ops until God Mode is enabled', () => {
    const league = createNewBasketballLeague({ rngSeed: 'god-off' });
    const { id, p } = firstPlayer(league);
    expect(isGodMode(league)).toBe(false);
    const after = editPlayer(league, id, { setOverall: 99 });
    expect((after.players[id] as BasketballPlayer).ratings.overall).toBe(p.ratings.overall);
  });

  it('sets overall (attributes scale to match), age, and potential', () => {
    let league = createNewBasketballLeague({ rngSeed: 'god-on' });
    league = setGodMode(league, true);
    expect(isGodMode(league)).toBe(true);

    const { id } = firstPlayer(league);
    league = editPlayer(league, id, { setOverall: 95, age: 27, potential: 97 });
    const edited = league.players[id] as BasketballPlayer;

    // Overall lands at the target and stays consistent with attributes (so it
    // survives the aging recompute).
    expect(edited.ratings.overall).toBeGreaterThanOrEqual(93);
    expect(edited.ratings.overall).toBeLessThanOrEqual(97);
    expect(edited.ratings.overall).toBe(computeOverall(edited.ratings, edited.sportData.position));
    expect(edited.age).toBe(27);
    expect(edited.development.potential).toBe(97);
  });

  it('clamps potential to at least the overall', () => {
    let league = setGodMode(createNewBasketballLeague({ rngSeed: 'god-clamp' }), true);
    const { id } = firstPlayer(league);
    league = editPlayer(league, id, { setOverall: 80, potential: 50 });
    const edited = league.players[id] as BasketballPlayer;
    expect(edited.development.potential).toBeGreaterThanOrEqual(edited.ratings.overall);
  });
});

describe('god mode: head-coach ratings', () => {
  it('is a no-op while God Mode is off', () => {
    const league = createNewBasketballLeague({ rngSeed: 'god-coach-off' });
    const hc = getHeadCoach(league, league.teams[0].id)!;
    expect(editCoachRatings(league, hc.id, { offense: 99 })).toBe(league);
  });

  it('sets and clamps the four ratings, moving coach overall', () => {
    let league = setGodMode(createNewBasketballLeague({ rngSeed: 'god-coach-on' }), true);
    const teamId = league.teams[0].id;
    const before = getHeadCoach(league, teamId)!;
    league = editCoachRatings(league, before.id, { offense: 150, defense: -4, development: 80.4, morale: 60 });
    const after = getHeadCoach(league, teamId)!;
    expect(after.ratings).toMatchObject({ offense: 99, defense: 0, development: 80, morale: 60 });
    expect(coachOverall(after)).toBe(Math.round((99 + 0 + 80 + 60) / 4));
    // Everything else about the coach is untouched.
    expect({ ...after, ratings: before.ratings }).toEqual(before);
  });

  it('leaves unspecified ratings alone and ignores non-head coaches', () => {
    let league = setGodMode(createNewBasketballLeague({ rngSeed: 'god-coach-partial' }), true);
    const teamId = league.teams[0].id;
    const hc = getHeadCoach(league, teamId)!;
    league = editCoachRatings(league, hc.id, { morale: 12 });
    expect(getHeadCoach(league, teamId)!.ratings).toEqual({ ...hc.ratings, morale: 12 });
    const pdc = getDevCoach(league, teamId);
    if (pdc) expect(editCoachRatings(league, pdc.id, { offense: 1 })).toBe(league);
    expect(editCoachRatings(league, 'nope', { offense: 1 })).toBe(league);
  });
});

describe('god mode: award overrides', () => {
  it('is a no-op while God Mode is off or the player is unknown', () => {
    const league = createNewBasketballLeague({ rngSeed: 'god-award-off' });
    const { id } = firstPlayer(league);
    expect(setAwardOverride(league, 'mvp', id)).toBe(league);
    const on = setGodMode(league, true);
    expect(setAwardOverride(on, 'mvp', 'nobody')).toBe(on);
  });

  it('stores a pick per season and clears it', () => {
    let league = setGodMode(createNewBasketballLeague({ rngSeed: 'god-award-on' }), true);
    const { id } = firstPlayer(league);
    league = setAwardOverride(league, 'mvp', id);
    league = setAwardOverride(league, 'dpoy', id);
    expect(awardOverridesFor(league)).toEqual({ mvp: id, dpoy: id });
    // A pick belongs to its season only.
    expect(awardOverridesFor({ ...league, currentSeason: league.currentSeason + 1 })).toEqual({});
    // Picks outlive the toggle, like player edits.
    expect(awardOverridesFor(setGodMode(league, false))).toEqual({ mvp: id, dpoy: id });
    league = setAwardOverride(league, 'mvp', null);
    league = setAwardOverride(league, 'dpoy', null);
    expect(awardOverridesFor(league)).toEqual({});
    expect((league.sportData as { awardOverrides?: object }).awardOverrides).toEqual({});
  });
});
