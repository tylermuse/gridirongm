/**
 * College rules in the two live engines (docs/college/NEXT-BUILD.md step 20a):
 * overtime, no ties, the home edge, and what play-by-play scoring looks like on
 * a seeded college league. NFL_RULES leaving both engines untouched is held by
 * tests/unit/simSnapshot.test.ts.
 *
 * COLLEGE_LIVE_REPORT=1 prints the measured table.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { simulatePlayByPlay, type GameStateSnapshot, type PlayEvent, type StatBucket } from '@bs/sport-football/sim/playByPlay';
import { createLiveCoachEngine, type LiveEngineState } from '@bs/sport-football/sim/liveCoachEngine';
import { LOOK_PLAYS, DEFENSIVE_LOOKS } from '@bs/sport-football/sim/defensiveLooks';
import { COLLEGE_RULES, NFL_RULES, applyRatingRules, type RuleSet } from '@bs/sport-football/sim/ruleSet';
import type { SimTeam } from '@bs/sport-football/types';
import { buildLeague, seed, seededRandom, shuffle, unseed, weekPairs, type Program } from './_league';

afterEach(() => unseed());

const team = (p: Program): SimTeam => ({ id: p.id, abbreviation: p.id.toUpperCase(), depthChart: p.depthChart, baseFormation: '4-3' } as unknown as SimTeam);
const live = (home: Program, away: Program, rules: RuleSet = COLLEGE_RULES) =>
  simulatePlayByPlay(team(home), team(away), home.dressed, away.dressed, false, false, undefined, undefined, rules);

/** Overtime lines only: everything from the first 'overtime' event on, without the final line. */
const overtimeOf = (events: PlayEvent[]) => {
  const at = events.findIndex(e => e.type === 'overtime');
  return at < 0 ? [] : events.slice(at).filter(e => e.type !== 'final');
};
/** The rules every college overtime must keep, whichever engine played it. */
function checkOvertime(events: PlayEvent[], homeScore: number, awayScore: number): { periods: number } {
  const ot = overtimeOf(events);
  expect(homeScore).not.toBe(awayScore);
  expect(ot.some(e => e.type === 'kickoff' || e.type === 'punt')).toBe(false);
  expect(ot.every(e => e.timeStr === '0:00')).toBe(true);
  const periods = ot.filter(e => e.type === 'overtime').length;
  expect(Math.max(...ot.map(e => e.quarter))).toBe(4 + periods);
  for (let period = 1; period <= periods; period++) {
    const lines = ot.filter(e => e.quarter === 4 + period && e.type !== 'overtime' && e.type !== 'timeout');
    if (period >= 3) {
      // One two-point play each, and nothing that is not part of one.
      expect(lines.filter(e => e.type === 'extra_point').length).toBeLessThanOrEqual(2);
      expect(lines.some(e => e.type === 'field_goal_good' || e.type === 'field_goal_miss' || e.type === 'touchdown' && !/2-PT/.test(e.description))).toBe(false);
    }
    if (period === 2) {
      // A touchdown is followed by a two-point try, never a kick (unless it ended the game on the spot).
      lines.forEach((e, i) => {
        if (e.type !== 'touchdown' || /2-PT/.test(e.description)) return;
        const rest = lines.slice(i + 1);
        const tryLine = rest.find(x => x.type === 'extra_point');
        if (tryLine) expect(tryLine.description).toMatch(/Two-point/i);
        else expect(rest.every(x => x.type !== 'touchdown' || /2-PT/.test(x.description))).toBe(true);
      });
    }
  }
  return { periods };
}

