import { describe, it, expect } from 'vitest';
import { generateDraftDayCalls, MAX_CALLS, DESPERATE_MAX_RATIO, NORMAL_MAX_RATIO, type DraftCallState } from '@/lib/engine/draftCalls';
import { pickTradeValue } from '@/lib/engine/tradeEvaluator';
import { seededRng } from '@/lib/mockDraft/engine';
import type { DraftPick, Player, Position, Team } from '@/types';

const TEAMS = 12;
const always = () => 0; // every roll succeeds
const player = (id: string, position: Position, overall: number, over: Partial<Player> = {}) => ({
  id, firstName: 'A', lastName: id, position, ratings: { overall }, potential: overall + 10, experience: 0, teamId: null, ...over,
}) as unknown as Player;

const FULL: [Position, number][] = [['QB', 2], ['RB', 3], ['WR', 4], ['TE', 2], ['OL', 8], ['DL', 7], ['LB', 6], ['CB', 4], ['S', 3], ['K', 1], ['P', 1]];
const rosterFor = (teamId: string, skip: Position[] = []) => FULL.flatMap(([pos, n]) =>
  skip.includes(pos) ? [] : Array.from({ length: n }, (_, i) => player(`${teamId}-${pos}${i}`, pos, 80, { teamId, experience: 5 })));

/** 12 teams, three rounds this year and next; the user (T0) is on the clock at `made` + 1. */
function league(opts: { made?: number; prospects?: Player[]; noQb?: string[]; results?: Player[] } = {}): DraftCallState {
  const made = opts.made ?? 0;
  const order: string[] = [];
  const picks: DraftPick[] = [];
  for (const year of [2027, 2028]) for (let round = 1; round <= 3; round++) for (let i = 0; i < TEAMS; i++) {
    // Rotate the order so that T0 owns the slot on the clock.
    const owner = `T${(i - (made % TEAMS) + TEAMS) % TEAMS}`;
    const pk: DraftPick = { id: `${year}-${round}-${owner}`, year, round, originalTeamId: owner, ownerTeamId: owner };
    picks.push(pk);
    if (year === 2027) order.push(pk.id);
  }
  const teams = Array.from({ length: TEAMS }, (_, i) => ({
    id: `T${i}`, roster: [], record: { wins: i, losses: 17 - i }, draftPicks: picks.filter(pk => pk.ownerTeamId === `T${i}`),
  })) as unknown as Team[];
  const prospects = opts.prospects ?? [
    player('star', 'WR', 74), ...Array.from({ length: 30 }, (_, i) => player(`p${i}`, 'LB', 66 - i)),
  ];
  const results = opts.results ?? [];
  return {
    teams, season: 2027, phase: 'draft', currentDraftYear: 2027, userTeamId: 'T0', champions: [],
    players: [...teams.flatMap(t => rosterFor(t.id, opts.noQb?.includes(t.id) ? ['QB'] : [])), ...prospects, ...results],
    freeAgents: prospects.map(p => p.id),
    draftPickOrder: order,
    draftOrder: order.slice(made).map(id => picks.find(pk => pk.id === id)!.ownerTeamId),
    draftResults: results.map((p, i) => ({ overallPick: i + 1, round: 1, pickInRound: i + 1, teamId: 'T1', playerId: p.id })),
  };
}

