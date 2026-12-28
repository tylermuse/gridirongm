/**
 * Playoffs page — reading the bracket.
 *
 * The page draws the bracket as a tree and tells the player their road to the
 * Finals. Both come from `lib/playoffs/path`: what feeds an open slot, who a
 * team could meet there, and the series still between a team and the title.
 * These tests walk a real bracket from the play-in to the champion and check
 * those answers at every step.
 */

import { describe, it, expect } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import {
  initializePlayoffs,
  simPlayoffDay,
  getBracket,
  allSeries,
  slotFeeder,
  openSlotHint,
  describeOpponent,
  teamPath,
  type PlayoffBracket,
} from '@/../apps/bs-basketball/src/lib/playoffs';

type League = ReturnType<typeof createNewBasketballLeague>;

function startPlayoffs(seed: string): League {
  // Seeding only needs standings, so a fresh league (every team 0-0, ties
  // broken the usual way) gives a full, valid bracket without an 82-game sim.
  return initializePlayoffs(createNewBasketballLeague({ rngSeed: seed }));
}

function bracketOf(league: League): PlayoffBracket {
  return getBracket(league)!;
}

function abbrOf(league: League) {
  const byId = new Map(league.teams.map(t => [t.id, t.abbreviation]));
  return (id: string) => byId.get(id) ?? '???';
}

function series(bracket: PlayoffBracket, id: string) {
  return allSeries(bracket).find(s => s.id === id)!;
}

describe('what feeds an open slot', () => {
  const league = startPlayoffs('path-feeders');
  const bracket = bracketOf(league);

  it('traces first-round slots back to the play-in', () => {
    expect(slotFeeder(bracket, 'E-R1-1', 'B')).toMatchObject({ series: { id: 'E-PI-C' }, takes: 'winner' });
    expect(slotFeeder(bracket, 'E-R1-4', 'B')).toMatchObject({ series: { id: 'E-PI-A' }, takes: 'winner' });
    // The top seeds are placed directly.
    expect(slotFeeder(bracket, 'E-R1-1', 'A')).toBeNull();
  });

  it('knows the 8-seed game takes the 7/8 loser and the 9/10 winner', () => {
    expect(slotFeeder(bracket, 'W-PI-C', 'A')).toMatchObject({ series: { id: 'W-PI-A' }, takes: 'loser' });
    expect(slotFeeder(bracket, 'W-PI-C', 'B')).toMatchObject({ series: { id: 'W-PI-B' }, takes: 'winner' });
  });

  it('labels open slots with what they wait on', () => {
    expect(openSlotHint(bracket, series(bracket, 'E-R1-1'), 'B')).toEqual({ seed: 8, text: 'Play-In' });
    expect(openSlotHint(bracket, series(bracket, 'W-R1-4'), 'B')).toEqual({ seed: 7, text: 'Play-In' });
    expect(openSlotHint(bracket, series(bracket, 'E-PI-C'), 'A')).toEqual({ seed: null, text: '7/8 loser' });
    expect(openSlotHint(bracket, series(bracket, 'E-PI-C'), 'B')).toEqual({ seed: null, text: '9/10 winner' });
    expect(openSlotHint(bracket, series(bracket, 'FINALS'), 'A')).toEqual({ seed: null, text: 'East champion' });
    expect(openSlotHint(bracket, series(bracket, 'FINALS'), 'B')).toEqual({ seed: null, text: 'West champion' });
  });

  it('says nothing for a filled slot or one the bracket lines already explain', () => {
    expect(openSlotHint(bracket, series(bracket, 'E-R1-1'), 'A')).toBeNull();
    expect(openSlotHint(bracket, series(bracket, 'E-SF-A'), 'A')).toBeNull();
    expect(openSlotHint(bracket, series(bracket, 'W-CF'), 'B')).toBeNull();
  });
});

