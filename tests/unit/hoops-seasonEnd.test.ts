/**
 * Where the Hoops shell lands when a playoff sim finishes.
 *
 * Football opens its awards view the moment the title game is simmed. The
 * Hoops shell's playoff sims (header row, "Sim ▾" menu, phone thumb bar) use
 * afterPlayoffSim() to do the same; these tests pin the contract it relies
 * on: a playoff sim reports a champion exactly once, on the sim that decides
 * the title, and never again.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '@/../apps/bs-basketball/src/lib/sim/runSimDay';
import {
  initializePlayoffs,
  simPlayoffDay,
  simPlayoffRound,
  simAllPlayoffs,
  getBracket,
  isRegularSeasonComplete,
} from '@/../apps/bs-basketball/src/lib/playoffs';
import { afterPlayoffSim, SEASON_AWARDS_PATH } from '@/../apps/bs-basketball/src/lib/ui/seasonEnd';

type League = ReturnType<typeof createNewBasketballLeague>;

describe('afterPlayoffSim', () => {
  it('opens the awards page when the sim crowned a champion', () => {
    expect(SEASON_AWARDS_PATH).toBe('/awards');
    expect(afterPlayoffSim({ champion: 'team-1' }, '/roster')).toBe('/awards');
    expect(afterPlayoffSim({ champion: 'team-1' }, '/playoffs')).toBe('/awards');
    expect(afterPlayoffSim({ champion: 'team-1' }, '/')).toBe('/awards');
  });

  it('stays put when the sim did not decide the title', () => {
    expect(afterPlayoffSim({ champion: null }, '/roster')).toBeNull();
    expect(afterPlayoffSim(null, '/roster')).toBeNull();
    expect(afterPlayoffSim(undefined, '/roster')).toBeNull();
  });

  it('does not navigate when already on the awards page', () => {
    expect(afterPlayoffSim({ champion: 'team-1' }, '/awards')).toBeNull();
  });
});

describe('a real postseason', () => {
  let seeded: League;

  /** A fresh copy of the league at the start of the playoffs, so each test
   *  sims its own bracket. */
  const atTipOff = (): League => structuredClone(seeded);

  beforeAll(() => {
    let league = createNewBasketballLeague({ rngSeed: 'season-end' });
    for (let guard = 0; guard < 400 && !isRegularSeasonComplete(league); guard++) {
      const r = simNextDay(league);
      if (!r) break;
      league = r.league;
    }
    expect(isRegularSeasonComplete(league)).toBe(true);
    seeded = initializePlayoffs(league);
    expect(getBracket(seeded)?.complete).toBe(false);
  }, 120_000);

  it('round by round: only the title-clinching sim opens the awards page', () => {
    let l = atTipOff();
    const stops: (string | null)[] = [];
    for (let guard = 0; guard < 12; guard++) {
      const r = simPlayoffRound(l);
      stops.push(afterPlayoffSim(r, '/roster'));
      if (!r) break;
      l = r.league;
      if (getBracket(l)!.complete) break;
    }
    expect(getBracket(l)!.complete).toBe(true);
    expect(stops.length).toBeGreaterThan(1); // the play-in and four rounds
    expect(stops.at(-1)).toBe('/awards');
    expect(stops.slice(0, -1).every(s => s === null)).toBe(true);

    // The season is over: another tap finds nothing to sim and goes nowhere.
    expect(afterPlayoffSim(simPlayoffRound(l), '/roster')).toBeNull();
    expect(afterPlayoffSim(simPlayoffDay(l), '/roster')).toBeNull();
    expect(afterPlayoffSim(simAllPlayoffs(l), '/roster')).toBeNull();
  });

  it('day by day: exactly one day reports the champion, and it is the last', () => {
    let l = atTipOff();
    const champions: (string | null)[] = [];
    for (let guard = 0; guard < 200; guard++) {
      const r = simPlayoffDay(l);
      if (!r) break;
      champions.push(r.champion);
      l = r.league;
    }
    expect(champions.filter(Boolean)).toHaveLength(1);
    expect(champions.at(-1)).toBe(getBracket(l)!.championTeamId);
    expect(afterPlayoffSim({ champion: champions.at(-1)! }, '/standings')).toBe('/awards');
  });

  it('"Sim All Playoffs" lands on the awards page in one go', () => {
    const r = simAllPlayoffs(atTipOff());
    expect(r).not.toBeNull();
    expect(r!.champion).toBe(getBracket(r!.league)!.championTeamId);
    expect(afterPlayoffSim(r, '/')).toBe('/awards');
  });
});
