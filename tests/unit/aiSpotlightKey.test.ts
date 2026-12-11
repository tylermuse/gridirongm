import { describe, it, expect } from 'vitest';
import { aiSpotlightCacheKey, userPlayoffState } from '@/lib/engine/aiSpotlight';
import type { PlayoffMatchup, Team } from '@/types';

const team = { id: 'DAL', record: { wins: 13, losses: 4 } } as unknown as Team;
const m = (id: string, h: string | null, a: string | null, w?: string): PlayoffMatchup =>
  ({ id, homeTeamId: h, awayTeamId: a, winnerId: w ?? null } as unknown as PlayoffMatchup);

describe('AI Spotlight prefetch + dashboard share one key', () => {
  it('is not ready while the next round is unpopulated', () => {
    const bracket = [m('wc1', 'DAL', 'NYG', 'DAL'), m('div1', null, null)];
    expect(userPlayoffState('playoffs', bracket, 'DAL').bracketReady).toBe(false);
  });

  it('changes key per playoff round and opponent', () => {
    const r1 = [m('wc1', 'DAL', 'NYG'), m('div1', null, null)];
    const r2 = [m('wc1', 'DAL', 'NYG', 'DAL'), m('div1', 'DAL', 'SF')];
    const k = (b: PlayoffMatchup[]) => aiSpotlightCacheKey({
      team, season: 2026, week: 18, phase: 'playoffs', narrative: 'playoffsStart',
      playoffBracket: b, nextOpponentId: userPlayoffState('playoffs', b, 'DAL').nextOpponentId,
    });
    expect(k(r1)).not.toBe(k(r2));
    expect(k(r2)).toContain('-noSF');
  });

  it('is stable for regular-season moments', () => {
    const opts = { team, season: 2026, week: 12, phase: 'regular', narrative: 'tradeDeadline' as const };
    expect(aiSpotlightCacheKey(opts)).toBe(aiSpotlightCacheKey({ ...opts }));
  });
});
