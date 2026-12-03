/**
 * Live Coach OVERTIME end-of-game rules (P1).
 *
 * Guards crypticer.'s bug (reported #general 2026-10-19, Commish-approved
 * Oct-21 spec): in OT, after the user threw an interception the game kept
 * going even after the opponent scored, because the INT path switched
 * possession WITHOUT marking the throwing team's possession as run — so
 * otPossessionsCompleted never reached the 2 the OT-end check requires.
 *
 * And Tyler's 12/2 report: Dallas came up empty on the first overtime drive,
 * Philadelphia scored a touchdown — and then kicked the extra point and lined
 * up to kick off a game it had already won.
 *
 * The rules, ALL of which must hold:
 *  - an OT interception counts the throwing team's completed possession;
 *  - a score that leaves one team AHEAD of a team that has already had the
 *    ball ends the game on that play: no try, no kickoff, no extra snap for
 *    either side;
 *  - a touchdown that still leaves its team behind or level gets its
 *    extra-point / two-point try (the game must NOT end the instant a TD
 *    makes the score unequal — the PAT can tie or win), and the game ends
 *    right after the try if it didn't tie it;
 *  - the FIRST team's OT touchdown never ends the game — the opponent always
 *    gets its possession.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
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
  return [
    makePlayer(`${prefix}-QB`, 'QB'), makePlayer(`${prefix}-RB`, 'RB'),
    makePlayer(`${prefix}-WR1`, 'WR'), makePlayer(`${prefix}-WR2`, 'WR'),
    makePlayer(`${prefix}-TE`, 'TE'), makePlayer(`${prefix}-K`, 'K'),
    makePlayer(`${prefix}-DL`, 'DL'), makePlayer(`${prefix}-LB`, 'LB'),
    makePlayer(`${prefix}-CB`, 'CB'),
  ];
}
function makeTeam(id: string, abbr: string): Team {
  return { id, abbreviation: abbr, depthChart: {} } as Team;
}

/** Base OT state; override per scenario. */
function otState(over: Partial<LiveEngineState>): LiveEngineState {
  return {
    quarter: 5, timeSecs: 400, possession: 'home', fieldPos: 25,
    down: 1, yardsToGo: 10, homeScore: 0, awayScore: 0, isGameOver: false,
    twoMinWarningQ2Fired: false, twoMinWarningQ4Fired: false, overtime: true,
    awaitingXpChoice: false, awaitingKickoffChoice: false,
    homeTimeouts: 3, awayTimeouts: 3,
    otPossessionsCompleted: 0, otPlayRunThisPossession: false,
    ...over,
  } as LiveEngineState;
}

function engineIn(state: LiveEngineState, userSide: 'home' | 'away') {
  return createLiveCoachEngine(
    makeTeam('home', 'HOM'), makeTeam('away', 'AWY'),
    makeRoster('H'), makeRoster('A'), state, userSide,
  );
}

/** Math.random mock: a scripted prefix, then a constant tail. */
function mockRandom(seq: number[], tail = 0.5) {
  let i = 0;
  vi.spyOn(Math, 'random').mockImplementation(() => (i < seq.length ? seq[i++] : tail));
}

afterEach(() => vi.restoreAllMocks());

