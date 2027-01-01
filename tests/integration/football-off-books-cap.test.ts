/**
 * Injured-reserve and practice-squad players are off the payroll, so no way of
 * losing them may hand the team cap space.
 *
 * The bug: going on IR took a player's salary off totalPayroll, and releasing
 * (or trading) him took it off again. The payroll recomputed from contracts is
 * the truth every offseason, so every move here has to agree with it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { useGameStore, recalculateTeamPayroll } from '@/lib/engine/store';
import { evaluateTradeOffer } from '@/lib/engine/tradeEvaluator';
import { calculateDeadCapV2, type Player } from '@/types';

const g = () => useGameStore.getState();
const team = (id = g().userTeamId) => g().teams.find(t => t.id === id)!;
const player = (id: string) => g().players.find(p => p.id === id)!;
const drift = (id?: string) => Math.abs(team(id).totalPayroll - recalculateTeamPayroll(team(id), g().players));
const r1 = (n: number) => Math.round(n * 10) / 10;

let star: string; // $20M, 3 years, $12M guaranteed
let kid: string; // practice squad, $1M
let other: string; // the trade partner's team id

beforeEach(async () => {
  await g().newLeague('');
  const uid = g().userTeamId;
  [star, kid] = team().roster;
  other = g().teams.find(t => t.id !== uid)!.id;
  const contract = (salary: number, yearsLeft: number, guaranteed: number): Player['contract'] => ({ salary, yearsLeft, guaranteed, totalYears: yearsLeft });
  const players = g().players.map(p => (
    p.id === star ? { ...p, retired: false, contract: contract(20, 3, 12), injury: { type: 'Knee', weeksLeft: 8 } as Player['injury'] }
    : p.id === kid ? { ...p, retired: false, experience: 0, contract: contract(1, 2, 0.5), injury: null }
    : p));
  useGameStore.setState({
    players, phase: 'regular', week: 3,
    teams: g().teams.map(t => ({ ...t, deadCap: [], salaryCap: 1000, totalPayroll: recalculateTeamPayroll({ ...t, deadCap: [] }, players) })),
  });
});

describe('releasing a player who is off the payroll', () => {
  it('from injured reserve: adds his dead cap, frees nothing, and leaves no trace on IR', () => {
    const full = team().totalPayroll;
    g().placeOnIR(star);
    expect(team().totalPayroll).toBeCloseTo(full - 20, 1);
    const dead = r1(calculateDeadCapV2(player(star).contract));
    expect(dead).toBeGreaterThan(0);
    const before = team().totalPayroll;

    g().releasePlayer(star);

    expect(team().totalPayroll).toBeCloseTo(before + dead, 1);
    expect(drift()).toBeLessThan(0.11);
    expect(team().injuredReserve).not.toContain(star);
    expect(g().freeAgents.filter(id => id === star)).toHaveLength(1);
  });

  it('costs the same whether he was put on IR first or not', () => {
    const start = { players: g().players, teams: g().teams, freeAgents: g().freeAgents };
    g().releasePlayer(star);
    const straight = team().totalPayroll;
    useGameStore.setState(start);
    g().placeOnIR(star);
    g().releasePlayer(star);
    expect(team().totalPayroll).toBeCloseTo(straight, 1);
  });

  it('from the practice squad through his player card: no cap change, no dead cap', () => {
    expect(g().demoteToPracticeSquad(kid)).toBe('');
    const before = team().totalPayroll;
    g().releasePlayer(kid);
    expect(team().totalPayroll).toBe(before);
    expect(team().deadCap).toEqual([]);
    expect(team().practiceSquad).not.toContain(kid);
    expect(g().freeAgents.filter(id => id === kid)).toHaveLength(1);
  });

  it('an active player still frees his salary less the dead cap', () => {
    const before = team().totalPayroll;
    const dead = r1(calculateDeadCapV2(player(star).contract));
    g().releasePlayer(star);
    expect(team().totalPayroll).toBeCloseTo(before - 20 + dead, 1);
    expect(drift()).toBeLessThan(0.11);
  });
});

describe('trading a player who is off the payroll', () => {
  const trade = (send: string[], get: string[]) => g().executeTrade(send, [], get, [], other, true);

  it('from injured reserve: the books stay right on both sides and he can play when healed', () => {
    g().placeOnIR(star);
    const before = team().totalPayroll;
    const theirs = team(other).totalPayroll;
    expect(trade([star], []).success).toBe(true);
    expect(team().totalPayroll).toBeCloseTo(before, 1);
    expect(team(other).totalPayroll).toBeCloseTo(theirs + 20, 1);
    expect(drift()).toBeLessThan(0.11);
    expect(drift(other)).toBeLessThan(0.11);
    expect(team().injuredReserve).not.toContain(star);
    expect(player(star)).toMatchObject({ teamId: other, onIR: false });
    expect(player(star).injury?.weeksLeft).toBe(8);
  });

  it("taking another team's injured-reserve player costs you his salary and them nothing", () => {
    const theirMan = team(other).roster[0];
    useGameStore.setState({
      players: g().players.map(p => (p.id === theirMan ? { ...p, onIR: true } : p)),
      teams: g().teams.map(t => (t.id === other
        ? { ...t, roster: t.roster.filter(id => id !== theirMan), injuredReserve: [theirMan], totalPayroll: t.totalPayroll - player(theirMan).contract.salary }
        : t)),
    });
    expect(trade([], [theirMan]).success).toBe(true);
    expect(drift()).toBeLessThan(0.11);
    expect(drift(other)).toBeLessThan(0.11);
    expect(team(other).injuredReserve).toEqual([]);
    expect(player(theirMan).onIR).toBe(false);
  });

  it('an IR salary does not make room under the cap for the player coming back', () => {
    g().placeOnIR(star);
    const theirMan = team(other).roster[0];
    const payroll = team().totalPayroll;
    useGameStore.setState({
      players: g().players.map(p => (p.id === theirMan ? { ...p, contract: { ...p.contract, salary: 15 } } : p)),
      teams: g().teams.map(t => (t.id === g().userTeamId ? { ...t, salaryCap: payroll + 5 } : t)),
    });
    const offer = { counterpartTeamId: other, sendPlayerIds: [star], sendPickIds: [], receivePlayerIds: [theirMan], receivePickIds: [] };
    expect(evaluateTradeOffer(g(), offer, { skipValueCheck: true })).toMatchObject({ ok: false, blocker: 'cap' });
  });
});

describe('restructuring a player who is off the payroll', () => {
  it('does not lower the payroll while he is on injured reserve', () => {
    g().placeOnIR(star);
    const before = team().totalPayroll;
    expect(g().restructureContract(star, 9, 0)).toBe(true);
    expect(team().totalPayroll).toBe(before);
  });
});