describe('generateDraftDayCalls', () => {
  it('calls for the prospect at the top of the caller\'s board', () => {
    const calls = generateDraftDayCalls(league(), always);
    expect(calls).toHaveLength(MAX_CALLS);
    for (const c of calls) {
      expect(c.targetProspectId).toBe('star');
      expect(c.pitch).toContain('star');
      expect(c.pitch).toContain('#1 ');
    }
  });

  it('stays quiet when the user is not on the clock or it is not the draft', () => {
    expect(generateDraftDayCalls({ ...league(), userTeamId: 'T3' }, always)).toEqual([]);
    expect(generateDraftDayCalls({ ...league(), phase: 'regular' }, always)).toEqual([]);
    expect(generateDraftDayCalls({ ...league(), draftOrder: [] }, always)).toEqual([]);
  });

  it('stays quiet when nobody stands out', () => {
    const flat = Array.from({ length: 20 }, (_, i) => player(`f${i}`, 'LB', 65));
    expect(generateDraftDayCalls(league({ prospects: flat }), always)).toEqual([]);
  });

  it('stays quiet when the target would last to the caller\'s own pick', () => {
    // Only T1 needs a QB, and nobody picks between it and the user.
    const prospects = [...Array.from({ length: 20 }, (_, i) => player(`l${i}`, 'LB', 70)), player('qb', 'QB', 58)];
    const calls = generateDraftDayCalls(league({ prospects, noQb: ['T1'] }), always);
    expect(calls).toEqual([]);
  });

  it('names a QB need as the reason', () => {
    const prospects = [player('qb', 'QB', 74), ...Array.from({ length: 20 }, (_, i) => player(`l${i}`, 'LB', 66 - i))];
    // Every gate passes; the caller is drawn from the middle of the list.
    let n = 0;
    const seq = () => (n++ % 2 === 0 ? 0 : 0.4);
    const calls = generateDraftDayCalls(league({ prospects, noQb: ['T3', 'T4', 'T5', 'T6'] }), seq);
    expect(calls).toHaveLength(MAX_CALLS);
    for (const c of calls) {
      expect(c.reason === 'qb').toBe(['T3', 'T4', 'T5', 'T6'].includes(c.fromTeamId));
      expect(c.targetProspectId).toBe('qb');
    }
    expect(calls.some(c => c.reason === 'qb')).toBe(true);
  });

  it('names a run on the position', () => {
    const results = ['r1', 'r2', 'r3'].map(id => player(id, 'WR', 75));
    const calls = generateDraftDayCalls(league({ made: 3, results }), always);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(c => c.reason === 'run')).toBe(true);
  });

  it('never breaks the package rules at any pick or seed', () => {
    let seen = 0;
    for (let made = 0; made < TEAMS * 3; made++) {
      const state = league({ made });
      const owner = new Map(state.teams.flatMap(t => t.draftPicks.map(pk => [pk.id, pk] as const)));
      const value = (ids: string[]) => ids.reduce((s, id) => s + pickTradeValue(owner.get(id)!, state.teams, state.draftPickOrder), 0);
      for (let seed = 1; seed <= 25; seed++) {
        const calls = generateDraftDayCalls(state, seededRng(seed * 7919));
        expect(calls.length).toBeLessThanOrEqual(MAX_CALLS);
        expect(new Set(calls.map(c => c.fromTeamId)).size).toBe(calls.length);
        for (const c of calls) {
          seen++;
          expect(c.pitch).not.toMatch(/our (\w+) \(#\d+\) and our \1 \(/);
          expect(c.take.pickIds[0]).toBe(state.draftPickOrder![made]);
          expect(c.give.playerIds).toEqual([]);
          const all = [...c.give.pickIds, ...c.take.pickIds];
          expect(new Set(all).size).toBe(all.length);
          for (const id of c.give.pickIds) expect(owner.get(id)!.ownerTeamId).toBe(c.fromTeamId);
          for (const id of c.take.pickIds) expect(owner.get(id)!.ownerTeamId).toBe('T0');
          for (const id of all) { const slot = state.draftPickOrder!.indexOf(id); expect(slot === -1 || slot >= made).toBe(true); }
          expect(c.valueRatio).toBeCloseTo(value(c.give.pickIds) / value(c.take.pickIds), 6);
          expect(c.valueRatio).toBeGreaterThanOrEqual(1);
          expect(c.valueRatio).toBeLessThanOrEqual(DESPERATE_MAX_RATIO);
        }
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it('keeps a team with no urgency inside the normal price', () => {
    const prospects = [player('star', 'WR', 67), ...Array.from({ length: 20 }, (_, i) => player(`l${i}`, 'LB', 66 - i))];
    const calls = generateDraftDayCalls(league({ prospects }), always);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.valueRatio).toBeLessThanOrEqual(NORMAL_MAX_RATIO);
  });

  it('never offers a pick that was already used', () => {
    const state = league({ made: 0 });
    const first = generateDraftDayCalls(state, always)[0];
    const spent = first.give.pickIds[1] ?? first.give.pickIds[0];
    const teams = state.teams.map(t => ({ ...t, draftPicks: t.draftPicks.map(pk => (pk.id === spent ? { ...pk, playerId: 'gone' } : pk)) }));
    for (const c of generateDraftDayCalls({ ...state, teams }, always)) expect(c.give.pickIds).not.toContain(spent);
  });

  it('gives the same calls after a reload, and different rolls at different picks', () => {
    const runs = Array.from({ length: 30 }, (_, made) => JSON.stringify(generateDraftDayCalls(league({ made }))));
    const again = Array.from({ length: 30 }, (_, made) => JSON.stringify(generateDraftDayCalls(structuredClone(league({ made })))));
    expect(again).toEqual(runs);
    expect(runs.some(r => r === '[]')).toBe(true);
    expect(runs.some(r => r !== '[]')).toBe(true);
  });
});
