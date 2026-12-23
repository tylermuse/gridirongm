import { describe, expect, it } from 'vitest';
import type { BasketballStats } from '@bs/sport-basketball';
import {
  buildGameOverSummary, flowFacts, gameScore, overtimeLabel, performerLine, pickTeamStat, pickTopPerformer,
  type GameOverInput,
} from '../../apps/bs-basketball/src/lib/live/gameOver';

type Line = Partial<BasketballStats>;

const line = (points: number, totalRebounds: number, assists: number, extra: Line = {}): Line => ({
  minutes: 34, points, totalRebounds, assists,
  fieldGoalsMade: Math.round(points * 0.4), fieldGoalsAttempted: Math.round(points * 0.8),
  ...extra,
});

const home = { id: 'DEN', abbreviation: 'DEN', playerIds: ['jokic', 'murray', 'bench'] };
const away = { id: 'LAL', abbreviation: 'LAL', playerIds: ['doncic', 'reaves'] };
const players = {
  jokic: { firstName: 'Nikola', lastName: 'Jokic' },
  murray: { firstName: 'Jamal', lastName: 'Murray' },
  bench: { firstName: 'Deep', lastName: 'Bench' },
  doncic: { firstName: 'Luka', lastName: 'Doncic' },
  reaves: { firstName: 'Austin', lastName: 'Reaves' },
};
const boxScores: Record<string, Line> = {
  jokic: line(31, 14, 9),
  murray: line(24, 3, 6),
  bench: { minutes: 0, points: 0 },
  doncic: line(33, 6, 5, { turnovers: 7, fieldGoalsAttempted: 31 }),
  reaves: line(18, 4, 4),
};

function input(over: Partial<GameOverInput> = {}): GameOverInput {
  return { home, away, finalScore: { home: 128, away: 121 }, lastPeriod: 4, userTeamId: 'DEN', boxScores, players, ...over };
}