describe('live coach overtime end rules', () => {
  it('an OT interception counts the throwing team’s possession (Part 1 of the fix)', () => {
    // The engine first draws the defensive look for the user's snap (at creation), then the pass_deep call order is
    // [pickReceiver, sack?, INT?, pickInterceptor, returnPos].
    // 0.5 picks a look, 0.5 picks a receiver, 0.5 is no sack under any look, 0.001 is an INT under any look.
    mockRandom([0.5, 0.5, 0.5, 0.001]);
    const engine = engineIn(
      otState({ possession: 'home', fieldPos: 50, homeScore: 20, awayScore: 20 }),
      'home',
    );
    const evs = engine.runOnePlay('pass_deep');
    const st = engine.getState();
    expect(evs.some(e => /INTERCEPTED/i.test(e.description))).toBe(true);
    expect(st.otPossessionsCompleted).toBe(1); // the INT possession is now counted
    expect(st.possession).toBe('away');         // ball flipped to the opponent
    expect(engine.isFinished()).toBe(false);    // still tied — game continues
  });

  it('ends OT ON the second team’s go-ahead touchdown — no extra point, no kickoff, no phantom possession', () => {
    mockRandom([]); // constant 0.5 -> completion + TD
    // Opponent (away, CPU) has the ball after the user already used possession #1.
    const engine = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 20, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'home',
    );
    const evs = engine.runOnePlay('pass_short');
    const st = engine.getState();
    expect(evs.some(e => /TOUCHDOWN/i.test(e.description))).toBe(true);
    expect(engine.isFinished()).toBe(true);     // game over as the ball crosses the goal line
    expect(st.awayScore).toBe(26);              // the touchdown's 6 and nothing else: the try is not attempted
    expect(st.homeScore).toBe(20);
    expect(evs.some(e => e.type === 'extra_point')).toBe(false);
    expect(evs.some(e => e.type === 'kickoff')).toBe(false);
    expect(evs.map(e => e.type).slice(-2)).toEqual(['pass_complete', 'final']);
    // the winning play's own line carries the final score (the 3D sim and the feed read it from there)
    const td = evs[evs.length - 2];
    expect([td.homeScore, td.awayScore]).toEqual([20, 26]);
    expect(st.awaitingKickoffChoice).toBe(false); // the user (loser) gets nothing back
    expect(engine.runOnePlay()).toEqual([]);      // and nothing more can be run
  });

  it('the user’s own walk-off touchdown ends the game without asking for an extra point', () => {
    mockRandom([]);
    const engine = engineIn(
      otState({
        possession: 'home', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 17, awayScore: 17, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'home',
    );
    const evs = engine.runOnePlay('pass_short');
    const st = engine.getState();
    expect(engine.isFinished()).toBe(true);
    expect(st.awaitingXpChoice).toBe(false);
    expect([st.homeScore, st.awayScore]).toEqual([23, 17]);
    expect(evs.some(e => e.type === 'extra_point' || e.type === 'kickoff')).toBe(false);
  });

  it('sudden death (both teams have had the ball): any touchdown ends it on the spot', () => {
    mockRandom([]);
    const engine = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 23, awayScore: 23, otPossessionsCompleted: 2, otPlayRunThisPossession: false,
      }),
      'home',
    );
    const evs = engine.runOnePlay('pass_short');
    expect(evs.some(e => /TOUCHDOWN/i.test(e.description))).toBe(true);
    expect(engine.isFinished()).toBe(true);
    expect(engine.getState().awayScore).toBe(29);
    expect(evs.some(e => e.type === 'extra_point' || e.type === 'kickoff')).toBe(false);
  });

  it('a go-ahead field goal by the second team ends the game with no kickoff; one that only ties kicks off', () => {
    mockRandom([]); // 0.5 -> a chip shot is good
    const winner = engineIn(
      otState({
        possession: 'away', fieldPos: 95, down: 4, yardsToGo: 5,
        homeScore: 20, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    const evs = winner.runOnePlay('field_goal');
    expect(evs.map(e => e.type)).toEqual(['field_goal_good', 'final']);
    expect(winner.isFinished()).toBe(true);
    expect(winner.getState().awayScore).toBe(23);

    const tying = engineIn(
      otState({
        possession: 'away', fieldPos: 95, down: 4, yardsToGo: 5,
        homeScore: 23, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    const evs2 = tying.runOnePlay('field_goal');
    expect(evs2.some(e => e.type === 'kickoff')).toBe(true);   // 23-23: play on, sudden death
    expect(tying.isFinished()).toBe(false);
    expect(tying.getState().otPossessionsCompleted).toBe(2);
  });

  it('a missed tying field goal by the second team ends the game right there — the leader does not snap again', () => {
    mockRandom([], 0.999); // every kick misses
    const engine = engineIn(
      otState({
        possession: 'away', fieldPos: 70, down: 4, yardsToGo: 8,
        homeScore: 23, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    const evs = engine.runOnePlay('field_goal');
    expect(evs.map(e => e.type)).toEqual(['field_goal_miss', 'final']);
    expect(engine.isFinished()).toBe(true);
    expect([engine.getState().homeScore, engine.getState().awayScore]).toEqual([23, 20]);
  });

  it('does NOT end the game the instant a second-team TD makes the score unequal — the PAT must happen first', () => {
    // Regression guard for the rejected Oct-21 patch, which ended OT in
    // handleTouchdown right after addScore(6), denying the tying/winning PAT.
    mockRandom([]); // constant 0.5 -> user TD
    // User (away) is down 27-20 and scores a TD to pull to 27-26 pre-PAT.
    const engine = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 27, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    const st0 = engine.runOnePlay('pass_short') && engine.getState();
    expect(st0.awayScore).toBe(26);            // TD only (no PAT yet)
    expect(engine.isFinished()).toBe(false);   // game must NOT be over
    expect(st0.awaitingXpChoice).toBe(true);   // engine pauses for the XP/2PT choice
  });

  it('a touchdown that leaves the second team one behind: the try decides it, and nobody kicks off afterwards unless it tied', () => {
    // User (away) down 27-20 scores: 27-26, pick the kick.
    mockRandom([]);
    const tie = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 27, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    tie.runOnePlay('pass_short');
    const good = tie.runOnePlay('extra_point');            // 0.5 -> good: 27-27
    expect(good.some(e => e.type === 'kickoff')).toBe(true); // tied: sudden death goes on
    expect(tie.isFinished()).toBe(false);
    expect([tie.getState().homeScore, tie.getState().awayScore]).toEqual([27, 27]);

    vi.restoreAllMocks();
    mockRandom([]);
    const miss = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 27, awayScore: 20, otPossessionsCompleted: 1, otPlayRunThisPossession: true,
      }),
      'away',
    );
    miss.runOnePlay('pass_short');
    vi.restoreAllMocks();
    mockRandom([], 0.999);                                 // the kick is no good: 27-26
    const bad = miss.runOnePlay('extra_point');
    expect(bad.map(e => e.type)).toEqual(['extra_point', 'final']);   // over on the miss, no kickoff
    expect(miss.isFinished()).toBe(true);
    expect([miss.getState().homeScore, miss.getState().awayScore]).toEqual([27, 26]);
  });

  it('a FIRST-team OT touchdown never ends the game — the opponent still gets a possession', () => {
    mockRandom([]); // constant 0.5
    const engine = engineIn(
      otState({
        possession: 'home', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 20, awayScore: 20, otPossessionsCompleted: 0, otPlayRunThisPossession: true,
      }),
      'home',
    );
    engine.runOnePlay('pass_short');            // home scores first OT TD
    expect(engine.getState().awaitingXpChoice).toBe(true);
    expect(engine.isFinished()).toBe(false);
    engine.runOnePlay('extra_point');           // kick the PAT -> kickoff -> opponent ball
    const st = engine.getState();
    expect(engine.isFinished()).toBe(false);    // opponent must get their shot
    expect(st.possession).toBe('away');
    expect(st.otPossessionsCompleted).toBe(1);
    expect(st.homeScore).toBe(27);
  });

  it('a score on the FIRST snap of a possession still counts as that team’s possession', () => {
    // The CPU (away) opens overtime and scores on its first snap: the kickoff that follows happens inside the same
    // play, so the possession has to be marked at the snap or it is never counted (and the user's answer could never
    // end the game).
    mockRandom([]);
    const engine = engineIn(
      otState({
        possession: 'away', fieldPos: 99, down: 1, yardsToGo: 1,
        homeScore: 20, awayScore: 20, otPossessionsCompleted: 0, otPlayRunThisPossession: false,
      }),
      'home',
    );
    const evs = engine.runOnePlay('pass_short');
    const st = engine.getState();
    expect(evs.some(e => /TOUCHDOWN/i.test(e.description))).toBe(true);
    expect(evs.some(e => e.type === 'extra_point')).toBe(true);   // first possession: the try and the kickoff happen
    expect(evs.some(e => e.type === 'kickoff')).toBe(true);
    expect(engine.isFinished()).toBe(false);
    expect(st.possession).toBe('home');
    expect(st.otPossessionsCompleted).toBe(1);
    expect(st.otPlayRunThisPossession).toBe(false);               // the user hasn't snapped it yet
  });
});

/** A small seeded generator, so a failing game can be replayed. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('live coach overtime, played out (many seeded games)', () => {
  it('never kicks off or tries a pointless extra point once the game is decided, and never plays on after it is', () => {
    const seen = { walkOffTd: 0, walkOffFg: 0, returnWalkOff: 0, tryDecided: 0, firstPossessionTd: 0, ties: 0, games: 0 };
    for (let seed = 1; seed <= 1500; seed++) {
      const rng = seeded(seed);
      vi.spyOn(Math, 'random').mockImplementation(rng);
      const userSide = seed % 2 ? 'home' : 'away';
      // Overtime has just begun: the opening kickoff put the ball at the 25, nobody has snapped it.
      const engine = engineIn(otState({
        possession: seed % 3 ? 'home' : 'away', fieldPos: 25, timeSecs: 600, homeScore: 20, awayScore: 20,
        otPossessionsCompleted: 0, otPlayRunThisPossession: false,
      }), userSide);
      const all: ReturnType<typeof engine.runOnePlay> = [];
      const calls = ['run', 'pass_short', 'pass_deep', 'screen', 'play_action', 'qb_run'] as const;
      let guard = 0;
      while (!engine.isFinished() && guard++ < 400) {
        const st = engine.getState();
        // The user calls his own snaps part of the time; kicks, punts and the CPU's snaps are left to the engine.
        const call = st.awaitingXpChoice ? (rng() < 0.8 ? 'extra_point' : 'two_point')
          : st.awaitingKickoffChoice ? undefined
          : st.possession === userSide && rng() < 0.5 && st.down < 4 ? calls[Math.floor(rng() * calls.length)]
          : undefined;
        const evs = engine.runOnePlay(call as Parameters<typeof engine.runOnePlay>[0]);
        all.push(...evs);
        const now = engine.getState();
        if (!engine.isFinished() && now.homeScore !== now.awayScore && !now.awaitingXpChoice && !now.awaitingTwoPointCall && !now.awaitingKickoffChoice) {
          // Still playing with one team ahead: only while the team behind is on its one guaranteed possession.
          const trailing = now.homeScore < now.awayScore ? 'home' : 'away';
          expect(now.possession, `seed ${seed}: the leader has the ball in a game that should be over`).toBe(trailing);
          expect(now.otPossessionsCompleted, `seed ${seed}`).toBe(1);
        }
      }
      vi.restoreAllMocks();
      expect(engine.isFinished(), `seed ${seed}: overtime never ended`).toBe(true);
      seen.games++;
      const fin = engine.getState();
      const last = all[all.length - 1];
      expect(last.type).toBe('final');
      expect([last.homeScore, last.awayScore]).toEqual([fin.homeScore, fin.awayScore]);
      if (fin.homeScore === fin.awayScore) { seen.ties++; continue; }

      // The event the game ended on. A kickoff may only be the last play if it was itself run back to win it.
      const before = all[all.length - 2];
      const returnTd = !!before.isScoring && before.returnTo === 100;
      if (!returnTd) expect(before.type, `seed ${seed}: a kickoff after the game was decided`).not.toBe('kickoff');
      const winner = fin.homeScore > fin.awayScore ? 'home' : 'away';
      const margin = Math.abs(fin.homeScore - fin.awayScore);
      if (before.type === 'extra_point') {
        // A try right before the final whistle must have mattered: without its result the scoring team was not ahead.
        // (It is the loser's try that failed, or the winner's that broke a tie.)
        const made = /GOOD/.test(before.description) && !/no good/i.test(before.description);
        const pts = made ? (/two-point|2-PT/i.test(before.description) ? 2 : 1) : 0;
        const scorer = before.possession;
        const scorerBefore = (scorer === 'home' ? fin.homeScore : fin.awayScore) - pts;
        const otherScore = scorer === 'home' ? fin.awayScore : fin.homeScore;
        expect(scorerBefore, `seed ${seed}: an extra point after a touchdown that had already won it`).toBeLessThanOrEqual(otherScore);
        seen.tryDecided++;
      } else if (returnTd) {
        seen.returnWalkOff++;
        expect(before.possession, `seed ${seed}: a return scores for the team that did not have the ball`).not.toBe(winner);
        expect([before.homeScore, before.awayScore]).toEqual([fin.homeScore, fin.awayScore]);
        expect(margin, `seed ${seed}`).toBeGreaterThan(0);
      } else if (before.type === 'field_goal_good') {
        seen.walkOffFg++;
        expect(before.possession).toBe(winner);
      } else if (before.isScoring) {
        seen.walkOffTd++;
        expect(before.possession).toBe(winner);
        expect([before.homeScore, before.awayScore]).toEqual([fin.homeScore, fin.awayScore]);
      }
      if (all.some(e => e.type === 'extra_point')) seen.firstPossessionTd++;
    }
    // The run has to have actually exercised the endings it guards.
    expect(seen.walkOffTd).toBeGreaterThan(50);
    expect(seen.walkOffFg).toBeGreaterThan(50);
    expect(seen.firstPossessionTd).toBeGreaterThan(50);
    expect(seen.tryDecided).toBeGreaterThan(0);
  });
});