describe('college rules in the play-by-play engine', () => {
  it('scores like college football, never ties, and gives the home team an edge', () => {
    seed(20261230);
    const league = buildLeague();
    const recs: { gap: number; home: number; away: number; ot: number; plays: number }[] = [];
    for (let week = 1; week <= 12; week++) for (const [h, a] of weekPairs(league, week)) {
      const g = live(h, a);
      const ot = overtimeOf(g.events);
      if (ot.length) checkOvertime(g.events, g.homeScore, g.awayScore);
      recs.push({ gap: h.starterOvr - a.starterOvr, home: g.homeScore, away: g.awayScore, ot: ot.filter(e => e.type === 'overtime').length, plays: g.events.length });
    }
    const n = recs.length, sum = (f: (r: typeof recs[number]) => number) => recs.reduce((s, r) => s + f(r), 0);
    const ranked = [...league].sort((a, b) => b.starterOvr - a.starterOvr);
    const top = ranked.slice(0, 5), bottom = ranked.slice(-20), mid = ranked.slice(59, 79);
    const series = (others: Program[]) => {
      let margin = 0, losses = 0, k = 0;
      for (let rep = 0; rep < 3; rep++) for (const t of top) for (const o of shuffle(others)) {
        const home = Math.random() < 0.5;
        const g = home ? live(t, o) : live(o, t);
        const d = home ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
        margin += d; if (d < 0) losses++; k++;
      }
      return { margin: margin / k, lossPct: losses / k };
    };
    const vsBottom = series(bottom), vsMid = series(mid);
    const scores = recs.flatMap(r => [r.home, r.away]);
    const report = {
      games: n,
      pointsPerTeam: sum(r => r.home + r.away) / (2 * n),
      homeMargin: sum(r => r.home - r.away) / n,
      homeWinPct: recs.filter(r => r.home > r.away).length / n,
      ties: recs.filter(r => r.home === r.away).length,
      overtimePct: recs.filter(r => r.ot > 0).length / n,
      longestOvertime: Math.max(...recs.map(r => r.ot)),
      fiftyPlusPct: scores.filter(s => s >= 50).length / scores.length,
      sixtyPlusPct: scores.filter(s => s >= 60).length / scores.length,
      shutoutPct: scores.filter(s => s === 0).length / scores.length,
      eventsPerGame: sum(r => r.plays) / n,
      top5VsBottom20Margin: vsBottom.margin,
      top5LossPctToMid20: vsMid.lossPct,
    };
    if (process.env.COLLEGE_LIVE_REPORT) console.info('play-by-play, college rules:', JSON.stringify(report, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
    expect(report.games).toBeGreaterThanOrEqual(500);
    expect(report.ties).toBe(0);
    expect(report.homeMargin).toBeGreaterThan(0.5);
    // The quick sim's targets (ruleSetCalibration.test.ts), a little wider: a watched game should score like a simmed one.
    expect(report.pointsPerTeam).toBeGreaterThan(25);
    expect(report.pointsPerTeam).toBeLessThan(29.5);
    expect(report.homeMargin).toBeLessThan(4.5);
    expect(report.top5VsBottom20Margin).toBeGreaterThan(30);
    expect(report.top5VsBottom20Margin).toBeLessThan(42);
    expect(report.top5LossPctToMid20).toBeLessThan(0.09);
  }, 600_000);

  it('overtime: both teams get the ball, nobody kicks off or punts, and it runs until someone wins', () => {
    seed(77);
    const league = buildLeague();
    const emptyBucket = (): StatBucket => JSON.parse(JSON.stringify(simulatePlayByPlay(team(league[0]), team(league[1]), league[0].dressed, league[1].dressed).quarterSnapshots![0].homeBucket));
    // One second left in a tied fourth quarter, third and long: the clock runs out and overtime follows.
    const tied = (possession: 'home' | 'away'): GameStateSnapshot => ({
      quarter: 4, timeSecs: 1, momentum: 0, possession, fieldPos: 30, down: 3, yardsToGo: 20, homeScore: 24, awayScore: 24,
      twoMinWarningQ2Fired: true, twoMinWarningQ4Fired: true, overtime: false, homeTimeouts: 0, awayTimeouts: 0,
    });
    const periods: number[] = [];
    let homeWins = 0, firstWins = 0, decided = 0;
    for (let i = 0; i < 400; i++) {
      // Evenly matched teams from the middle of the league, so overtime goes long sometimes.
      const h = league[60 + (i % 10)], a = league[70 + (i % 10)];
      const g = simulatePlayByPlay(team(h), team(a), h.dressed, a.dressed, false, false, undefined,
        { state: tied(i % 2 ? 'home' : 'away'), homeBucket: emptyBucket(), awayBucket: emptyBucket(), nextEventId: 0 }, COLLEGE_RULES);
      const ot = overtimeOf(g.events);
      if (!ot.length) continue;   // the last play of regulation scored
      decided++;
      periods.push(checkOvertime(g.events, g.homeScore, g.awayScore).periods);
      if (g.homeScore > g.awayScore) homeWins++;
      const first = /(\S+) goes first/.exec(ot[0].description)![1];
      if ((first === h.id.toUpperCase()) === (g.homeScore > g.awayScore)) firstWins++;
      // Both teams had the ball in the first period, unless the defense scored to end it.
      const p1 = ot.filter(e => e.quarter === 5 && e.type !== 'overtime');
      const sides = new Set(p1.map(e => e.possession));
      if (sides.size < 2) expect(p1.some(e => e.isScoring)).toBe(true);
    }
    const count = (k: number) => periods.filter(p => p === k).length;
    if (process.env.COLLEGE_LIVE_REPORT) console.info(`overtime games ${decided}: one period ${count(1)}, two ${count(2)}, three or more ${periods.filter(p => p >= 3).length}, longest ${Math.max(...periods)}; home won ${homeWins}; team with the ball first won ${firstWins}`);
    expect(decided).toBeGreaterThan(350);
    expect(count(1)).toBeGreaterThan(decided * 0.5);
    expect(periods.some(p => p >= 3)).toBe(true);
  }, 600_000);

  it('a re-sim from an overtime snapshot plays on under college rules', () => {
    seed(9);
    const league = buildLeague();
    const h = league[64], a = league[66];
    let found = 0;
    for (let i = 0; i < 400 && found < 5; i++) {
      const g = live(h, a);
      const snap = g.quarterSnapshots?.find(s => s.quarter >= 5);
      if (!snap) continue;
      found++;
      expect(snap.state.otPeriod).toBe(snap.quarter - 4);
      const again = simulatePlayByPlay(team(h), team(a), h.dressed, a.dressed, false, false, undefined,
        { state: snap.state, homeBucket: snap.homeBucket, awayBucket: snap.awayBucket, nextEventId: 5000 }, COLLEGE_RULES);
      expect(again.homeScore).not.toBe(again.awayScore);
      expect(again.events.some(e => e.type === 'kickoff' || e.type === 'punt')).toBe(false);
      expect(again.events.every(e => e.quarter >= 5)).toBe(true);
    }
    expect(found).toBeGreaterThan(0);
  }, 600_000);

  it('the rating rules are the quick sim\'s, and the NFL set leaves rosters alone', () => {
    seed(1);
    const [h, a] = buildLeague();
    expect(applyRatingRules(h.dressed, a.dressed, NFL_RULES.live).home).toBe(h.dressed);
    const out = applyRatingRules(h.dressed, a.dressed, COLLEGE_RULES.live);
    expect(out.home).not.toBe(h.dressed);
    expect(out.home.map(p => p.id)).toEqual(h.dressed.map(p => p.id));
    // Same numbers as the quick sim's own set.
    expect(COLLEGE_RULES.live.homeFieldRatingBonus).toBe(COLLEGE_RULES.quickSim.homeFieldRatingBonus);
    expect(COLLEGE_RULES.live.ratingGapScale).toBe(COLLEGE_RULES.quickSim.ratingGapScale);
    expect(COLLEGE_RULES.live.ratingGapPivotShift).toBe(COLLEGE_RULES.quickSim.ratingGapPivotShift);
  });
});

describe('college rules in the Live Coach engine', () => {
  it('a tying field goal as time runs out goes to overtime without a kickoff', () => {
    seed(5);
    const league = buildLeague();
    const h = league[60], a = league[70];
    let reached = 0;
    for (let i = 0; i < 60; i++) {
      // The user trails by three with the ball in close and seconds left: they kick, which ties it and ends regulation.
      const engine = createLiveCoachEngine(team(h), team(a), h.dressed, a.dressed, {
        quarter: 4, timeSecs: 4, possession: 'home', fieldPos: 92, down: 4, yardsToGo: 3, homeScore: 21, awayScore: 24, isGameOver: false,
        twoMinWarningQ2Fired: true, twoMinWarningQ4Fired: true, overtime: false, awaitingXpChoice: false, awaitingKickoffChoice: false,
        homeTimeouts: 0, awayTimeouts: 0,
      }, 'home', false, { defensiveLooks: false }, COLLEGE_RULES);
      const events: PlayEvent[] = [...engine.runOnePlay('field_goal')];
      for (let calls = 0; !engine.isFinished() && calls < 1500; calls++) {
        const s = engine.getState();
        events.push(...engine.runOnePlay(s.awaitingKickoffChoice ? 'regular_kick' as never : undefined));
      }
      expect(engine.isFinished()).toBe(true);
      if (!overtimeOf(events).length) continue;   // the kick missed
      reached++;
      checkOvertime(events, engine.getState().homeScore, engine.getState().awayScore);
    }
    expect(reached).toBeGreaterThan(40);
  });

  // This engine is built for a player calling plays, and left to itself it scores more than the other two: about 30 a
  // team here under NFL rules as well. The band holds that level; it is not a target.
  it('full games with nobody calling plays: every game finishes with a winner', () => {
    seed(20261231);
    const league = buildLeague();
    const kickoff = (): LiveEngineState => ({
      quarter: 1, timeSecs: 900, possession: 'away', fieldPos: 25, down: 1, yardsToGo: 10, homeScore: 0, awayScore: 0, isGameOver: false,
      twoMinWarningQ2Fired: false, twoMinWarningQ4Fired: false, overtime: false, awaitingXpChoice: false, awaitingKickoffChoice: false,
      homeTimeouts: 3, awayTimeouts: 3,
    });
    let pts = 0, hm = 0, n = 0, ties = 0, ot = 0, unfinished = 0;
    for (let week = 1; week <= 4; week++) for (const [h, a] of weekPairs(league, week)) {
      const engine = createLiveCoachEngine(team(h), team(a), h.dressed, a.dressed, kickoff(), 'home', false, { defensiveLooks: false }, COLLEGE_RULES);
      const events: PlayEvent[] = [];
      for (let calls = 0; !engine.isFinished() && calls < 2000; calls++) events.push(...engine.runOnePlay());
      if (!engine.isFinished()) { unfinished++; continue; }
      const s = engine.getState();
      if (overtimeOf(events).length) { ot++; checkOvertime(events, s.homeScore, s.awayScore); }
      pts += s.homeScore + s.awayScore; hm += s.homeScore - s.awayScore; n++;
      if (s.homeScore === s.awayScore) ties++;
    }
    if (process.env.COLLEGE_LIVE_REPORT) console.info(`Live Coach, college rules: ${n} games, ${(pts / 2 / n).toFixed(1)} points per team, home ${(hm / n).toFixed(2)}, overtime ${(100 * ot / n).toFixed(1)}%, ties ${ties}`);
    expect(unfinished).toBe(0);
    expect(ties).toBe(0);
    expect(n).toBeGreaterThan(250);
    expect(pts / 2 / n).toBeGreaterThan(26);
    expect(pts / 2 / n).toBeLessThan(34);
  }, 600_000);

  it('overtime from a tied fourth quarter always produces a winner by the college rules', () => {
    seed(31);
    const league = buildLeague();
    const coach = seededRandom(310);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(coach() * xs.length)];
    const tied = (possession: 'home' | 'away'): LiveEngineState => ({
      quarter: 4, timeSecs: 2, possession, fieldPos: 30, down: 3, yardsToGo: 20, homeScore: 24, awayScore: 24, isGameOver: false,
      twoMinWarningQ2Fired: true, twoMinWarningQ4Fired: true, overtime: false, awaitingXpChoice: false, awaitingKickoffChoice: false,
      homeTimeouts: 0, awayTimeouts: 0,
    });
    const periods: number[] = [];
    let userTwoPointCalls = 0;
    for (let i = 0; i < 300; i++) {
      const h = league[60 + (i % 10)], a = league[70 + (i % 10)];
      const userSide = i % 2 ? 'home' : 'away';
      const engine = createLiveCoachEngine(team(h), team(a), h.dressed, a.dressed, tied(i % 3 ? 'home' : 'away'), userSide, false,
        { callDefense: i % 3 === 0, defensiveLooks: true, opponentDefScheme: null }, COLLEGE_RULES);
      const events: PlayEvent[] = [];
      let calls = 0;
      while (!engine.isFinished() && calls < 1500) {
        calls++;
        const s = engine.getState();
        let call: Parameters<typeof engine.runOnePlay>[0];
        if (s.awaitingKickoffChoice) call = 'regular_kick' as never;
        else if (s.awaitingXpChoice) call = (coach() < 0.2 ? 'two_point' : 'extra_point') as never;
        else if (s.awaitingTwoPointCall) { call = pick(['run', 'pass_short'] as const); if (s.overtime) userTwoPointCalls++; }
        else if (s.possession === userSide && !s.cpuTwoPointTry) {
          if (s.down === 4) call = s.overtime ? (coach() < 0.5 ? 'field_goal' : pick(LOOK_PLAYS)) : 'punt';
          else call = pick(LOOK_PLAYS);
        }
        const defCall = !call && s.offSet ? pick(DEFENSIVE_LOOKS) : undefined;
        events.push(...engine.runOnePlay(call, defCall));
      }
      expect(engine.isFinished(), `game ${i} did not finish`).toBe(true);
      const s = engine.getState();
      const ot = overtimeOf(events);
      if (!ot.length) continue;
      expect(s.untimed).toBe(true);
      periods.push(checkOvertime(events, s.homeScore, s.awayScore).periods);
      expect(events[events.length - 1].type).toBe('final');
    }
    const count = (k: number) => periods.filter(p => p === k).length;
    if (process.env.COLLEGE_LIVE_REPORT) console.info(`Live Coach overtime games ${periods.length}: one period ${count(1)}, two ${count(2)}, three or more ${periods.filter(p => p >= 3).length}, longest ${Math.max(...periods)}; user two-point calls in overtime ${userTwoPointCalls}`);
    expect(periods.length).toBeGreaterThan(250);
    expect(periods.some(p => p >= 3)).toBe(true);
    expect(userTwoPointCalls).toBeGreaterThan(0);
  }, 600_000);
});
