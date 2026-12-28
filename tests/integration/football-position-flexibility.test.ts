/**
 * Position flexibility without God Mode.
 *
 * 1. Depth chart: any player can be lined up at any position. He is shown, and
 *    plays, at his rating FOR THAT SPOT; his listed position, contract and
 *    trade value do not move.
 * 2. Change Position: a permanent change that re-rates him from his ratings.
 *    The preview is the result, and trade value is priced from the new
 *    position and rating, so a move to a pricier position cannot be flipped.
 *
 * Every league here has God Mode off.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { useGameStore, simulateScheduledGame } from '@/lib/engine/store';
import { atDepthPositions, defenseSlots, depthPositions, fillSlots, lineupDepthChart } from '@/lib/engine/lineup';
import { depthCandidates } from '@/lib/engine/depthChart';
import { simulatePlayByPlay } from '@/lib/engine/playByPlay';
import { evaluateTradeOffer, playerTradeValue, playerTradeValueForTeam } from '@/lib/engine/tradeEvaluator';
import { basePlayerTradeValue } from '@/lib/engine/tradeValue';
import { estimateSalary } from '@/lib/engine/salary';
import { recalculateOvr } from '@/lib/engine/playerGen';
import { changeToPosition, previewPositionChange, ratingAtPosition } from '@bs/sport-football/players/positionFit';
import { POSITIONS, type Player, type Position } from '@/types';

const st = () => useGameStore.getState();
const userTeam = () => st().teams.find(t => t.id === st().userTeamId)!;
const byId = (id: string) => st().players.find(p => p.id === id)!;
/** The user's players at a listed position, on the active roster, best first. */
function mine(pos: Position): Player[] {
  const active = new Set(userTeam().roster);
  return st().players
    .filter(p => p.teamId === st().userTeamId && p.position === pos && active.has(p.id) && !p.retired)
    .sort((a, b) => b.ratings.overall - a.ratings.overall);
}
const RATING_KEYS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'] as const;

/** A hand-built player: every rating `base` except the ones given, overall straight from the formula. */
function built(id: string, position: Position, own: Partial<Record<(typeof RATING_KEYS)[number], number>>, base = 35) {
  const r = Object.fromEntries(RATING_KEYS.map(k => [k, own[k] ?? base])) as Record<(typeof RATING_KEYS)[number], number>;
  const ratings = { ...r, overall: 0 };
  ratings.overall = recalculateOvr(ratings, position);
  return { id, position, ratings, potential: ratings.overall + 3, teamId: 'T', age: 26, contract: { yearsLeft: 3 } };
}
const valueOf = (p: ReturnType<typeof built>) => basePlayerTradeValue({
  age: p.age, position: p.position, overall: p.ratings.overall, potential: p.potential, yearsLeft: p.contract.yearsLeft,
});

beforeAll(async () => {
  await st().newLeague('DAL', undefined, 'regular');
  expect(st().leagueSettings?.godMode ?? false).toBe(false);
});

describe('rating at a position', () => {
  it('is the stored overall at his own position and the position formula (plus his edge over it) anywhere else', () => {
    const s = mine('S')[0];
    expect(ratingAtPosition(s, 'S')).toBe(s.ratings.overall);
    const edge = s.ratings.overall - recalculateOvr(s.ratings, 'S');
    expect(ratingAtPosition(s, 'CB')).toBe(Math.max(20, Math.min(99, recalculateOvr(s.ratings, 'CB') + edge)));
  });

  it('does not make a kicker a quarterback, or a star worth more somewhere pricier', () => {
    const k = built('k', 'K', { kicking: 95, awareness: 80 });
    expect(k.ratings.overall).toBeGreaterThan(70);
    expect(ratingAtPosition(k, 'QB')).toBeLessThan(55);
    // QB is the most valuable position on the trade chart; the re-rate more than cancels it.
    expect(valueOf(changeToPosition(k, 'QB'))).toBeLessThan(valueOf(k));
    const rb = built('rb', 'RB', { carrying: 92, speed: 90, agility: 88, strength: 75 });
    expect(valueOf(changeToPosition(rb, 'QB'))).toBeLessThan(valueOf(rb) * 0.2);
  });

  it('is reversible: there and back lands on the same overall and potential', () => {
    for (const p of [mine('S')[0], mine('WR')[0], mine('LB')[0]]) {
      for (const pos of POSITIONS) {
        const back = changeToPosition(changeToPosition(p, pos), p.position);
        const there = ratingAtPosition(p, pos);
        if (there <= 20 || there >= 99) continue; // clamped at the floor or ceiling
        expect(back.ratings.overall, `${p.position} -> ${pos} -> ${p.position}`).toBe(p.ratings.overall);
        expect(back.potential).toBe(p.potential);
      }
    }
  });
});