describe('BS Hoops game-over card content', () => {
  it('user win: Victory, the score, the winner and the margin', () => {
    const s = buildGameOverSummary(input());
    expect(s.kind).toBe('win');
    expect(s.word).toBe('Victory');
    expect(s.headline).toBe('Victory');
    expect(s.overtime).toBeNull();
    expect(s.score).toEqual({ home: 128, away: 121 });
    expect(s.winner).toBe('home');
    expect(s.userSide).toBe('home');
    expect(s.margin).toBe(7);
  });

  it('user loss: Defeat, from either bench', () => {
    const s = buildGameOverSummary(input({ userTeamId: 'LAL' }));
    expect(s.kind).toBe('loss');
    expect(s.headline).toBe('Defeat');
    expect(s.userSide).toBe('away');
    // the user is the home team and the road team won
    const t = buildGameOverSummary(input({ finalScore: { home: 101, away: 110 } }));
    expect(t.kind).toBe('loss');
    expect(t.winner).toBe('away');
  });

  it('notes overtime the way the viewer header does', () => {
    expect(overtimeLabel(4)).toBeNull();
    expect(overtimeLabel(5)).toBe('OT');
    expect(overtimeLabel(7)).toBe('3OT');
    expect(buildGameOverSummary(input({ lastPeriod: 5 })).headline).toBe('Victory in OT');
    expect(buildGameOverSummary(input({ lastPeriod: 6, userTeamId: 'LAL' })).headline).toBe('Defeat in 2OT');
    expect(buildGameOverSummary(input({ lastPeriod: 5, userTeamId: 'BOS' })).headline).toBe('Final/OT');
  });

  it('neutral game: Final, no Victory or Defeat', () => {
    for (const userTeamId of ['BOS', null]) {
      const s = buildGameOverSummary(input({ userTeamId }));
      expect(s.kind).toBe('neutral');
      expect(s.word).toBe('Final');
      expect(s.headline).toBe('Final');
      expect(s.userSide).toBeNull();
      expect(s.winner).toBe('home');
    }
  });

  it('a level score is never called a win or a loss', () => {
    const s = buildGameOverSummary(input({ finalScore: { home: 100, away: 100 } }));
    expect(s.kind).toBe('neutral');
    expect(s.winner).toBeNull();
    expect(s.stat).toBeNull();
  });

  it('picks the top performer from the box score by game score, not raw points', () => {
    // Doncic outscored Jokic 33 to 31, on 31 shots with 7 turnovers
    expect(gameScore(boxScores.jokic)).toBeGreaterThan(gameScore(boxScores.doncic));
    const s = buildGameOverSummary(input());
    expect(s.topPerformer).toEqual({ playerId: 'jokic', name: 'N. Jokic', side: 'home', teamAbbr: 'DEN', line: '31 PTS, 14 REB, 9 AST' });
  });

  it('the top performer can come from the losing team, and a tie goes to the winner', () => {
    const big = { ...boxScores, doncic: line(52, 12, 11) };
    expect(buildGameOverSummary(input({ boxScores: big })).topPerformer?.name).toBe('L. Doncic');
    const same = { jokic: line(30, 10, 8), doncic: line(30, 10, 8) };
    expect(pickTopPerformer({ home, away, boxScores: same, players }, 'away')?.playerId).toBe('doncic');
    expect(pickTopPerformer({ home, away, boxScores: same, players }, 'home')?.playerId).toBe('jokic');
  });

  it('skips players who did not play or are not in the league, and copes with an empty box score', () => {
    const s = buildGameOverSummary(input({ boxScores: { bench: { minutes: 0, points: 0 }, ghost: line(60, 20, 20) } }));
    expect(s.topPerformer).toBeNull();
    expect(buildGameOverSummary(input({ boxScores: {} })).topPerformer).toBeNull();
  });

  it('writes the stat line the way the card shows it', () => {
    expect(performerLine({ points: 31, totalRebounds: 14, assists: 9 })).toBe('31 PTS, 14 REB, 9 AST');
    expect(performerLine({ points: 12 })).toBe('12 PTS');
    expect(performerLine({ points: 20, offensiveRebounds: 2, defensiveRebounds: 5, assists: 1, steals: 4, blocks: 3 })).toBe('20 PTS, 7 REB, 1 AST, 4 STL, 3 BLK');
  });

  it('reads the largest lead, the deficit and lead changes from the running score', () => {
    const flow = [{ home: 2, away: 0 }, { home: 2, away: 3 }, { home: 2, away: 14 }, { home: 20, away: 14 }, { home: 20, away: 20 }, { home: 30, away: 25 }];
    expect(flowFacts(flow, 'home')).toEqual({ maxLead: 6, maxDeficit: 12, leadChanges: 2 });
    expect(flowFacts(flow, 'away')).toEqual({ maxLead: 12, maxDeficit: 6, leadChanges: 2 });
  });

  it('the one stat: a comeback first, then a see-saw game, then the largest lead', () => {
    const comeback = [{ home: 0, away: 15 }, { home: 40, away: 38 }, { home: 128, away: 121 }];
    expect(buildGameOverSummary(input({ flow: comeback })).stat).toEqual({ label: 'Comeback', value: 'DEN trailed by 15' });

    const seesaw: { home: number; away: number }[] = [];
    for (let i = 0; i < 12; i++) seesaw.push(i % 2 ? { home: i * 2 + 1, away: i * 2 } : { home: i * 2, away: i * 2 + 1 });
    seesaw.push({ home: 128, away: 121 });
    expect(buildGameOverSummary(input({ flow: seesaw })).stat).toEqual({ label: 'Lead changes', value: '11' });

    const wire = [{ home: 10, away: 4 }, { home: 60, away: 42 }, { home: 128, away: 121 }];
    expect(buildGameOverSummary(input({ flow: wire })).stat).toEqual({ label: 'Largest lead', value: 'DEN by 18' });
    // told from the winner's side when the user lost
    expect(buildGameOverSummary(input({ flow: wire, userTeamId: 'LAL' })).stat).toEqual({ label: 'Largest lead', value: 'DEN by 18' });
  });

  it('falls back to a team stat from the box score when there is no running score', () => {
    const box: Record<string, Line> = {
      jokic: { minutes: 36, points: 30, fieldGoalsMade: 10, fieldGoalsAttempted: 20, totalRebounds: 30, turnovers: 5, threePointsMade: 2 },
      murray: { minutes: 36, points: 20, fieldGoalsMade: 10, fieldGoalsAttempted: 20, totalRebounds: 25, turnovers: 5, threePointsMade: 3 },
      doncic: { minutes: 36, points: 30, fieldGoalsMade: 10, fieldGoalsAttempted: 20, totalRebounds: 15, turnovers: 6, threePointsMade: 3 },
      reaves: { minutes: 36, points: 20, fieldGoalsMade: 9, fieldGoalsAttempted: 20, totalRebounds: 15, turnovers: 5, threePointsMade: 2 },
    };
    expect(pickTeamStat({ home, away, boxScores: box }, 'home')).toEqual({ label: 'Rebounds', value: 'DEN 55, LAL 30' });
    expect(buildGameOverSummary(input({ boxScores: box })).stat?.label).toBe('Rebounds');
    expect(buildGameOverSummary(input({ boxScores: box, flow: [] })).stat?.label).toBe('Rebounds');
    // nothing to compare: no stat rather than a made-up one
    expect(pickTeamStat({ home, away, boxScores: {} }, 'home')).toBeNull();
  });
});
