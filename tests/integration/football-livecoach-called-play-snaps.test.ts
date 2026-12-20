/**
 * A play the user calls while the clock still shows time always snaps.
 *
 * Player report (in-game, 2026-12-19): "called a play before the clock ran out and time expired anyway". After an
 * in-bounds play the engine owes a between-plays runoff to the next snap. The call menu shows the whistle time, so with
 * 0:20 on the clock and 30s owed the user picked a play and the runoff ended the quarter before it ran. A called play
 * now gets off with a second left; with no call the runoff still comes off in full and the clock can expire.
 */
import { describe, it, expect } from 'vitest';
import { createLiveCoachEngine, type LiveEngineState } from '@/lib/engine/liveCoachEngine';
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
  return (['QB', 'RB', 'WR', 'WR', 'WR', 'TE', 'K', 'P', 'DL', 'DL', 'LB', 'LB', 'CB', 'CB', 'S', 'S'] as Position[])
    .map((pos, i) => makePlayer(`${prefix}-${pos}${i}`, pos));
}
function makeTeam(id: string): Team {
  return { id, abbreviation: id, name: id, primaryColor: '#123456', depthChart: {} } as unknown as Team;
}
function engineAt(over: Partial<LiveEngineState>) {
  const state = {
    quarter: 2, timeSecs: 3, possession: 'home', fieldPos: 40,
    down: 1, yardsToGo: 10, homeScore: 0, awayScore: 0, isGameOver: false,
    twoMinWarningQ2Fired: true, twoMinWarningQ4Fired: true, overtime: false,
    awaitingXpChoice: false, awaitingKickoffChoice: false,
    homeTimeouts: 0, awayTimeouts: 0, pendingRunoff: 30,
    ...over,
  } as LiveEngineState;
  return createLiveCoachEngine(makeTeam('HOM'), makeTeam('AWY'), makeRoster('H'), makeRoster('A'), state, 'home');
}
const SCRIMMAGE = new Set(['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'touchdown']);
const ranAPlay = (evs: { type: string }[]) => evs.some(e => SCRIMMAGE.has(e.type));

describe('Live Coach: a play called before 0:00', () => {
  for (const call of ['run', 'pass_short', 'pass_deep'] as const) {
    it(`${call} called with 0:03 left and 30s of runoff owed still snaps`, () => {
      for (let i = 0; i < 60; i++) {
        const engine = engineAt({});
        const evs = engine.runOnePlay(call);
        expect(ranAPlay(evs), evs.map(e => e.type).join(',')).toBe(true);
        // It was the last play of the half: the clock ran out on the play, not before it.
        const st = engine.getState();
        expect(st.quarter > 2 || st.timeSecs === 0 || st.isGameOver || st.awaitingXpChoice).toBe(true);
      }
    });
  }

  it('snaps with a second left even when the runoff is far longer than the clock', () => {
    const engine = engineAt({ quarter: 4, timeSecs: 20, pendingRunoff: 35, homeScore: 10, awayScore: 14 });
    expect(ranAPlay(engine.runOnePlay('pass_deep'))).toBe(true);
  });

  it('leaves the runoff alone when there is time for it', () => {
    for (let i = 0; i < 40; i++) {
      const engine = engineAt({ quarter: 1, timeSecs: 600, pendingRunoff: 30 });
      engine.runOnePlay('run');
      expect(engine.getState().timeSecs).toBeLessThanOrEqual(600 - 30);
    }
  });

  it('with no call the runoff still ends the half without a snap', () => {
    for (let i = 0; i < 60; i++) {
      const engine = engineAt({});
      const evs = engine.runOnePlay();
      expect(ranAPlay(evs), evs.map(e => e.type).join(',')).toBe(false);
      expect(engine.getState().quarter).toBe(3);
    }
  });
});
