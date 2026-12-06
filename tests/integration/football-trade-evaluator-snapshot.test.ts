// Pins executeTrade's verdicts before and after the trade evaluator was pulled
// out of it (GM Trade Calls spec §5.1). A seeded generator builds a few hundred
// offers across league states that reach every rejection: deadline, playoffs,
// a spent pick, value, cap, roster integrity, and a missing team. For each
// offer the test records executeTrade's { success, reason }, plus a fingerprint
// of both rosters after a trade goes through, then puts the league back.
// The committed snapshot was written by the code before the extraction; the
// same snapshot has to pass after it.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useGameStore } from '@/lib/engine/store';
import type { Player, Team } from '@/types';

const root = path.resolve(__dirname, '../../public');
const st = () => useGameStore.getState();

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

type Offer = {
  counterpartTeamId: string;
  sendPlayerIds: string[];
  sendPickIds: string[];
  receivePlayerIds: string[];
  receivePickIds: string[];
  skipValueCheck?: boolean;
  forceGodMode?: boolean;
};

type GameState = ReturnType<typeof st>;

function pickSome<T>(rng: () => number, list: T[], max: number): T[] {
  const n = Math.floor(rng() * (max + 1));
  const pool = [...list];
  const out: T[] = [];
  for (let i = 0; i < n && pool.length > 0; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

function randomOffer(rng: () => number, s: GameState): Offer {
  const user = s.teams.find(t => t.id === s.userTeamId)!;
  const others = s.teams.filter(t => t.id !== s.userTeamId);
  const ai = others[Math.floor(rng() * others.length)];
  const roster = (t: Team) => s.players.filter(p => p.teamId === t.id && !p.retired);
  // Lean toward the better players so a fair share of offers are close calls.
  const byValue = (ps: Player[]) => [...ps].sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 25);
  const offer: Offer = {
    counterpartTeamId: rng() < 0.02 ? 'no-such-team' : ai.id,
    sendPlayerIds: pickSome(rng, byValue(roster(user)), 3).map(p => p.id),
    sendPickIds: pickSome(rng, user.draftPicks, 2).map(pk => pk.id),
    receivePlayerIds: pickSome(rng, byValue(roster(ai)), 2).map(p => p.id),
    receivePickIds: pickSome(rng, ai.draftPicks, 2).map(pk => pk.id),
  };
  if (rng() < 0.03) offer.sendPlayerIds.push('ghost-player');
  if (rng() < 0.03) offer.receivePickIds.push('ghost-pick');
  if (rng() < 0.15) offer.skipValueCheck = true;
  if (rng() < 0.05) offer.forceGodMode = true;
  return offer;
}

/** What changed hands, in a form that does not depend on random ids or news text. */
function fingerprint(s: GameState, counterpartTeamId: string) {
  const team = (id: string) => s.teams.find(t => t.id === id)!;
  const side = (t: Team) => ({
    roster: t.roster.length,
    practiceSquad: (t.practiceSquad ?? []).length,
    picks: t.draftPicks.map(pk => `${pk.year}-${pk.round}-${pk.originalTeamId}`).sort().join(','),
    payroll: Math.round(t.totalPayroll * 100) / 100,
    deadCap: (t.deadCap ?? []).length,
    approval: t.approval ? `${t.approval.fanApproval}/${t.approval.ownerApproval}` : null,
  });
  return {
    user: side(team(s.userTeamId)),
    ai: side(team(counterpartTeamId)),
    draftOrder: s.draftOrder.join(','),
    resigning: s.resigningPlayers.length,
  };
}

const runOffer = (o: Offer) =>
  st().executeTrade(o.sendPlayerIds, o.sendPickIds, o.receivePlayerIds, o.receivePickIds, o.counterpartTeamId, o.skipValueCheck, o.forceGodMode);

let base: GameState;
// Each scenario changes a few fields of the fresh league, then gets a batch of offers.
const scenarios: { name: string; count: number; setup: (s: GameState) => Partial<GameState> }[] = [
  { name: 'regular week 1', count: 140, setup: () => ({}) },
  { name: 'deadline passed', count: 25, setup: s => ({ week: (s.leagueSettings?.tradeDeadlineWeek ?? 9) + 2 }) },
  { name: 'last week before the deadline closes', count: 25, setup: s => ({ week: (s.leagueSettings?.tradeDeadlineWeek ?? 9) + 1 }) },
  { name: 'playoffs', count: 20, setup: () => ({ phase: 'playoffs' }) },
  {
    name: 'user over the cap',
    count: 60,
    setup: s => ({ teams: s.teams.map(t => (t.id === s.userTeamId ? { ...t, totalPayroll: t.salaryCap + 5 } : t)) }),
  },
  {
    name: 'user just under the cap',
    count: 60,
    setup: s => ({ teams: s.teams.map(t => (t.id === s.userTeamId ? { ...t, totalPayroll: t.salaryCap - 3 } : t)) }),
  },
  {
    // A corrupted save where two players share an id: trades touching it must be blocked.
    name: 'duplicate player ids',
    count: 40,
    setup: s => {
      const dupes = s.teams.flatMap(t => t.roster.slice(0, 6)).map(id => s.players.find(p => p.id === id)!);
      return { players: [...s.players, ...dupes.map(p => ({ ...p }))] };
    },
  },
  {
    // Picks already used in a draft are stamped with the player taken.
    name: 'used picks on the books',
    count: 40,
    setup: s => ({
      teams: s.teams.map(t => ({
        ...t,
        draftPicks: t.draftPicks.map(pk => (pk.round <= 2 && pk.year === s.season + 1 ? { ...pk, playerId: 'drafted' } : pk)),
      })),
    }),
  },
  { name: 'free agency (this season\'s picks still open)', count: 40, setup: () => ({ phase: 'freeAgency' }) },
  { name: 'resigning', count: 30, setup: () => ({ phase: 'resigning' }) },
];

describe('executeTrade verdicts (snapshot taken before the evaluator extraction)', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = path.join(root, String(url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
      return new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    // newLeague rolls ratings and contracts with Math.random; seed it so the league is the same every run.
    vi.spyOn(Math, 'random').mockImplementation(seeded(20261205));
    await st().newLeague('', '/rosters/FBGM_NFL_Roster_2026_Updated.json', 'regular', true);
    vi.restoreAllMocks();
    // Play as the first team; the spectator league has no user team.
    useGameStore.setState({ userTeamId: st().teams[0].id });
    base = st();
  }, 300_000);

  it('matches the recorded verdicts', async () => {
    const rng = seeded(7);
    const lines: string[] = [];
    for (const sc of scenarios) {
      useGameStore.setState(base, true);
      useGameStore.setState(sc.setup(base));
      const scenarioState = st();
      for (let i = 0; i < sc.count; i++) {
        const offer = randomOffer(rng, scenarioState);
        const result = runOffer(offer);
        let line = `${sc.name} #${i}: ${result.success ? 'ok' : `no: ${result.reason}`}`;
        if (result.success) {
          line += ` ${JSON.stringify(fingerprint(st(), offer.counterpartTeamId))}`;
          useGameStore.setState(scenarioState, true);
        }
        lines.push(line);
      }
    }
    useGameStore.setState(base, true);

    // Every kind of outcome should show up, or the snapshot proves less than it looks.
    const text = lines.join('\n');
    for (const needle of [
      ': ok', 'Trade deadline has passed', 'No trades during playoffs', 'Team not found',
      'That draft pick has already been used', 'Trade value too low', 'over the cap', 'shed salary', 'Roster data error',
    ]) {
      expect(text, needle).toContain(needle);
    }
    await expect(text + '\n').toMatchFileSnapshot('./__snapshots__/football-trade-evaluator-snapshot.txt');
  });
});
