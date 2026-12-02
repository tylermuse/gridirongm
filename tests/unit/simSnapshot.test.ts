/**
 * Seeded snapshots of the football engines, taken before any code moves into
 * @bs/sport-football (docs/college/BUILD-SPEC.md, Phase 1 item 1).
 *
 * The extraction PRs that follow move files and change import paths only. If
 * one of them changes a single random draw, a rating read or the order two
 * things happen in, the hashes below change and this file fails. So:
 *
 *   - A failure here on an extraction PR means the move changed behavior. Fix
 *     the move. Do not update the snapshot.
 *   - A PR that changes sim behavior on purpose updates the snapshot
 *     (`npx vitest run tests/unit/simSnapshot.test.ts -u`) and says so.
 *
 * What is pinned so runs repeat exactly:
 *   - Math.random: a seeded PRNG, reseeded for each test.
 *   - crypto.randomUUID: a counter (generatePlayer takes player ids from it).
 *   - the used-names set in src/lib/data/names.ts: cleared for each test,
 *     because it makes the random sequence depend on how many players the
 *     process has already generated.
 * Each test builds its own league, so the tests pass in any order or alone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import type { GameResult, Player, Position, Team } from '@/types';
import { generateDraftClass, generatePlayer, generateRoster } from '@/lib/engine/playerGen';
import { resetUsedNames } from '@/lib/data/names';
import { simulateGame, type GamePlan } from '@/lib/engine/simulate';
import { resimulateFromPoint, simulatePlayByPlay, type LiveGamePlan } from '@/lib/engine/playByPlay';
import { createLiveCoachEngine, type LiveCoachOptions, type LiveEngineState } from '@/lib/engine/liveCoachEngine';
import { DEFENSIVE_LOOKS, LOOK_PLAYS } from '@/lib/engine/defensiveLooks';
import type { PlayCallType } from '@/components/game/PlayCallMenu';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let uuidCounter = 0;
function seed(n: number): void {
  const rng = mulberry32(n);
  vi.spyOn(Math, 'random').mockImplementation(rng);
}
beforeEach(() => {
  uuidCounter = 0;
  resetUsedNames();
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `00000000-0000-4000-8000-${(++uuidCounter).toString(16).padStart(12, '0')}` as ReturnType<typeof crypto.randomUUID>,
  );
});
afterEach(() => { vi.restoreAllMocks(); });

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
const FORMATIONS = ['4-3', '3-4', 'Nickel'] as const;

interface Club { team: Team; players: Player[] }
/** Eight generated teams across BS Football's own tier range (store.ts uses 55 + random * 20). */
function buildLeague(): Club[] {
  return Array.from({ length: 8 }, (_, i) => {
    const id = `team-${i}`;
    const players = generateRoster(id, 55 + i * (20 / 7));
    const depthChart = {} as Record<Position, string[]>;
    for (const pos of POSITIONS) {
      depthChart[pos] = players.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall).map(p => p.id);
    }
    const team = { id, abbreviation: `T${i}`, depthChart, baseFormation: FORMATIONS[i % 3] } as unknown as Team;
    return { team, players };
  });
}
/** Every ordered pair of different teams, repeated until there are `count` matchups. */
function matchups(league: Club[], count: number): [Club, Club][] {
  const out: [Club, Club][] = [];
  for (let r = 0; out.length < count; r++) {
    for (let h = 0; h < league.length && out.length < count; h++) {
      const a = (h + 1 + (r % (league.length - 1))) % league.length;
      out.push([league[h], league[a]]);
    }
  }
  return out;
}
const stub = (i: number, home: Club, away: Club, week: number): GameResult => ({
  id: `game-${i}`, week, season: 2026, homeTeamId: home.team.id, awayTeamId: away.team.id,
  homeScore: 0, awayScore: 0, played: false, playerStats: {},
});

