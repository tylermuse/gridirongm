/**
 * Ask the Booth (boothAdvice.ts): Marcus and Tony advise the user's Live Coach call.
 *
 * What must hold: each host recommends a call the menu is actually showing, the advice reacts to the clock, score,
 * field and the defense's look the way a coach would expect, Tony leans more aggressive than Marcus, the advice is
 * stable for one snap (same seed, same words), and "who was right" is judged sensibly.
 */

import { describe, it, expect } from 'vitest';
import {
  boothAdvice, cpuPlayOdds, judgeFollow,
  type BoothSituation, type BoothMode, type BoothFollow, type JudgedEvent,
} from '@/lib/engine/boothAdvice';
import { DEFENSIVE_LOOKS, OFFENSIVE_SETS, LOOK_TABLE } from '@/lib/engine/defensiveLooks';

const base: BoothSituation = { quarter: 2, timeSecs: 600, down: 1, yardsToGo: 10, fieldPos: 35, userLead: 0, timeoutsLeft: 3 };
const offense = (o: Partial<Extract<BoothMode, { kind: 'offense' }>> = {}): BoothMode =>
  ({ kind: 'offense', look: null, isFourthDown: false, fgInRange: false, fgYards: 60, canKneel: false, ...o });
const PLAYS = ['run', 'pass_short', 'pass_deep', 'qb_run', 'screen', 'play_action'];

describe('Ask the Booth: offense', () => {
  it('recommends only scrimmage plays on a normal down, with a line from each host', () => {
    for (const down of [1, 2, 3]) for (const ytg of [1, 4, 8, 14]) for (const look of [null, ...DEFENSIVE_LOOKS]) {
      const a = boothAdvice({ ...base, down, yardsToGo: ytg }, offense({ look }), 7);
      expect(PLAYS).toContain(a.marcus.call);
      expect(PLAYS).toContain(a.tony.call);
      expect(a.marcus.line.length).toBeGreaterThan(10);
      expect(a.tony.line.length).toBeGreaterThan(10);
    }
  });

  it('Marcus takes the call that beats the look when the situation is neutral', () => {
    for (const look of DEFENSIVE_LOOKS) {
      const a = boothAdvice({ ...base, down: 2, yardsToGo: 6 }, offense({ look }), 1);
      expect(LOOK_TABLE[a.marcus.call as keyof typeof LOOK_TABLE][look].edge).toBeGreaterThanOrEqual(0);
    }
  });

  it('runs on short yardage against a light box, throws on 3rd and long', () => {
    expect(boothAdvice({ ...base, down: 3, yardsToGo: 1 }, offense({ look: 'two_high' })).marcus.call).toBe('run');
    expect(['pass_short', 'pass_deep', 'screen']).toContain(boothAdvice({ ...base, down: 3, yardsToGo: 11 }, offense({ look: 'soft_zone' })).marcus.call);
  });

  it('does not run the ball in a two-minute drill when trailing, and does when protecting a lead', () => {
    const drill = boothAdvice({ ...base, quarter: 4, timeSecs: 90, userLead: -4, timeoutsLeft: 0, down: 2, yardsToGo: 8 }, offense());
    expect(drill.marcus.call).not.toBe('run');
    const close = boothAdvice({ ...base, quarter: 4, timeSecs: 240, userLead: 6, down: 2, yardsToGo: 7 }, offense());
    expect(close.marcus.call).toBe('run');
  });

  it('Tony calls the deep shot more often than Marcus', () => {
    let marcusDeep = 0, tonyDeep = 0;
    for (const down of [1, 2, 3]) for (const ytg of [3, 7, 10, 15]) for (const fp of [20, 45, 70]) for (const look of DEFENSIVE_LOOKS) {
      const a = boothAdvice({ ...base, down, yardsToGo: ytg, fieldPos: fp }, offense({ look }));
      if (a.marcus.call === 'pass_deep') marcusDeep++;
      if (a.tony.call === 'pass_deep') tonyDeep++;
    }
    expect(tonyDeep).toBeGreaterThan(marcusDeep);
  });

  it('kneels when a lead and the clock let the offense run it out', () => {
    const a = boothAdvice({ ...base, quarter: 4, timeSecs: 70, userLead: 3, down: 1 }, offense({ canKneel: true }));
    expect(a.marcus.call).toBe('kneel');
    expect(a.agree).toBe(true);
  });

  it('kicks the field goal at the end of the half', () => {
    const a = boothAdvice({ ...base, quarter: 2, timeSecs: 4, fieldPos: 75, down: 2 }, offense({ fgInRange: true, fgYards: 42 }));
    expect(a.marcus.call).toBe('field_goal');
  });

  it('is stable for a snap: same seed, same words', () => {
    const s = { ...base, down: 3, yardsToGo: 7 };
    expect(boothAdvice(s, offense({ look: 'blitz' }), 42)).toEqual(boothAdvice(s, offense({ look: 'blitz' }), 42));
  });
});

