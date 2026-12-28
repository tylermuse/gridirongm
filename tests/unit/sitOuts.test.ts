import { describe, expect, it } from 'vitest';
import type { Player, Team } from '@/types';
import { expectationMoodDelta, isSittingOut, rollSitOuts, sitOutBadge } from '@/lib/engine/sitOuts';

function player(over: Partial<Player> = {}): Player {
  return {
    id: 'p1', firstName: 'Dee', lastName: 'Grunt', position: 'WR', age: 27, potential: 85, mood: 15,
    teamId: 'user', retired: false, onIR: false, injury: null,
    ratings: { overall: 85 },
    contract: { salary: 0.5, yearsLeft: 2 },
    ...over,
  } as unknown as Player;
}
const teams = [{ id: 'user', city: 'Home', depthChart: {} }, { id: 'ai', city: 'Away', depthChart: {} }] as unknown as Team[];
const always = () => 0; // every roll hits
const base = { teams, season: 2030, week: 5, maxWeek: 18, userTeamId: 'user' };

describe('sit-outs', () => {
  it('an underpaid, miserable starter sits out next week with a cover story', () => {
    const { players, news } = rollSitOuts({ ...base, players: [player()], rng: always });
    const s = players[0].sitOut!;
    expect(s.fromWeek).toBe(6);
    expect(s.untilWeek).toBe(6);
    expect(s.reason).toBe('Feels underpaid for his talent');
    expect(news).toHaveLength(1);
    expect(news[0].headline).toContain('will not play in Week 6');
    expect(news[0].headline).toContain(s.cover);
    expect(isSittingOut(players[0], 2030, 6)).toBe(true);
    expect(isSittingOut(players[0], 2030, 5)).toBe(false);
    expect(isSittingOut(players[0], 2030, 7)).toBe(false);
    expect(isSittingOut(players[0], 2031, 6)).toBe(false);
  });

  it('comes back at once when his mood is repaired', () => {
    const { players } = rollSitOuts({ ...base, players: [player()], rng: always });
    expect(isSittingOut({ ...players[0], mood: 55 }, 2030, 6)).toBe(false);
  });

  it('is half as likely without leverage', () => {
    const paid = player({ contract: { salary: 40, yearsLeft: 2 } as Player['contract'] });
    const roll = (p: Player, r: number) => rollSitOuts({ ...base, players: [p], rng: () => r }).players[0].sitOut;
    expect(roll(paid, 0.2)).toBeUndefined();
    expect(roll(player(), 0.2)).toBeDefined();
    expect(roll(paid, 0.1)).toBeDefined();
  });

  it('needs real unhappiness, standing and a healthy body', () => {
    const none = (p: Player) => rollSitOuts({ ...base, players: [p], rng: always }).players[0].sitOut;
    expect(none(player({ mood: 35 }))).toBeUndefined();
    expect(none(player({ ratings: { overall: 62 } as Player['ratings'] }))).toBeUndefined();
    expect(none(player({ injury: { type: 'Sprain', weeksLeft: 2 } }))).toBeUndefined();
    expect(none(player({ suspension: { gamesLeft: 1, reason: 'x', fine: 0 } }))).toBeUndefined();
  });

  it('a filed trade request is leverage and hardens into refusing to play', () => {
    const p = player({
      contract: { salary: 40, yearsLeft: 2 } as Player['contract'],
      tradeRequest: { stage: 'requested', since: 1, requestedWeek: 4, reason: 'Buried on the depth chart', season: 2030 },
    });
    const out = rollSitOuts({ ...base, players: [p], rng: always }).players[0];
    expect(out.sitOut?.reason).toBe('Buried on the depth chart');
    expect(out.tradeRequest?.stage).toBe('refusing');
  });

  it('does not roll when the dice miss, or in the last week of the season', () => {
    expect(rollSitOuts({ ...base, players: [player()], rng: () => 0.99 }).players[0].sitOut).toBeUndefined();
    expect(rollSitOuts({ ...base, week: 18, players: [player()], rng: always }).players[0].sitOut).toBeUndefined();
  });

  it('caps new sit-outs at one per week on the user team, best player first', () => {
    const a = player({ id: 'a', ratings: { overall: 80 } as Player['ratings'] });
    const b = player({ id: 'b', ratings: { overall: 90 } as Player['ratings'] });
    const out = rollSitOuts({ ...base, players: [a, b], rng: always }).players;
    expect(out.find(p => p.id === 'b')!.sitOut).toBeDefined();
    expect(out.find(p => p.id === 'a')!.sitOut).toBeUndefined();
  });

  it('does not restart a sit-out already covering next week', () => {
    const first = rollSitOuts({ ...base, players: [player()], rng: () => 0.6 > 1 ? 0 : 0 }).players[0];
    const again = rollSitOuts({ ...base, players: [first], rng: always });
    expect(again.news).toHaveLength(0);
  });

  it('an unanswered contract demand becomes a holdout, whatever his mood, until he is paid', () => {
    const star = player({ mood: 90, experience: 5, contract: { salary: 5, yearsLeft: 3 } as Player['contract'] });
    const demands = [{ playerId: 'p1', demandedSalary: 20, resolved: false }];
    const out = rollSitOuts({ ...base, players: [star], holdoutDemands: demands, rng: always });
    const p = out.players[0];
    expect(p.sitOut?.wantsSalary).toBe(20);
    expect(p.sitOut?.reason).toBe('Wants a new contract worth about $20.0M a year');
    expect(isSittingOut(p, 2030, 6)).toBe(true);
    expect(sitOutBadge(p, 2030, 6)?.label).toBe('Holding out');
    // Paid: back the same week.
    expect(isSittingOut({ ...p, contract: { ...p.contract, salary: 18 } }, 2030, 6)).toBe(false);
    // Already paid, a resolved demand, or still on his first deal: no holdout.
    const no = (pl: Player, d = demands) => rollSitOuts({ ...base, players: [pl], holdoutDemands: d, rng: always }).players[0].sitOut;
    expect(no({ ...star, contract: { ...star.contract, salary: 18 } })).toBeUndefined();
    expect(no(star, [{ ...demands[0], resolved: true }])).toBeUndefined();
    expect(no({ ...star, experience: 2 })).toBeUndefined();
  });

  it('shows a roster badge with the cover story and the truth', () => {
    const p = rollSitOuts({ ...base, players: [player()], rng: always }).players[0];
    expect(sitOutBadge(p, 2030, 6)?.label).toBe('Sitting out');
    expect(sitOutBadge(p, 2030, 6)?.title).toContain('feels underpaid');
    expect(sitOutBadge(p, 2030, 9)).toBeNull();
  });

  it('broken promises cost mood', () => {
    const ctx = { isStarter: false, winPct: 0.2, gamesPlayed: 8 };
    expect(expectationMoodDelta(player({ faPriority: 'role' }), ctx)).toBe(-1);
    expect(expectationMoodDelta(player({ faPriority: 'role' }), { ...ctx, isStarter: true })).toBe(0);
    expect(expectationMoodDelta(player({ faPriority: 'winning' }), ctx)).toBe(-1);
    expect(expectationMoodDelta(player({ faPriority: 'winning' }), { ...ctx, gamesPlayed: 2 })).toBe(0);
    expect(expectationMoodDelta(player({ faPriority: 'money' }), ctx)).toBe(-1);
    expect(expectationMoodDelta(player({ faPriority: 'loyalty' }), ctx)).toBe(0);
    expect(expectationMoodDelta(player({}), ctx)).toBe(0);
  });
});
