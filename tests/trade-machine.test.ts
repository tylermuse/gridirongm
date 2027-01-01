/**
 * Public trade machine (src/lib/tradeMachine). Runs against the real roster
 * and draft-order files, so a weekly refresh that breaks the tool fails here.
 */
import { describe, expect, it } from 'vitest';
import { playerTradeValue, pickTradeValue } from '@/lib/engine/store';
import { basePlayerTradeValue, draftPickCurve, draftPickPointValue, pickNumberForValue } from '@/lib/engine/tradeValue';
import {
  ACCEPT_RATIO,
  MAX_ASSETS_PER_SIDE,
  encodeTradeQuery,
  evaluateTrade,
  findTeam,
  needMultiplier,
  ordinal,
  parseTradeQuery,
  pickEquivalent,
  pickLabel,
  pickValue,
  playerValue,
  topTradeChips,
  verdictLine,
  type TMData,
  type Trade,
} from '@/lib/tradeMachine/engine';
import { getTradeMachineData } from '@/lib/tradeMachine/serverData';
import { assetList, tradeStartPlan } from '@/lib/tradeMachine/startInGame';
import type { Player } from '@/types';

const data: TMData = getTradeMachineData();
const team = (abbrev: string) => findTeam(data, abbrev)!;
const none = { players: [], picks: [] };

