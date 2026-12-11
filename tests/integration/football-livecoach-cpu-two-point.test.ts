/**
 * Live Coach: the CPU's two-point try is a real snap (Tyler 12/11).
 *
 * It used to be a 48% coin flip that only showed up as a result line, so the user never saw the play or got to call
 * the defense. Now a CPU touchdown that goes for two sets up a snap from the 3: the CPU shows a set, the user's call
 * counts, the play plays out, and the try is scored (+2 or nothing) before the kickoff.
 */

import { describe, it, expect } from 'vitest';
import { createLiveCoachEngine, type LiveEngineState, type LiveCoachOptions } from '@/lib/engine/liveCoachEngine';
import { DEFENSIVE_LOOKS } from '@/lib/engine/defensiveLooks';
import type { Player, Position, Team } from '@/types';

function makePlayer(id: string, position: Position, ovr = 78): Player {
  return {
    id, firstName: 'Test', lastName: id, position, age: 26, experience: 4,
    ratings: {
      overall: ovr, speed: ovr, strength: ovr, agility: ovr, awareness: ovr,
      stamina: ovr, throwing: ovr, catching: ovr, carrying: ovr, blocking: ovr,
      tackling: ovr, coverage: ovr, passRush: ovr, kicking: ovr,
    },
    potential: ovr, ratingHistory: [], stats: {} as Player['stats'],
    careerStats: {} as Player['careerStats'], contract: {} as Player['contract'],
    teamId: null, draftYear: null, draftPick: null, retired: false, injury: null, onIR: false,
  } as unknown as Player;
}
function makeRoster(prefix: string): Player[] {
  return [
    makePlayer(`${prefix}-QB`, 'QB'), makePlayer(`${prefix}-RB`, 'RB'),
    makePlayer(`${prefix}-WR1`, 'WR'), makePlayer(`${prefix}-WR2`, 'WR'),
    makePlayer(`${prefix}-TE`, 'TE'), makePlayer(`${prefix}-K`, 'K'),
    makePlayer(`${prefix}-DL`, 'DL'), makePlayer(`${prefix}-LB`, 'LB'),
    makePlayer(`${prefix}-CB`, 'CB'), makePlayer(`${prefix}-S`, 'S'),
  ];
}
const HOME = makeRoster('H'), AWAY = makeRoster('A');
const team = (id: string, abbr: string) => ({ id, abbreviation: abbr, depthChart: {} }) as Team;

/** The user is home; the CPU (away) has the ball. */
function state(over: Partial<LiveEngineState> = {}): LiveEngineState {
  return {
    quarter: 4, timeSecs: 120, possession: 'away', fieldPos: 99,
    down: 1, yardsToGo: 1, homeScore: 14, awayScore: 0, isGameOver: false,
    twoMinWarningQ2Fired: true, twoMinWarningQ4Fired: true, overtime: false,
    awaitingXpChoice: false, awaitingKickoffChoice: false,
    homeTimeouts: 3, awayTimeouts: 3,
    ...over,
  } as LiveEngineState;
}
const engine = (over: Partial<LiveEngineState> = {}, opts: LiveCoachOptions = { callDefense: true }) =>
  createLiveCoachEngine(team('home', 'HOM'), team('away', 'AWY'), HOME, AWAY, state(over), 'home', false, opts);

const LOOK = DEFENSIVE_LOOKS[0];

describe('CPU two-point try', () => {
  it('a CPU touchdown that goes for two (down 8 late) stops at a two-point snap instead of a result line', () => {
    let tds = 0;
    for (let i = 0; i < 300 && tds < 20; i++) {
      const e = engine();
      const evs = e.runOnePlay(undefined, LOOK);
      if (e.getState().awayScore !== 6) continue;
      tds++;
      const s = e.getState();
      expect(evs.some((ev) => ev.type === 'extra_point')).toBe(false);
      expect(s.cpuTwoPointTry).toBe(true);
      expect(s.possession).toBe('away');
      expect([s.fieldPos, s.down, s.yardsToGo]).toEqual([97, 1, 3]);
      expect(s.offSet).toBeTruthy();   // the user gets a set to read and a defense to call
    }
    expect(tds).toBeGreaterThan(0);
  });

  it('the try plays out against the called defense, then scores +2 or nothing and kicks off', () => {
    let good = 0, failed = 0;
    for (let i = 0; i < 200; i++) {
      const e = engine({ fieldPos: 97, down: 1, yardsToGo: 3, awayScore: 6, cpuTwoPointTry: true });
      expect(e.getState().offSet).toBeTruthy();
      const evs = e.runOnePlay(undefined, LOOK);
      expect(evs[0].description.startsWith('2-PT')).toBe(true);
      expect(evs[0].userDefCall).toBe(LOOK);
      const result = evs.find((ev) => ev.type === 'extra_point');
      expect(result?.description).toMatch(/Two-point conversion (is GOOD|FAILS)/);
      const s = e.getState();
      expect(s.cpuTwoPointTry).toBe(false);
      expect(s.timeSecs).toBe(120);   // untimed
      if (/GOOD/.test(result!.description)) { good++; expect(s.awayScore).toBe(8); }
      else { failed++; expect(s.awayScore).toBe(6); }
      expect(evs.indexOf(result!)).toBeLessThan(evs.findIndex((ev) => ev.type === 'kickoff'));   // then the kickoff
    }
    expect(good).toBeGreaterThan(0);
    expect(failed).toBeGreaterThan(0);
  });

  it('a touchdown at 0:00 still gets its try, then the game ends', () => {
    const e = engine({ timeSecs: 0, fieldPos: 97, down: 1, yardsToGo: 3, awayScore: 6, cpuTwoPointTry: true });
    expect(e.getState().offSet).toBeTruthy();
    const evs = e.runOnePlay(undefined, LOOK);
    expect(evs[0].description.startsWith('2-PT')).toBe(true);
    expect(e.getState().isGameOver).toBe(true);
    expect(evs.findIndex((ev) => ev.type === 'extra_point')).toBeLessThan(evs.findIndex((ev) => ev.type === 'final'));
  });

  it('a touchdown that ran out the first half gets its try before halftime', () => {
    const e = engine({ quarter: 2, timeSecs: 0, fieldPos: 97, down: 1, yardsToGo: 3, homeScore: 11, awayScore: 6, cpuTwoPointTry: true });
    expect(e.getState().offSet).toBeTruthy();
    const evs = e.runOnePlay(undefined, LOOK);
    expect(evs[0].description.startsWith('2-PT')).toBe(true);
    const tryAt = evs.findIndex((ev) => ev.type === 'extra_point');
    expect(tryAt).toBeGreaterThanOrEqual(0);
    expect(tryAt).toBeLessThan(evs.findIndex((ev) => ev.type === 'halftime'));
    expect(e.getState().quarter).toBe(3);
  });

  it('with Call Defense off the try still runs as a real play', () => {
    const e = engine({ fieldPos: 97, down: 1, yardsToGo: 3, awayScore: 6, cpuTwoPointTry: true }, { callDefense: false });
    expect(e.getState().offSet).toBeFalsy();
    const evs = e.runOnePlay();
    expect(evs[0].description.startsWith('2-PT')).toBe(true);
    expect(evs.some((ev) => ev.type === 'extra_point')).toBe(true);
  });
});