describe('depth chart: a safety at nickel, in a normal-mode league', () => {
  let safetyId: string;
  let before: Player;
  let valueBefore: number;

  it('lists candidates for a slot by their rating at that slot', () => {
    const team = userTeam();
    const roster = st().players.filter(p => p.teamId === team.id && team.roster.includes(p.id));
    const cands = depthCandidates(team.depthChart, roster, 'CB');
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.every(c => c.player.position !== 'CB')).toBe(true); // corners are already there
    for (let i = 1; i < cands.length; i++) expect(cands[i - 1].rating).toBeGreaterThanOrEqual(cands[i].rating);
    for (const c of cands) expect(c.rating).toBe(ratingAtPosition(c.player, 'CB'));
  });

  it('so out-of-position fits surface on their own: the safeties lead the list for a corner spot', () => {
    const roster = [
      built('qb', 'QB', { throwing: 90, awareness: 85, speed: 60, agility: 60 }),
      built('ol', 'OL', { blocking: 88, strength: 90, awareness: 70 }),
      built('fs', 'S', { coverage: 84, tackling: 70, speed: 82, awareness: 75, agility: 78 }),
      built('ss', 'S', { coverage: 72, tackling: 84, speed: 74, awareness: 76, agility: 66 }),
      built('lb', 'LB', { tackling: 88, coverage: 60, speed: 70, awareness: 78 }),
      built('cb', 'CB', { coverage: 86, speed: 88, agility: 84 }),
    ];
    const cands = depthCandidates({ CB: ['cb'], S: ['fs', 'ss'] }, roster, 'CB');
    expect(cands.map(c => c.player.id)).toEqual(['fs', 'ss', 'lb', 'qb', 'ol']);
    // The 90-overall quarterback is not near the top: the list is not by listed overall.
    expect(roster[0].ratings.overall).toBeGreaterThan(roster[2].ratings.overall);
  });

  it('can put him in the CB list, third, without God Mode', () => {
    st().setBaseFormation('Nickel');
    before = mine('S')[0];
    safetyId = before.id;
    valueBefore = playerTradeValue(before);

    expect(st().setDepthPosition(safetyId, 'CB')).toBe(true);
    const cbs = userTeam().depthChart.CB.filter(id => id !== safetyId);
    st().reorderDepthChart('CB', [cbs[0], cbs[1], safetyId, ...cbs.slice(2)]);

    const chart = userTeam().depthChart;
    expect(chart.CB[2]).toBe(safetyId);
    expect(chart.S).not.toContain(safetyId);
    expect(depthPositions(chart, st().players.filter(p => p.teamId === userTeam().id)).get(safetyId)).toBe('CB');
  });

  it('shows his rating at corner in that slot, not his safety overall', () => {
    const team = userTeam();
    const lined = atDepthPositions(team, st().players.filter(p => p.teamId === team.id));
    const view = lined.find(p => p.id === safetyId)!;
    expect(view.position).toBe('CB');
    expect(view.ratings.overall).toBe(ratingAtPosition(before, 'CB'));
    expect(view.listedPosition).toBe('S');
    expect(view.listedOverall).toBe(before.ratings.overall);

    // The formation card's nickel corner is him, at that rating.
    const cbSlots = defenseSlots('Nickel').filter(sl => sl.pos === 'CB');
    const group = team.depthChart.CB.map(id => lined.find(p => p.id === id)!).filter(Boolean);
    const filled = fillSlots(group, cbSlots);
    const ncb = filled[cbSlots.findIndex(sl => sl.label === 'NCB')]!;
    expect(ncb.id).toBe(safetyId);
    expect(ncb.ratings.overall).toBe(ratingAtPosition(before, 'CB'));
  });

  it('leaves his listed position, ratings, contract and trade value alone', () => {
    const now = byId(safetyId);
    expect(now).toBe(before); // the player record was never written
    expect(now.position).toBe('S');
    expect(playerTradeValue(now)).toBe(valueBefore);
  });

  it('the engines field him at corner: the game roster has him as a CB, third on the chart', () => {
    const team = userTeam();
    const lined = atDepthPositions(team, st().players.filter(p => p.teamId === team.id));
    const dc = lineupDepthChart(team, lined);
    expect(dc.CB.indexOf(safetyId)).toBe(2);
    expect(dc.S).not.toContain(safetyId);
    expect(lined.filter(p => p.position === 'CB').map(p => p.id)).toContain(safetyId);
    expect(lined.filter(p => p.position === 'S').map(p => p.id)).not.toContain(safetyId);
  });

  it('survives a week of games and comes back with ↩ (his own position)', () => {
    st().simWeek();
    expect(userTeam().depthChart.CB).toContain(safetyId);
    expect(byId(safetyId).position).toBe('S');
    expect(st().setDepthPosition(safetyId, 'S')).toBe(true);
    expect(userTeam().depthChart.CB).not.toContain(safetyId);
    expect(userTeam().depthChart.S).toContain(safetyId);
  });

  it('refuses players the user does not control', () => {
    const other = st().players.find(p => p.teamId && p.teamId !== st().userTeamId && !p.retired)!;
    expect(st().setDepthPosition(other.id, 'CB')).toBe(false);
  });
});

