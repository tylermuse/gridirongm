import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COURT_CAM_WEEKLY_FREE_GAMES, countGame, countedGamesThisWeek, currentWeekKey, courtCamCapArm, readCourtCamQuota,
} from '../../apps/bs-basketball/src/lib/courtCamQuota';

describe('BS Hoops courtCamQuota', () => {
  beforeEach(() => { window.localStorage.clear(); vi.restoreAllMocks(); });

  it('weeks start on Monday in local time', () => {
    expect(currentWeekKey(new Date(2026, 11, 14, 8))).toBe('2026-12-14');      // Monday
    expect(currentWeekKey(new Date(2026, 11, 20, 23, 59))).toBe('2026-12-14');  // Sunday night
    expect(currentWeekKey(new Date(2026, 11, 21, 0, 1))).toBe('2026-12-21');    // next Monday
  });

  it('assigns an arm once and keeps it', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    expect(courtCamCapArm()).toBe('cap');
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    expect(courtCamCapArm()).toBe('cap');
  });

  it('counts each game once per week and resets the next week', () => {
    const mon = new Date(2026, 11, 14, 12);
    expect(countGame('g1', mon)).toBe(1);
    expect(countGame('g1', mon)).toBe(1);
    expect(countGame('g2', mon)).toBe(2);
    expect(countedGamesThisWeek(new Date(2026, 11, 21, 12))).toEqual([]);
  });

  it('gives the cap arm the full allowance, then blocks new games but never a counted one', () => {
    const base = { isPremium: false, arm: 'cap' as const };
    expect(readCourtCamQuota({ ...base, gameId: 'x' })).toMatchObject({ capped: true, left: COURT_CAM_WEEKLY_FREE_GAMES, allowed: true, blocked: false });
    for (let i = 0; i < COURT_CAM_WEEKLY_FREE_GAMES; i++) countGame(`g${i}`);
    expect(readCourtCamQuota({ ...base, gameId: 'new' })).toMatchObject({ allowed: false, blocked: true });
    expect(readCourtCamQuota({ ...base, gameId: 'g0' })).toMatchObject({ allowed: true, blocked: false, thisGameCounted: true, left: 0 });
  });

  it('keeps the control arm Premium-only and never limits Premium', () => {
    expect(readCourtCamQuota({ gameId: 'x', isPremium: false, arm: 'control' })).toMatchObject({ capped: false, allowed: false, blocked: false });
    expect(readCourtCamQuota({ gameId: 'x', isPremium: false, arm: null }).allowed).toBe(false);
    for (let i = 0; i < COURT_CAM_WEEKLY_FREE_GAMES + 2; i++) countGame(`g${i}`);
    expect(readCourtCamQuota({ gameId: 'x', isPremium: true, arm: 'cap' })).toMatchObject({ capped: false, allowed: true, blocked: false });
  });
});
