/**
 * Watch-live (precomputed) engine: a Hail Mary on the last play of a half.
 *
 * A player asked for Hail Mary throws (in-game feedback, Dec 2026). With a few seconds left in the second or fourth
 * quarter and the ball 30 to 60 yards out, the offense heaves it to the end zone (lateGame.ts): rarely caught, sometimes
 * picked, and always the half's last snap.
 */

import { describe, it, expect } from 'vitest';
import { simulatePlayByPlay, deriveScoringPlaysFromEvents } from '@/lib/engine/playByPlay';
import { toSimPlay } from '@/lib/engine/liveSim3d';
import { generateRoster } from '@/lib/engine/playerGen';
import { hailMaryOdds, isHailMarySituation, HAIL_MARY_MAX_SECS } from '@bs/sport-football/sim/lateGame';
import type { Team } from '@/types';

const team = (id: string) => ({ id, abbreviation: id.toUpperCase(), city: id, name: id, depthChart: {} }) as unknown as Team;
const secs = (t: string) => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };

describe('Hail Mary situation', () => {
  const at = (o: Partial<Parameters<typeof isHailMarySituation>[0]>) =>
    isHailMarySituation({ quarter: 2, timeSecs: 5, scoreDiff: 0, fieldPos: 50, ...o });

  it('only on the last play of the second or fourth quarter', () => {
    expect(at({})).toBe(true);
    expect(at({ timeSecs: HAIL_MARY_MAX_SECS + 1 })).toBe(false);
    expect(at({ timeSecs: 0 })).toBe(false);
    expect(at({ quarter: 1 })).toBe(false);
    expect(at({ quarter: 3 })).toBe(false);
    expect(at({ quarter: 4, overtime: true, scoreDiff: -3 })).toBe(false);
  });

  it('only from 30 to 60 yards out', () => {
    expect(at({ fieldPos: 71 })).toBe(false);   // 29 out: an ordinary throw to the end zone
    expect(at({ fieldPos: 70 })).toBe(true);
    expect(at({ fieldPos: 40 })).toBe(true);
    expect(at({ fieldPos: 39 })).toBe(false);   // 61 out: it can't get there
  });

  it('at the end of the game, only when a touchdown ties or wins it', () => {
    expect(at({ quarter: 4, scoreDiff: -1 })).toBe(true);
    expect(at({ quarter: 4, scoreDiff: -8 })).toBe(true);
    expect(at({ quarter: 4, scoreDiff: -9 })).toBe(false);
    expect(at({ quarter: 4, scoreDiff: 0 })).toBe(false);
    expect(at({ quarter: 4, scoreDiff: 3 })).toBe(false);
  });

  it('is rarely caught', () => {
    for (const throwing of [40, 70, 99]) for (const toGoal of [30, 45, 60]) {
      const o = hailMaryOdds(throwing, toGoal);
      expect(o.touchdown).toBeGreaterThanOrEqual(0.03);
      expect(o.touchdown).toBeLessThanOrEqual(0.09);
      expect(o.touchdown + o.interception).toBeLessThan(0.25);
    }
    expect(hailMaryOdds(95, 35).touchdown).toBeGreaterThan(hailMaryOdds(60, 58).touchdown);
  });
});

describe('Hail Mary in a simulated game', () => {
  it('is the last snap of its half, and its points and stats add up', () => {
    const home = generateRoster('h', 74), away = generateRoster('a', 74);
    const seen = { thrown: 0, td: 0, int: 0, inc: 0, games: 0, simKinds: new Set<string>() };
    for (let g = 0; g < 3000 && (seen.td < 3 || seen.int < 5 || seen.inc < 40); g++) {
      const r = simulatePlayByPlay(team('h'), team('a'), home, away);
      seen.games++;
      r.events.forEach((e, i) => {
        if (!/hail mary/i.test(e.description)) return;
        seen.thrown++;
        expect([2, 4]).toContain(e.quarter);
        expect(secs(e.timeStr)).toBeGreaterThan(0);
        expect(secs(e.timeStr)).toBeLessThanOrEqual(HAIL_MARY_MAX_SECS);
        const toGoal = 100 - e.fieldPos;
        expect(toGoal).toBeGreaterThanOrEqual(30);
        expect(toGoal).toBeLessThanOrEqual(60);
        expect(['touchdown', 'interception', 'pass_incomplete']).toContain(e.type);
        // No snap from scrimmage follows it in that half: only the try, kickoffs and the end of the period.
        for (const next of r.events.slice(i + 1)) {
          if (next.type === 'quarter_end') break;
          expect(['extra_point', 'kickoff'], `after a Hail Mary: ${next.description}`).toContain(next.type);
        }
        const sim = toSimPlay(e, { home, away }, r.events[i + 1] ?? null);
        expect(sim, 'the 3D sim can picture it').not.toBeNull();
        seen.simKinds.add(`${e.type}:${sim!.res.kind}:${'depth' in sim!.res ? sim!.res.depth : ''}`);
        if (e.type === 'touchdown') {
          seen.td++;
          expect(e.yardsGained).toBe(toGoal);
          expect(e.isScoring).toBe(true);
        } else if (e.type === 'interception') {
          seen.int++;
          expect(e.returnFrom).toBeDefined();
        } else {
          seen.inc++;
          expect(e.description).toMatch(/Incomplete|incomplete/);
        }
      });
      // the scoring summary still itemizes exactly the points on the board
      const plays = deriveScoringPlaysFromEvents(r.events, 'h', 'a');
      expect(plays.filter(p => p.teamId === 'h').reduce((s, p) => s + p.points, 0)).toBe(r.homeScore);
      expect(plays.filter(p => p.teamId === 'a').reduce((s, p) => s + p.points, 0)).toBe(r.awayScore);
    }
    expect(seen.td, `touchdowns in ${seen.games} games`).toBeGreaterThanOrEqual(3);
    expect(seen.int).toBeGreaterThanOrEqual(5);
    expect(seen.inc).toBeGreaterThanOrEqual(40);
    // rare: well under one a game, and mostly incomplete
    expect(seen.thrown / seen.games).toBeLessThan(0.6);
    expect(seen.td / seen.thrown).toBeLessThan(0.2);
  }, 120_000);
});
