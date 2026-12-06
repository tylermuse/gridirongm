// GM call browser state (spec §5.4): the one-time AI notice and the
// per-team cool-off after a hang-up, both outside the save.
import { describe, it, expect } from 'vitest';
import { gameWeekKey, hasSeenCallNotice, isTeamCoolingOff, markCallNoticeSeen, markTeamHungUp } from '@/lib/gmCall/callLocal';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
}

describe('GM call local state', () => {
  it('shows the AI notice until the first call', () => {
    const s = memStore();
    expect(hasSeenCallNotice(s)).toBe(false);
    markCallNoticeSeen(s);
    expect(hasSeenCallNotice(s)).toBe(true);
  });

  it('a hang-up blocks that team for the rest of the in-game week only', () => {
    const s = memStore();
    const wk5 = gameWeekKey(2026, 'regular', 5);
    markTeamHungUp('team-1', wk5, s);
    expect(isTeamCoolingOff('team-1', wk5, s)).toBe(true);
    expect(isTeamCoolingOff('team-2', wk5, s)).toBe(false);
    expect(isTeamCoolingOff('team-1', gameWeekKey(2026, 'regular', 6), s)).toBe(false);
    expect(isTeamCoolingOff('team-1', gameWeekKey(2027, 'regular', 5), s)).toBe(false);
  });

  it('keeps only the current week and survives a corrupt value', () => {
    const s = memStore();
    markTeamHungUp('team-1', 'a', s);
    markTeamHungUp('team-2', 'b', s);
    expect(JSON.parse(s.m.get('bs.gmCall.cooloff')!)).toEqual({ 'team-2': 'b' });
    s.setItem('bs.gmCall.cooloff', '{not json');
    expect(isTeamCoolingOff('team-2', 'b', s)).toBe(false);
    markTeamHungUp('team-3', 'b', s);
    expect(isTeamCoolingOff('team-3', 'b', s)).toBe(true);
  });

  it('offseason phases are one "week" each', () => {
    expect(gameWeekKey(2026, 'freeAgency', 0)).toBe(gameWeekKey(2026, 'freeAgency', 3));
    expect(gameWeekKey(2026, 'freeAgency', 0)).not.toBe(gameWeekKey(2026, 'draft', 0));
  });
});
