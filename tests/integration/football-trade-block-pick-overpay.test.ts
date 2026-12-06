/**
 * Regression: an AI team must not overpay for an asset on the trading block.
 *
 * Reporter gucci flipflops (#general, Nov 29 2026): "if I trade a 1st round
 * pick say #20, other teams will offer me #10 or higher straight up."
 *
 * The block builder walked the AI team's picks from most valuable down and
 * took the first one under a ceiling of 2.0x what it was getting, so the offer
 * for a #20 pick (873 points) was the best pick it had under 1746: pick #10
 * (1670). Each team now pays at most 97% to 108% of the value coming back.
 */

import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useGameStore, pickTradeValue, playerTradeValue } from '@/lib/engine/store';
import { draftPickPointValue, pickNumberForValue } from '@/lib/engine/tradeValue';
import type { DraftPick, Team } from '@/types';
import { DEFAULT_LEAGUE_SETTINGS } from '@/types';
import { makeFixtureTeams } from './_helpers';

const SEASON = 2026;

/** 32 teams with distinct win totals in pick order: team-0 is worst (projected #1), team-31 best (#32). */
function leagueWithPicks(): Team[] {
  return makeFixtureTeams(32).map((t, i) => {
    const wins = Math.round((i / 31) * 15) + 1;                      // 1..16, worst first
    const picks: DraftPick[] = [1, 2, 3, 4, 5, 6, 7].map(round => ({
      id: `pk-${i}-r${round}`, year: SEASON + 1, round, originalTeamId: t.id, ownerTeamId: t.id,
    }));
    return { ...t, record: { ...t.record, wins, losses: 17 - wins, pointsFor: 300 + i }, draftPicks: picks };
  });
}

/** Projected overall pick behind a value on the chart. */
const slotOf = (value: number) => pickNumberForValue(value);

function solicit(teams: Team[], userTeamId: string, pickId: string, runs: number) {
  const offers: { ratio: number; picks: number[]; firsts: number[] }[] = [];
  const blocked = teams.find(t => t.id === userTeamId)!.draftPicks.find(pk => pk.id === pickId)!;
  const blockedValue = pickTradeValue(blocked, teams);
  for (let r = 0; r < runs; r++) {
    useGameStore.setState({
      players: [], teams, userTeamId, phase: 'regular', week: 5, season: SEASON,
      leagueSettings: { ...DEFAULT_LEAGUE_SETTINGS }, tradeProposals: [],
    } as never);
    useGameStore.getState().solicitTradingBlockProposals([], [pickId], [], true);
    for (const p of useGameStore.getState().tradeProposals.filter(p => p.status === 'pending')) {
      const ai = teams.find(t => t.id === p.proposingTeamId)!;
      const offered = p.offeredPickIds.map(id => ai.draftPicks.find(pk => pk.id === id)!);
      const value = offered.reduce((s, pk) => s + pickTradeValue(pk, teams), 0);
      offers.push({
        ratio: value / blockedValue,
        picks: offered.map(pk => slotOf(pickTradeValue(pk, teams))),
        firsts: offered.filter(pk => pk.round === 1).map(pk => slotOf(pickTradeValue(pk, teams))),
      });
    }
  }
  return { offers, blockedSlot: slotOf(blockedValue), blockedValue };
}

