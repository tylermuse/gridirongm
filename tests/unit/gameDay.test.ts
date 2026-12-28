import { describe, expect, it } from 'vitest';
import type { Player, Team } from '@/types';
import { fitPoints, gameDayEffect, gameDayRoster, gameDaySummary, moralePoints, withGameDayRatings } from '@/lib/engine/gameDay';
import { calculateSchemeFit } from '@/lib/engine/coaching';

function player(over: Partial<Player> = {}): Player {
  return {
    id: 'p', position: 'K', mood: 70, teamId: 't',
    ratings: { overall: 80, speed: 70, strength: 70, agility: 70, awareness: 70, stamina: 70, throwing: 70, catching: 70, carrying: 70, blocking: 70, tackling: 70, coverage: 70, passRush: 70, kicking: 98 },
    ...over,
  } as unknown as Player;
}
const team = { id: 't', coaches: [] } as unknown as Team;

describe('game-day ratings', () => {
  it('maps mood to rating points', () => {
    expect(moralePoints(90)).toBe(1);
    expect(moralePoints(85)).toBe(1);
    expect(moralePoints(60)).toBe(0);
    expect(moralePoints(39)).toBe(-2);
    expect(moralePoints(10)).toBe(-4);
    expect(moralePoints(undefined)).toBe(0);
  });

  it('matches the scheme-fit numbers the player card shows', () => {
    expect(fitPoints('great')).toBe(2);
    expect(fitPoints('neutral')).toBe(0);
    expect(fitPoints('poor')).toBe(-1);
  });

  it('leaves a content, neutral-fit player untouched (same object)', () => {
    const p = player();
    expect(withGameDayRatings(p, team)).toBe(p);
  });

  it('shifts every rating for an unhappy player without touching the original', () => {
    const p = player({ mood: 20 });
    const g = withGameDayRatings(p, team);
    expect(g.ratings.overall).toBe(76);
    expect(g.ratings.speed).toBe(66);
    expect(g.ratings.kicking).toBe(94);
    expect(p.ratings.overall).toBe(80);
  });

  it('caps ratings at 99', () => {
    expect(withGameDayRatings(player({ mood: 95 }), team).ratings.kicking).toBe(99);
  });

  it('combines fit and morale, and uses the real scheme-fit call', () => {
    const p = player({ mood: 30 });
    const e = gameDayEffect(p, team);
    expect(e.fit).toBe(calculateSchemeFit(p, team));
    expect(e.total).toBe(e.fitPoints + e.moralePoints);
    expect(gameDaySummary({ fit: 'great', fitPoints: 2, moralePoints: -2, total: 0 })).toBe('+2 scheme fit, -2 morale');
    expect(gameDaySummary({ fit: 'neutral', fitPoints: 0, moralePoints: 0, total: 0 })).toBe('');
  });

  it('maps a whole roster', () => {
    const r = gameDayRoster(team, [player({ id: 'a', mood: 20 }), player({ id: 'b' })]);
    expect(r.map(p => p.ratings.overall)).toEqual([76, 80]);
  });
});