describe('the sims use the slot, proven with the one job only one man does: kicking', () => {
  let qbId: string;
  let kickerId: string;

  it('quick sim: a quarterback put first at K takes the kicks, at his kicking rating', () => {
    const qb = mine('QB')[mine('QB').length - 1]; // a backup, so the offence is untouched
    const k = mine('K')[0];
    qbId = qb.id; kickerId = k.id;
    expect(st().setDepthPosition(qbId, 'K')).toBe(true);
    st().reorderDepthChart('K', [qbId, kickerId]);

    const s = st();
    const game = s.schedule.find(g => !g.played && g.week === s.week && (g.homeTeamId === s.userTeamId || g.awayTeamId === s.userTeamId))!;
    expect(game).toBeDefined();
    let byQb = 0, byKicker = 0;
    for (let i = 0; i < 40; i++) {
      const r = simulateScheduledGame(s, s.teams, game);
      const kicks = (id: string) => (r.playerStats[id]?.fieldGoalAttempts ?? 0) + (r.playerStats[id]?.extraPointAttempts ?? 0);
      byQb += kicks(qbId);
      byKicker += kicks(kickerId);
    }
    expect(byQb).toBeGreaterThan(40);
    expect(byKicker).toBe(0);
  });

  it('live sim: the same lineup kicks in the play-by-play engine', () => {
    const s = st();
    const game = s.schedule.find(g => !g.played && g.week === s.week && (g.homeTeamId === s.userTeamId || g.awayTeamId === s.userTeamId))!;
    const side = (teamId: string) => {
      const team = s.teams.find(t => t.id === teamId)!;
      const roster = atDepthPositions(team, s.players.filter(p => p.teamId === teamId));
      const dc = lineupDepthChart(team, roster);
      const at = (p: Player) => { const i = dc[p.position]?.indexOf(p.id) ?? -1; return i < 0 ? 999 : i; };
      return { team, roster: [...roster].sort((a, b) => at(a) - at(b)) };
    };
    const home = side(game.homeTeamId), away = side(game.awayTeamId);
    let byQb = 0, byKicker = 0;
    for (let i = 0; i < 6; i++) {
      const live = simulatePlayByPlay(home.team, away.team, home.roster, away.roster);
      const kicks = (id: string) => (live.playerStats[id]?.fieldGoalAttempts ?? 0) + (live.playerStats[id]?.extraPointAttempts ?? 0);
      byQb += kicks(qbId);
      byKicker += kicks(kickerId);
    }
    expect(byQb).toBeGreaterThan(0);
    expect(byKicker).toBe(0);
    st().resetDepthChart('K'); // the borrowed quarterback goes home
    expect(userTeam().depthChart.K).toEqual([kickerId]);
    expect(userTeam().depthChart.QB).toContain(qbId);
  });
});