describe('trading block: AI offers for a draft pick', () => {
  let teams: Team[];
  beforeEach(() => { teams = leagueWithPicks(); });

  it('does not offer a clearly better first-round pick straight up for a #20 pick', () => {
    const user = teams[19];                                          // projected pick #20
    const { offers, blockedSlot } = solicit(teams, user.id, `pk-19-r1`, 60);
    expect(blockedSlot).toBe(20);
    expect(offers.length).toBeGreaterThan(40);
    const worst = Math.max(...offers.map(o => o.ratio));
    // Neighbouring first-round picks are close in value (#18 is about 7% above #20), and a team may pay up to
    // 8% over, so a pick two slots up can be a fair straight swap. Three or more slots up is clearly better.
    const betterFirstStraightUp = offers.filter(o => o.picks.length === 1 && o.firsts.length === 1 && o.firsts[0] < blockedSlot - 2);
    console.log(`[block #20] offers ${offers.length}; value offered / value asked: median ${[...offers].sort((a, b) => a.ratio - b.ratio)[offers.length >> 1].ratio.toFixed(2)}, max ${worst.toFixed(2)}; ` +
      `single better 1st straight up: ${betterFirstStraightUp.length} (best was #${Math.min(...betterFirstStraightUp.map(o => o.firsts[0]), 99)})`);
    expect(betterFirstStraightUp.length).toBe(0);
    expect(worst).toBeLessThanOrEqual(1.08 + 1e-9);
  });

  it('still makes offers: none insulting, the best ones near full value', () => {
    const user = teams[19];
    const { offers } = solicit(teams, user.id, `pk-19-r1`, 60);
    expect(offers.length).toBeGreaterThan(40);
    expect(Math.min(...offers.map(o => o.ratio))).toBeGreaterThanOrEqual(0.6 - 1e-9);
    // Picks are lumpy (a team's second-rounder is worth well under half of its first), so not every team can get
    // close with picks alone. The teams drafting just behind #20 can, and do.
    const near = offers.filter(o => o.ratio >= 0.85).length;
    expect(near / offers.length).toBeGreaterThan(0.3);
  });

  it('holds for an early pick and a late pick too', () => {
    for (const idx of [4, 29]) {
      const { offers } = solicit(teams, teams[idx].id, `pk-${idx}-r1`, 40);
      expect(offers.length).toBeGreaterThan(5);
      expect(Math.max(...offers.map(o => o.ratio))).toBeLessThanOrEqual(1.08 + 1e-9);
    }
  });

  describe('pick value when the standings say little', () => {
    const first = (ts: Team[], i: number) => pickTradeValue({ id: 'x', year: SEASON + 1, round: 1, originalTeamId: ts[i].id, ownerTeamId: ts[i].id }, ts);

    it('gives every first-round pick the same value when every team is 0-0', () => {
      const ts = teams.map(t => ({ ...t, record: { ...t.record, wins: 0, losses: 0 } }));
      const values = ts.map((_, i) => first(ts, i));
      expect(new Set(values).size).toBe(1);                         // it was 3000 for the first team in the file down to 400 for the last
      expect(values[0]).toBeLessThanOrEqual(draftPickPointValue(16)); // the middle of the round
      expect(values[0]).toBeGreaterThanOrEqual(draftPickPointValue(17));
    });

    it('moves a pick only a little after one game', () => {
      const ts = teams.map((t, i) => ({ ...t, record: { ...t.record, wins: i % 2, losses: 1 - (i % 2) } }));
      const loser = first(ts, 0), winner = first(ts, 1);
      expect(loser).toBeGreaterThan(winner);
      expect(loser / winner).toBeLessThan(1.25);                    // it was 3000 against 1060
    });

    it('is the standings order once the season is well along, worst team first', () => {
      const values = teams.map((_, i) => first(teams, i));          // 17 games each in this fixture
      for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
      // Teams are tied in pairs in this fixture, so the ends sit half a slot inside #1 and #32.
      expect(values[0]).toBeGreaterThan(draftPickPointValue(2));
      expect(values[31]).toBeLessThan(draftPickPointValue(31));
      expect(values[0] / values[31]).toBeGreaterThan(4);            // the top of the draft still carries a real premium
    });

    it('gives tied teams the same value', () => {
      const ts = teams.map((t, i) => ({ ...t, record: { ...t.record, wins: i < 16 ? 5 : 12, losses: i < 16 ? 12 : 5 } }));
      expect(first(ts, 0)).toBe(first(ts, 15));
      expect(first(ts, 16)).toBe(first(ts, 31));
      expect(first(ts, 0)).toBeGreaterThan(first(ts, 16));
    });
  });
});

/**
 * The same cap in a real league, for players as well as picks. Measured on the
 * 2026 roster file before the fix, over 42 different asks: 41% of all offers
 * paid more than 1.10x the value coming back, and the richest paid 1.99x.
 */
describe('trading block: AI offers in a full league', () => {
  const st = () => useGameStore.getState();
  beforeAll(async () => {
    const root = path.resolve(__dirname, '../../public');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = path.join(root, String(url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
      return new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    await st().newLeague('', '/rosters/FBGM_NFL_Roster_2026_Updated.json', 'regular', true);
  }, 600_000);

  it('never pays more than 1.08x for a player or a pick, and still sends offers', () => {
    const s0 = st();
    const user = [...s0.teams].sort((a, b) => a.record.wins - b.record.wins)[16];
    const roster = s0.players.filter(p => p.teamId === user.id && !p.retired).sort((a, b) => playerTradeValue(b) - playerTradeValue(a));
    const first = user.draftPicks.filter(pk => pk.round === 1).sort((a, b) => a.year - b.year)[0];
    const asks: [string[], string[]][] = [[[roster[0].id], []], [[roster[4].id], []], [[roster[14].id], []], [[], [first.id]], [[roster[9].id], [first.id]]];
    for (const [playerIds, pickIds] of asks) {
      for (const seekPicks of [true, false]) {
        const ratios: number[] = [];
        for (let run = 0; run < 6; run++) {
          useGameStore.setState({ ...s0, isSpectator: false, userTeamId: user.id, tradeProposals: [], phase: 'regular', week: 6 } as never);
          st().solicitTradingBlockProposals(playerIds, pickIds, [], seekPicks);
          const s = st();
          const pickValue = (teamId: string, id: string) => pickTradeValue(s.teams.find(t => t.id === teamId)!.draftPicks.find(pk => pk.id === id)!, s.teams, s.draftPickOrder);
          const playerValue = (id: string) => playerTradeValue(s.players.find(p => p.id === id)!);
          const asked = playerIds.reduce((a, id) => a + playerValue(id), 0) + pickIds.reduce((a, id) => a + pickValue(user.id, id), 0);
          for (const p of s.tradeProposals.filter(x => x.status === 'pending')) {
            const offered = p.offeredPlayerIds.reduce((a, id) => a + playerValue(id), 0) + p.offeredPickIds.reduce((a, id) => a + pickValue(p.proposingTeamId, id), 0);
            ratios.push(offered / asked);
          }
        }
        expect(ratios.length).toBeGreaterThanOrEqual(12);            // 6 asks: at least two offers each (it was 8 each when measured)
        expect(Math.max(...ratios)).toBeLessThanOrEqual(1.08 + 1e-9);
        expect(Math.min(...ratios)).toBeGreaterThanOrEqual(0.6 - 1e-9);
      }
    }
  }, 120_000);
});
