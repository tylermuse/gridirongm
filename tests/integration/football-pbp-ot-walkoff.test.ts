/**
 * Watch-live (precomputed) engine: overtime ends ON the score that wins it.
 *
 * Overtime in this engine is sudden death ("First score wins"). It used to run the whole scoring sequence anyway: the
 * winning touchdown was followed by an extra point and then a kickoff to a team that had already lost, and a winning
 * field goal by a kickoff (Tyler 12/2: "Philadelphia scored but then still kicked the extra point and lined up for the
 * kickoff when they had already won"). The last play of an overtime game is now the score itself.
 */

import { describe, it, expect } from 'vitest';
import { simulatePlayByPlay, deriveScoringPlaysFromEvents, type PlayEvent } from '@/lib/engine/playByPlay';
import { toSimPlay } from '@/lib/engine/liveSim3d';
import { generateRoster } from '@/lib/engine/playerGen';
import type { Team } from '@/types';

const team = (id: string) => ({ id, abbreviation: id.toUpperCase(), city: id, name: id, depthChart: {} }) as unknown as Team;
const isReturnTd = (e: PlayEvent) => !!e.isScoring && e.returnTo === 100;

describe('watch-live overtime ends on the winning score', () => {
  it('no extra point and no kickoff after the score that decides overtime', () => {
    const home = generateRoster('h', 74), away = generateRoster('a', 74);
    const seen = { ot: 0, td: 0, fg: 0, ret: 0, tie: 0 };
    for (let g = 0; g < 4000 && (seen.td < 25 || seen.fg < 25); g++) {
      const isPlayoff = g % 4 === 0;
      const r = simulatePlayByPlay(team('h'), team('a'), home, away, isPlayoff);
      const start = r.events.findIndex(e => e.type === 'overtime');
      if (start < 0) continue;
      seen.ot++;
      const ot = r.events.slice(start);
      const last = ot[ot.length - 1];
      expect(last.type).toBe('final');
      expect([last.homeScore, last.awayScore]).toEqual([r.homeScore, r.awayScore]);
      // the points on the board are exactly the ones the scoring summary itemizes
      const plays = deriveScoringPlaysFromEvents(r.events, 'h', 'a');
      expect(plays.filter(p => p.teamId === 'h').reduce((s, p) => s + p.points, 0)).toBe(r.homeScore);
      expect(plays.filter(p => p.teamId === 'a').reduce((s, p) => s + p.points, 0)).toBe(r.awayScore);

      if (r.homeScore === r.awayScore) {
        expect(isPlayoff, 'a playoff game cannot end tied').toBe(false);
        seen.tie++;
        continue;
      }
      // Sudden death: the try is never attempted, and the only kickoffs are the ones that open a period.
      expect(ot.some(e => e.type === 'extra_point'), 'an extra point in sudden death').toBe(false);
      ot.forEach((e, i) => {
        if (e.type === 'kickoff') expect(ot[i - 1].type, `kickoff after: ${ot[i - 1].description}`).toBe('overtime');
      });
      const winner = r.homeScore > r.awayScore ? 'home' : 'away';
      const margin = Math.abs(r.homeScore - r.awayScore);
      const decider = ot[ot.length - 2];
      if (isReturnTd(decider)) {
        seen.ret++;
        expect(decider.possession).not.toBe(winner);   // a return scores for the team that did not have the ball
        expect(margin).toBe(6);
      } else if (decider.type === 'touchdown') {
        seen.td++;
        expect(decider.possession).toBe(winner);
        expect(margin).toBe(6);                         // six and no try
        expect([decider.homeScore, decider.awayScore]).toEqual([r.homeScore, r.awayScore]);   // the winning play shows the final score
        // the 3D sim pictures it from the score before the snap: tied
        const sim = toSimPlay(decider, undefined, last);
        expect(sim?.pre.homeScore).toBe(sim?.pre.awayScore);
      } else {
        seen.fg++;
        expect(decider.type, decider.description).toBe('field_goal_good');
        expect(decider.possession).toBe(winner);
        expect(margin).toBe(3);
      }
    }
    expect(seen.td).toBeGreaterThanOrEqual(25);
    expect(seen.fg).toBeGreaterThanOrEqual(25);
  });
});