describe('Change Position: permanent, re-rated, re-valued', () => {
  it('the preview is the result, and the thirteen ratings, contract, stats and awards do not move', () => {
    const p = mine('S')[1] ?? mine('S')[0];
    const preview = previewPositionChange(p, 'CB');
    expect(preview.from).toEqual({ position: 'S', overall: p.ratings.overall, potential: p.potential });

    expect(st().changePlayerPosition(p.id, 'CB')).toBe(true);
    const after = byId(p.id);
    expect(after.position).toBe('CB');
    expect(after.ratings.overall).toBe(preview.to.overall);
    expect(after.potential).toBe(preview.to.potential);
    expect(after.subPosition).toBe('CB');
    for (const k of RATING_KEYS) expect(after.ratings[k]).toBe(p.ratings[k]);
    expect(after.contract).toBe(p.contract);
    expect(after.stats).toBe(p.stats);
    expect(after.careerStats).toBe(p.careerStats);
    expect(after.seasonLog).toBe(p.seasonLog);
    expect(after.awards).toBe(p.awards);

    const chart = userTeam().depthChart;
    expect(chart.CB).toContain(p.id);
    expect(chart.S).not.toContain(p.id);
  });

  it('trade value and market value are recomputed with the new position and rating, and the AI prices him that way', () => {
    const p = mine('LB')[0];
    const offer = { counterpartTeamId: st().teams.find(t => t.id !== st().userTeamId)!.id, sendPlayerIds: [p.id], sendPickIds: [], receivePlayerIds: [], receivePickIds: [] };
    const preview = previewPositionChange(p, 'S');

    expect(st().changePlayerPosition(p.id, 'S')).toBe(true);
    const after = byId(p.id);
    const fresh = basePlayerTradeValue({
      age: after.age, position: 'S', isOT: false, overall: preview.to.overall, potential: preview.to.potential,
      yearsLeft: after.contract.yearsLeft,
    });
    expect(playerTradeValue(after)).toBe(fresh);
    // The AI's side of the trade screen prices the player he now is: his new
    // position and rating, through that team's own need at the new position.
    const aiAfter = evaluateTradeOffer(st(), offer).offeredValue;
    const ai = st().teams.find(t => t.id === offer.counterpartTeamId)!;
    expect(aiAfter).toBeCloseTo(playerTradeValueForTeam(after, ai, st().teams, new Map(st().players.map(pl => [pl.id, pl]))), 6);
    // Market salary is asked for by position + overall, so it follows too.
    expect(estimateSalary(after.ratings.overall, after.position, after.age, after.potential))
      .toBe(estimateSalary(preview.to.overall, 'S', p.age, preview.to.potential));
  });

  it('is undone exactly by changing back', () => {
    const k = mine('K')[0];
    const valueBefore = playerTradeValue(k);
    expect(st().changePlayerPosition(k.id, 'QB')).toBe(true);
    expect(byId(k.id).position).toBe('QB');
    expect(st().changePlayerPosition(k.id, 'K')).toBe(true);
    expect(byId(k.id).ratings.overall).toBe(k.ratings.overall);
    expect(byId(k.id).potential).toBe(k.potential);
    expect(playerTradeValue(byId(k.id))).toBe(valueBefore);
  });

  it('ends a depth-chart loan: a player lined up elsewhere joins his new position’s list only', () => {
    const wr = mine('WR')[mine('WR').length - 1];
    expect(st().setDepthPosition(wr.id, 'CB')).toBe(true);
    expect(st().changePlayerPosition(wr.id, 'RB')).toBe(true);
    const chart = userTeam().depthChart;
    expect(POSITIONS.filter(pos => chart[pos].includes(wr.id))).toEqual(['RB']);
  });

  it('is for the user’s own players only, and needs no God Mode', () => {
    expect(st().leagueSettings?.godMode ?? false).toBe(false);
    const other = st().players.find(p => p.teamId && p.teamId !== st().userTeamId && !p.retired && p.position === 'S')!;
    expect(st().changePlayerPosition(other.id, 'CB')).toBe(false);
    expect(byId(other.id).position).toBe('S');
    const own = mine('TE')[0];
    expect(st().changePlayerPosition(own.id, 'TE')).toBe(false); // already there
  });
});