describe('Ask the Booth: fourth down', () => {
  const fourth = (o: Partial<BoothSituation>, m: Partial<Extract<BoothMode, { kind: 'offense' }>> = {}) =>
    boothAdvice({ ...base, down: 4, ...o }, offense({ isFourthDown: true, ...m }));

  it('punts deep in his own end on 4th and long', () => {
    const a = fourth({ yardsToGo: 9, fieldPos: 22 });
    expect(a.marcus.call).toBe('punt');
    expect(a.tony.call).toBe('punt');
  });

  it('kicks a short field goal on 4th and long, Tony goes for 4th and 3 at midfield', () => {
    expect(fourth({ yardsToGo: 8, fieldPos: 75 }, { fgInRange: true, fgYards: 42 }).marcus.call).toBe('field_goal');
    const mid = fourth({ yardsToGo: 3, fieldPos: 50 });
    expect(mid.marcus.call).toBe('punt');
    expect(PLAYS).toContain(mid.tony.call);
    expect(mid.tony.label).toMatch(/^Go for it: /);
  });

  it('goes for it when trailing late and a field goal does not help', () => {
    const a = fourth({ quarter: 4, timeSecs: 150, userLead: -7, yardsToGo: 6, fieldPos: 40 });
    expect(PLAYS).toContain(a.marcus.call);
  });
});

describe('Ask the Booth: tries and kickoffs', () => {
  it('Marcus follows the two-point chart late and kicks early', () => {
    expect(boothAdvice({ ...base, quarter: 4, userLead: -2 }, { kind: 'xp' }).marcus.call).toBe('two_point');
    expect(boothAdvice({ ...base, quarter: 1, userLead: -2 }, { kind: 'xp' }).marcus.call).toBe('extra_point');
    expect(boothAdvice({ ...base, quarter: 4, userLead: 3 }, { kind: 'xp' }).marcus.call).toBe('extra_point');
  });

  it('onside only when it has to be (Marcus), sooner for Tony', () => {
    expect(boothAdvice({ ...base, quarter: 4, timeSecs: 100, userLead: -8 }, { kind: 'kickoff' }).marcus.call).toBe('onside_kick');
    const four = boothAdvice({ ...base, quarter: 4, timeSecs: 300, userLead: -8 }, { kind: 'kickoff' });
    expect(four.marcus.call).toBe('regular_kick');
    expect(four.tony.call).toBe('onside_kick');
    expect(boothAdvice({ ...base, quarter: 1, userLead: 7 }, { kind: 'kickoff' }).tony.call).toBe('regular_kick');
  });
});