describe('seeded engine snapshots (must not change when code only moves)', () => {
  it('player generation: generatePlayer, generateRoster, generateDraftClass', () => {
    seed(101);
    const singles = POSITIONS.flatMap(pos => [45, 60, 75, 90].map(mean => generatePlayer(pos, mean, { teamId: 'solo' })));
    const withOptions = POSITIONS.map((pos, i) => generatePlayer(pos, 70, { age: 21 + i, experience: i }));
    const rosters = buildLeague().map(c => c.players);
    const draft = generateDraftClass(224);
    const chaos = generateDraftClass(64, { chaosDraft: true });
    const all = [...singles, ...withOptions, ...rosters.flat(), ...draft, ...chaos];
    expect({
      players: all.length,
      meanOverall: Math.round((all.reduce((s, p) => s + p.ratings.overall, 0) / all.length) * 1000) / 1000,
      first: `${all[0].firstName} ${all[0].lastName} ${all[0].position} ${all[0].ratings.overall}`,
      hash: { singles: sha(singles), withOptions: sha(withOptions), rosters: sha(rosters), draft: sha(draft), chaos: sha(chaos) },
    }).toMatchSnapshot();
  });

  it('simulateGame: 300 quick-sim games', () => {
    seed(202);
    const league = buildLeague();
    const plan: GamePlan = { passRate: 68, aggressiveness: 'aggressive', redZoneStrategy: 'pass', blitzRate: 70, coverage: 'man', tempo: 'fast' };
    const results = matchups(league, 300).map(([home, away], i) => {
      // Rotate through the argument shapes the store uses: depth charts or none,
      // rivalry, BS Mode, McAfee mode, a user game plan on either side, late weeks (no ties).
      const dc = i % 4 !== 3;
      return simulateGame(
        stub(i, home, away, 1 + (i % 22)), home.players, away.players,
        i % 5 === 0 ? 3 : 0, i % 7 === 0 ? 2 : 0, i % 6 === 0 ? 60 : 0, i % 8 === 1, i % 9 === 2,
        i % 3 === 0 ? { plan, userTeamSide: i % 2 ? 'home' : 'away' } : undefined,
        dc ? home.team.depthChart : undefined, dc ? away.team.depthChart : undefined,
      );
    });
    expect({
      games: results.length,
      points: results.reduce((s, g) => s + g.homeScore + g.awayScore, 0),
      homeWins: results.filter(g => g.homeScore > g.awayScore).length,
      ties: results.filter(g => g.homeScore === g.awayScore).length,
      scoringPlays: results.reduce((s, g) => s + (g.scoringPlays?.length ?? 0), 0),
      firstScore: `${results[0].awayScore}-${results[0].homeScore}`,
      hash: sha(results),
    }).toMatchSnapshot();
  });

  it('simulatePlayByPlay: 200 live games, with game plans, playoffs and a mid-game re-sim', () => {
    seed(303);
    const league = buildLeague();
    const plan = (side: 'home' | 'away'): LiveGamePlan => ({ passRate: 35, aggressiveness: 'conservative', redZoneStrategy: 'run', userTeamSide: side });
    const results = matchups(league, 200).map(([home, away], i) => {
      const game = simulatePlayByPlay(
        home.team, away.team, home.players, away.players,
        i % 6 === 0, i % 10 === 3, i % 4 === 0 ? plan(i % 8 === 0 ? 'home' : 'away') : undefined,
      );
      if (i % 15 !== 7) return game;
      // The user changes the game plan about 60% of the way through; the rest of the game is re-simmed.
      return resimulateFromPoint(game, Math.floor(game.events.length * 0.6), home.team, away.team, home.players, away.players, false, false, plan('home'));
    });
    expect({
      games: results.length,
      events: results.reduce((s, g) => s + g.events.length, 0),
      points: results.reduce((s, g) => s + g.homeScore + g.awayScore, 0),
      homeWins: results.filter(g => g.homeScore > g.awayScore).length,
      firstScore: `${results[0].awayScore}-${results[0].homeScore}`,
      hash: sha(results),
    }).toMatchSnapshot();
  });

  it('Live Coach engine: 60 full games called by a scripted coach', () => {
    seed(404);
    const league = buildLeague();
    // The coach's choices come from their own stream, so they do not depend on what the engine draws.
    const coach = mulberry32(4040);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(coach() * xs.length)];
    const kickoff = (): LiveEngineState => ({
      quarter: 1, timeSecs: 900, possession: 'away', fieldPos: 25, down: 1, yardsToGo: 10,
      homeScore: 0, awayScore: 0, isGameOver: false, twoMinWarningQ2Fired: false, twoMinWarningQ4Fired: false,
      overtime: false, awaitingXpChoice: false, awaitingKickoffChoice: false, homeTimeouts: 3, awayTimeouts: 3,
    });
    const results = matchups(league, 60).map(([home, away], i) => {
      const userSide = i % 2 ? 'home' : 'away';
      const opts: LiveCoachOptions = { callDefense: i % 3 === 0, defensiveLooks: i % 5 !== 4, opponentDefScheme: null };
      const engine = createLiveCoachEngine(home.team, away.team, home.players, away.players, kickoff(), userSide, i % 4 === 0, opts);
      const events = [];
      let calls = 0;
      while (!engine.isFinished() && calls < 2000) {
        calls++;
        const s = engine.getState();
        let call: PlayCallType | undefined;
        if (s.awaitingKickoffChoice) call = coach() < 0.1 ? 'onside_kick' : 'regular_kick';
        else if (s.awaitingXpChoice) call = coach() < 0.2 ? 'two_point' : 'extra_point';
        else if (s.awaitingTwoPointCall) call = pick(['run', 'pass_short'] as const);
        else if (engine.isUserOffense()) {
          const r = coach();
          if (s.down === 4) call = s.fieldPos >= 63 ? 'field_goal' : r < 0.15 ? 'go_for_it' : 'punt';
          else if (r < 0.03) call = 'timeout';
          else if (r < 0.05) call = 'kneel';
          else call = pick(LOOK_PLAYS);
        }
        const defCall = !call && s.offSet ? pick(DEFENSIVE_LOOKS) : undefined;
        events.push(...engine.runOnePlay(call, defCall));
        if (calls % 97 === 0) events.push(...engine.callTimeoutFor(userSide === 'home' ? 'away' : 'home'));
      }
      return { finished: engine.isFinished(), calls, events, state: engine.getState(), playerStats: engine.getPlayerStats() };
    });
    expect(results.every(r => r.finished)).toBe(true);
    expect({
      games: results.length,
      calls: results.reduce((s, g) => s + g.calls, 0),
      events: results.reduce((s, g) => s + g.events.length, 0),
      points: results.reduce((s, g) => s + g.state.homeScore + g.state.awayScore, 0),
      firstScore: `${results[0].state.awayScore}-${results[0].state.homeScore}`,
      hash: sha(results),
    }).toMatchSnapshot();
  });
});