describe('a team\'s road to the Finals before a game is played', () => {
  const league = startPlayoffs('path-start');
  const bracket = bracketOf(league);
  const abbr = abbrOf(league);
  const east = bracket.seeds.Eastern;
  const ids = (teamId: string) => teamPath(bracket, teamId).map(s => `${s.series.id}:${s.state}`);
  const opponents = (teamId: string) => teamPath(bracket, teamId).map(s => describeOpponent(bracket, s, abbr));

  it('gives the 1 seed four rounds, starting against the play-in\'s 8 seed', () => {
    expect(ids(east[0])).toEqual(['E-R1-1:now', 'E-SF-A:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    expect(opponents(east[0])).toEqual([
      'the #8 seed',
      `${abbr(east[3])} or ${abbr(east[4])}`,
      `${abbr(east[2])}, ${abbr(east[5])}, ${abbr(east[1])} or the #7 seed`,
      'the West champion',
    ]);
  });

  it('sends the 7 seed through one play-in game to the 2 seed', () => {
    expect(ids(east[6])).toEqual(['E-PI-A:now', 'E-R1-4:ahead', 'E-SF-B:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    const opp = opponents(east[6]);
    expect(opp[0]).toBe(`#8 ${abbr(east[7])}`);
    expect(opp[1]).toBe(`#2 ${abbr(east[1])}`);
    expect(opp[2]).toBe(`${abbr(east[2])} or ${abbr(east[5])}`);
  });

  it('makes the 9 seed win twice in the play-in to reach the 1 seed', () => {
    expect(ids(east[8])).toEqual(['E-PI-B:now', 'E-PI-C:ahead', 'E-R1-1:ahead', 'E-SF-A:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    const opp = opponents(east[8]);
    expect(opp[0]).toBe(`#10 ${abbr(east[9])}`);
    expect(opp[1]).toBe(`the ${abbr(east[6])}/${abbr(east[7])} loser`);
    expect(opp[2]).toBe(`#1 ${abbr(east[0])}`);
  });

  it('has no road for a team outside the top ten', () => {
    const inField = new Set([...bracket.seeds.Eastern.slice(0, 10), ...bracket.seeds.Western.slice(0, 10)]);
    const out = league.teams.find(t => !inField.has(t.id))!;
    expect(teamPath(bracket, out.id)).toEqual([]);
  });
});

describe('the road as the bracket plays out', () => {
  it('moves the 7/8 loser into the 8-seed game and ends the 9/10 loser\'s run', () => {
    const start = startPlayoffs('path-playin');
    const before = bracketOf(start);
    const after = bracketOf(simPlayoffDay(start)!.league);
    const piA = series(after, 'E-PI-A');
    const piB = series(after, 'E-PI-B');
    expect(piA.winnerTeamId).toBeTruthy();
    expect(piB.winnerTeamId).toBeTruthy();

    const loserA = piA.winnerTeamId === piA.teamA ? piA.teamB! : piA.teamA!;
    const loserB = piB.winnerTeamId === piB.teamA ? piB.teamB! : piB.teamA!;
    const states = (teamId: string) => teamPath(after, teamId).map(s => `${s.series.id}:${s.state}`);

    expect(states(piA.winnerTeamId!)).toEqual(['E-PI-A:won', 'E-R1-4:now', 'E-SF-B:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    expect(states(loserA)).toEqual(['E-PI-A:lost', 'E-PI-C:now', 'E-R1-1:ahead', 'E-SF-A:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    expect(states(piB.winnerTeamId!)).toEqual(['E-PI-B:won', 'E-PI-C:now', 'E-R1-1:ahead', 'E-SF-A:ahead', 'E-CF:ahead', 'FINALS:ahead']);
    expect(states(loserB)).toEqual(['E-PI-B:lost']);

    // The 2 seed now knows its opponent; the 1 seed still waits on the 8-seed game.
    const abbr = abbrOf(start);
    const two = before.seeds.Eastern[1];
    const one = before.seeds.Eastern[0];
    expect(describeOpponent(after, teamPath(after, two)[0], abbr)).toBe(`#7 ${abbr(piA.winnerTeamId!)}`);
    expect(describeOpponent(after, teamPath(after, one)[0], abbr)).toBe('the #8 seed');
  });

  it('keeps every live team\'s road well-formed until a champion is crowned', () => {
    let league = startPlayoffs('path-full-run');
    const abbr = abbrOf(league);
    const field = [...bracketOf(league).seeds.Eastern.slice(0, 10), ...bracketOf(league).seeds.Western.slice(0, 10)];

    for (let day = 0; day < 200; day++) {
      const bracket = bracketOf(league);
      for (const teamId of field) {
        const path = teamPath(bracket, teamId);
        expect(path.length).toBeGreaterThan(0);
        const states = path.map(s => s.state);
        const alive = states.includes('now');
        if (alive) {
          // Played series, then the one it is in, then only what lies ahead, to the Finals.
          const at = states.indexOf('now');
          expect(states.slice(at + 1).every(s => s === 'ahead')).toBe(true);
          expect(states.slice(0, at).every(s => s === 'won' || s === 'lost')).toBe(true);
          expect(path[path.length - 1].series.id).toBe('FINALS');
        } else {
          expect(states).not.toContain('ahead');
        }
        // Every step can say who is across from it.
        for (const step of path) {
          const words = describeOpponent(bracket, step, abbr);
          expect(words).not.toBe('TBD');
          expect(words).not.toContain('???');
        }
      }
      if (bracket.complete) break;
      league = simPlayoffDay(league)!.league;
    }

    const done = bracketOf(league);
    expect(done.complete).toBe(true);
    const champ = teamPath(done, done.championTeamId!);
    expect(champ.every(s => s.state === 'won' || (s.state === 'lost' && !!s.series.loserNext))).toBe(true);
    expect(champ[champ.length - 1].series.id).toBe('FINALS');
    const runnerUp = teamPath(done, done.runnerUpTeamId!);
    expect(runnerUp[runnerUp.length - 1]).toMatchObject({ series: { id: 'FINALS' }, state: 'lost' });
    // Nobody is left with a series to play.
    for (const teamId of field) {
      expect(teamPath(done, teamId).some(s => s.state === 'now' || s.state === 'ahead')).toBe(false);
    }
  });
});