describe('Ask the Booth: defense', () => {
  it('reads the set: heavy means run, max protect means a shot', () => {
    const heavy = cpuPlayOdds(base, 'heavy');
    expect(heavy.run).toBeGreaterThan(0.6);
    const max = cpuPlayOdds({ ...base, down: 3, yardsToGo: 9 }, 'max_protect');
    expect(max.pass_deep).toBeGreaterThan(0.5);
  });

  it('recommends a look for every set, and stacks the box against heavy on short yardage', () => {
    for (const set of OFFENSIVE_SETS) {
      const a = boothAdvice(base, { kind: 'defense', offSet: set });
      expect(DEFENSIVE_LOOKS).toContain(a.marcus.call);
      expect(DEFENSIVE_LOOKS).toContain(a.tony.call);
    }
    expect(boothAdvice({ ...base, down: 3, yardsToGo: 1 }, { kind: 'defense', offSet: 'heavy' }).marcus.call).toBe('stacked_box');
  });

  it('Tony blitzes more than Marcus', () => {
    let m = 0, t = 0;
    for (const set of OFFENSIVE_SETS) for (const down of [1, 2, 3]) for (const ytg of [2, 6, 10]) {
      const a = boothAdvice({ ...base, down, yardsToGo: ytg }, { kind: 'defense', offSet: set });
      if (a.marcus.call === 'blitz') m++;
      if (a.tony.call === 'blitz') t++;
    }
    expect(t).toBeGreaterThan(m);
  });

  it('keeps everything in front when the CPU needs a touchdown late', () => {
    const a = boothAdvice({ ...base, quarter: 4, timeSecs: 60, userLead: 5, down: 1 }, { kind: 'defense', offSet: 'spread' });
    expect(['soft_zone', 'two_high']).toContain(a.marcus.call);
  });
});

describe('Ask the Booth: who was right', () => {
  const ev = (o: Partial<JudgedEvent>): JudgedEvent => ({ type: 'run', yardsGained: 0, isScoring: false, possession: 'home', ...o });
  const follow = (o: Partial<BoothFollow>): BoothFollow => ({ host: 'marcus', side: 'offense', call: 'run', down: 1, yardsToGo: 10, fromIdx: 0, ...o });

  it('offense: a successful play, a touchdown, or a turnover', () => {
    expect(judgeFollow(follow({}), [ev({ yardsGained: 4 })], 'home')).toBe(true);
    expect(judgeFollow(follow({}), [ev({ yardsGained: 3 })], 'home')).toBe(false);
    expect(judgeFollow(follow({ down: 3, yardsToGo: 5 }), [ev({ type: 'pass_complete', yardsGained: 4 })], 'home')).toBe(false);
    expect(judgeFollow(follow({ down: 3, yardsToGo: 5 }), [ev({ type: 'pass_complete', yardsGained: 30, isScoring: true })], 'home')).toBe(true);
    expect(judgeFollow(follow({ call: 'pass_deep' }), [ev({ type: 'interception' })], 'home')).toBe(false);
  });

  it('defense: a stop or a takeaway', () => {
    const d = follow({ side: 'defense', call: 'blitz', down: 2, yardsToGo: 10 });
    expect(judgeFollow(d, [ev({ possession: 'away', type: 'sack', yardsGained: -7 })], 'home')).toBe(true);
    expect(judgeFollow(d, [ev({ possession: 'away', yardsGained: 12 })], 'home')).toBe(false);
    expect(judgeFollow(d, [ev({ possession: 'away', type: 'interception' })], 'home')).toBe(true);
  });

  it('kicks: makes and onside recoveries count; punts and tries are not judged', () => {
    expect(judgeFollow(follow({ call: 'field_goal' }), [ev({ type: 'field_goal_good', isScoring: true })], 'home')).toBe(true);
    expect(judgeFollow(follow({ call: 'onside_kick' }), [ev({ type: 'kickoff', description: '🏈 ONSIDE KICK — RECOVERED!' })], 'home')).toBe(true);
    expect(judgeFollow(follow({ call: 'onside_kick' }), [ev({ type: 'kickoff', description: 'not recovered' })], 'home')).toBe(false);
    expect(judgeFollow(follow({ call: 'punt' }), [ev({ type: 'punt' })], 'home')).toBeNull();
    expect(judgeFollow(follow({}), [], 'home')).toBeNull();
  });
});