describe('the data', () => {
  it('has 32 teams, each with a full roster and every pick accounted for', () => {
    expect(data.teams).toHaveLength(32);
    for (const t of data.teams) {
      expect(t.players.length, t.abbrev).toBeGreaterThanOrEqual(45);
      expect(t.slug).toMatch(/^[a-z0-9-]+$/);
    }
    const picks = data.teams.flatMap((t) => t.picks);
    expect(picks).toHaveLength(224);
    expect(new Set(picks.map((p) => p.id)).size).toBe(224);
    expect(new Set(picks.map((p) => p.overall)).size).toBe(224);
    for (const p of picks) expect(p.from).not.toBe('');
  });

  it('has sane players', () => {
    for (const p of data.teams.flatMap((t) => t.players)) {
      expect(p.name).not.toBe('');
      expect(p.ovr).toBeGreaterThan(0);
      expect(p.ovr).toBeLessThanOrEqual(100);
      expect(p.age).toBeGreaterThanOrEqual(20);
      expect(p.yearsLeft).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('values match the game', () => {
  it('values a player exactly as the in-game AI does', () => {
    for (const p of team('DAL').players.slice(0, 20)) {
      const inGame = { age: p.age, position: p.pos, potential: p.pot, ratings: { overall: p.ovr }, contract: { yearsLeft: p.yearsLeft } };
      expect(playerValue(p)).toBe(playerTradeValue(inGame as unknown as Player));
    }
  });

  it('values a pick exactly as the in-game chart does', () => {
    const pick = team('DAL').picks[0];
    const order = Array.from({ length: 224 }, (_, i) => (i + 1 === pick.overall ? 'x' : `o${i}`));
    expect(pickValue(pick)).toBe(pickTradeValue({ id: 'x', year: 2027, round: pick.round, originalTeamId: 'a', ownerTeamId: 'a' }, [], order));
  });

  it('marks a position up for a team that is thin there and down for one that is stacked', () => {
    const mults = data.teams.map((t) => needMultiplier(data, t, 'QB'));
    expect(Math.max(...mults)).toBeCloseTo(1.25, 5);
    expect(Math.min(...mults)).toBeCloseTo(0.85, 5);
  });
});

describe('evaluating a trade', () => {
  const dal = team('DAL');
  const phi = team('PHI');

  it('is empty until both sides send something', () => {
    expect(evaluateTrade(data, { a: 'DAL', b: 'PHI', aGives: none, bGives: none })!.verdict).toBe('empty');
    const oneSided = evaluateTrade(data, { a: 'DAL', b: 'PHI', aGives: { players: [dal.players[0].id], picks: [] }, bGives: none })!;
    expect(oneSided.verdict).toBe('one-sided');
    expect(oneSided.suggestion).toBeNull();
  });

  it('returns null for an unknown team or a team trading with itself', () => {
    expect(evaluateTrade(data, { a: 'XXX', b: 'PHI', aGives: none, bGives: none })).toBeNull();
    expect(evaluateTrade(data, { a: 'DAL', b: 'DAL', aGives: none, bGives: none })).toBeNull();
  });

  it('accepts a swap of the same pick value and applies the 95% rule', () => {
    const r = evaluateTrade(data, { a: 'DAL', b: 'PHI', aGives: { players: [], picks: [dal.picks[0].id] }, bGives: { players: [], picks: [phi.picks[0].id] } })!;
    const [early, late] = dal.picks[0].overall < phi.picks[0].overall ? [r.a, r.b] : [r.b, r.a];
    // The team sending the earlier pick gets less back.
    expect(early.gets).toBeLessThan(early.gives);
    expect(late.accepts).toBe(true);
    expect(early.accepts).toBe(early.gets >= early.gives * ACCEPT_RATIO);
  });

  it('says no for the team that is fleeced, and suggests an add that fixes it', () => {
    // Dallas's best player for Philadelphia's last pick.
    const trade: Trade = { a: 'DAL', b: 'PHI', aGives: { players: [topTradeChips(dal, 1)[0].player.id], picks: [] }, bGives: { players: [], picks: [phi.picks[phi.picks.length - 1].id] } };
    const r = evaluateTrade(data, trade)!;
    expect(r.verdict).toBe('a-declines');
    expect(r.a.shortfall).toBeGreaterThan(0);
    expect(r.a.grade).toBe('F');
    expect(verdictLine(r)).toContain('Dallas Cowboys say no');
    if (r.suggestion) {
      expect(r.suggestion.from.abbrev).toBe('PHI');
      const bGives = { players: [...trade.bGives.players], picks: [...trade.bGives.picks] };
      (r.suggestion.kind === 'pick' ? bGives.picks : bGives.players).push(r.suggestion.id);
      expect(evaluateTrade(data, { ...trade, bGives })!.verdict).toBe('fair');
    }
  });

  it('finds a fix for a good share of lopsided deals across the league', () => {
    let lopsided = 0;
    let fixed = 0;
    for (let i = 0; i < data.teams.length; i++) {
      const a = data.teams[i];
      const b = data.teams[(i + 7) % data.teams.length];
      const trade: Trade = { a: a.abbrev, b: b.abbrev, aGives: { players: [topTradeChips(a, 3)[2].player.id], picks: [] }, bGives: { players: [], picks: [b.picks[b.picks.length - 1].id] } };
      const r = evaluateTrade(data, trade)!;
      if (r.verdict !== 'a-declines') continue;
      lopsided++;
      if (!r.suggestion) continue;
      const bGives = { players: [...trade.bGives.players], picks: [...trade.bGives.picks] };
      (r.suggestion.kind === 'pick' ? bGives.picks : bGives.players).push(r.suggestion.id);
      // A suggestion must always produce a deal both teams take.
      expect(evaluateTrade(data, { ...trade, bGives })!.verdict).toBe('fair');
      fixed++;
    }
    expect(lopsided).toBeGreaterThan(20);
    // Around half; the exact share moves with the weekly roster.
    expect(fixed / lopsided).toBeGreaterThan(0.3);
  });

  it('ignores assets a team does not own', () => {
    const r = evaluateTrade(data, { a: 'DAL', b: 'PHI', aGives: { players: [phi.players[0].id], picks: [999999] }, bGives: none })!;
    expect(r.verdict).toBe('empty');
  });
});

describe('share links', () => {
  const dal = team('DAL');
  const phi = team('PHI');
  const trade: Trade = { a: 'DAL', b: 'PHI', aGives: { players: [dal.players[0].id, dal.players[3].id], picks: [dal.picks[0].id] }, bGives: { players: [phi.players[1].id], picks: [] } };

  it('round-trips a trade', () => {
    expect(parseTradeQuery(data, new URLSearchParams(encodeTradeQuery(trade)))).toEqual(trade);
  });

  it('accepts a team slug and a lone team', () => {
    expect(parseTradeQuery(data, new URLSearchParams('a=cowboys'))).toEqual({ a: 'DAL', b: '', aGives: none, bGives: none });
  });

  it('drops junk, duplicates, other teams\' assets and anything past the limit', () => {
    expect(parseTradeQuery(data, new URLSearchParams('a=nope'))).toBeNull();
    expect(parseTradeQuery(data, new URLSearchParams('a=dal&b=dal'))!.b).toBe('');
    const id = dal.players[0].id;
    const q = `a=dal&b=phi&ag=p${id}.p${id}.px.d-1.p${phi.players[0].id}.<script>`;
    expect(parseTradeQuery(data, new URLSearchParams(q))!.aGives).toEqual({ players: [id], picks: [] });
    const many = dal.players.slice(0, 20).map((p) => `p${p.id}`).join('.');
    const parsed = parseTradeQuery(data, new URLSearchParams(`a=dal&b=phi&ag=${many}`))!;
    expect(parsed.aGives.players.length).toBeLessThanOrEqual(MAX_ASSETS_PER_SIDE);
  });
});

describe('the pick chart', () => {
  it('falls with every pick and never reaches zero', () => {
    for (let n = 2; n <= 224; n++) expect(draftPickCurve(n)).toBeLessThan(draftPickCurve(n - 1));
    expect(draftPickPointValue(224)).toBeGreaterThan(0);
  });

  it('keeps a real premium at the top and real value in the later rounds', () => {
    expect(draftPickPointValue(1)).toBe(3000);
    expect(draftPickPointValue(1) / draftPickPointValue(10)).toBeGreaterThan(2);   // #1 for #10 plus a throw-in must fail
    expect(draftPickPointValue(32)).toBeGreaterThan(500);
    expect(draftPickPointValue(79)).toBeGreaterThan(150);                          // a 3rd-rounder was worth 19
    expect(draftPickPointValue(128)).toBeGreaterThan(40);
  });

  it('lines up with the player curve: a 59 overall is a 5th-round pick, a 65 a 3rd', () => {
    const value = (ovr: number) => basePlayerTradeValue({ age: 28, position: 'LB', overall: ovr, potential: ovr, yearsLeft: 3 });
    expect(Math.ceil(pickNumberForValue(value(59)) / 32)).toBe(5);
    expect(Math.ceil(pickNumberForValue(value(65)) / 32)).toBe(3);
  });

  it('no stack of late picks buys a first-round pick', () => {
    // A team's own 4th through 7th together are worth less than the last pick of round 2.
    const lateRounds = [4, 5, 6, 7].reduce((s, round) => s + draftPickPointValue((round - 1) * 32 + 1), 0);
    expect(lateRounds).toBeLessThan(draftPickPointValue(64));
  });
});

describe('labels', () => {
  it('writes ordinals and pick labels', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
    const owner = team('DAL');
    expect(pickLabel({ id: 1, round: 2, overall: 40, from: 'DAL' }, 2027, owner)).toBe('2027 2nd-round pick, #40');
    expect(pickLabel({ id: 1, round: 2, overall: 40, from: 'NYG' }, 2027, owner)).toBe('2027 2nd-round pick, #40 (via NYG)');
  });

  it('describes a value as the nearest pick', () => {
    expect(pickEquivalent(pickValue({ id: 0, round: 1, overall: 2, from: '' }))).toBe('an early 1st-round pick');
    expect(pickEquivalent(pickValue({ id: 0, round: 2, overall: 60, from: '' }))).toBe('a late 2nd-round pick');
    expect(pickEquivalent(0)).toBe('less than a 7th-round pick');
    expect(pickEquivalent(9000)).toBe('more than the #1 overall pick');
  });
});

describe('carrying a trade into a league', () => {
  const dal = team('DAL');
  const phi = team('PHI');
  // Find a pick swap both teams accept: one pick each, or two for one when the order has no even pair.
  const fair = (() => {
    const sides = (ids: number[]) => [...ids.map((i) => [i]), ...ids.flatMap((i, n) => ids.slice(n + 1).map((j) => [i, j]))];
    for (const x of sides(dal.picks.map((p) => p.id))) for (const y of sides(phi.picks.map((p) => p.id))) {
      const t: Trade = { a: 'DAL', b: 'PHI', aGives: { players: [], picks: x }, bGives: { players: [], picks: y } };
      if (evaluateTrade(data, t)!.verdict === 'fair') return t;
    }
    throw new Error('no fair pick swap between DAL and PHI');
  })();

  it('plans the trade from either team\'s side', () => {
    const asDal = tradeStartPlan(data, fair, 'dal')!;
    expect(asDal.team.abbrev).toBe('DAL');
    expect(asDal.partner.abbrev).toBe('PHI');
    expect(asDal.send.picks.map((p) => p.id)).toEqual(fair.aGives.picks);
    expect(asDal.receive.picks.map((p) => p.id)).toEqual(fair.bGives.picks);
    const asPhi = tradeStartPlan(data, fair, 'PHI')!;
    expect(asPhi.send.picks.map((p) => p.id)).toEqual(fair.bGives.picks);
    expect(asPhi.receive.picks.map((p) => p.id)).toEqual(fair.aGives.picks);
  });

  it('never carries a trade a front office rejected, an empty one, or one for a third team', () => {
    const lopsided: Trade = { a: 'DAL', b: 'PHI', aGives: { players: [topTradeChips(dal, 1)[0].player.id], picks: [] }, bGives: { players: [], picks: [phi.picks[phi.picks.length - 1].id] } };
    expect(tradeStartPlan(data, lopsided, 'DAL')).toBeNull();
    expect(tradeStartPlan(data, lopsided, 'PHI')).toBeNull();
    expect(tradeStartPlan(data, { a: 'DAL', b: 'PHI', aGives: none, bGives: none }, 'DAL')).toBeNull();
    expect(tradeStartPlan(data, fair, 'NYG')).toBeNull();
    expect(tradeStartPlan(data, null, 'DAL')).toBeNull();
  });

  it('writes the assets as a sentence', () => {
    const p = dal.players[0];
    const pk = dal.picks[0];
    expect(assetList({ players: [p], picks: [] }, 2027, dal)).toBe(`${p.pos} ${p.name}`);
    expect(assetList({ players: [p], picks: [pk] }, 2027, dal)).toBe(`${p.pos} ${p.name} and the ${pickLabel(pk, 2027, dal)}`);
    expect(assetList({ players: [], picks: [] }, 2027, dal)).toBe('nothing');
  });
});
