/**
 * OPOY/DPOY formula rebalance (P1 — 2026-09-22, obungaloo #general).
 *
 * Reported: "it seems to be impossible for a wr or db to win opoy/dpoy."
 * Root causes fixed in awards.ts:
 *  - opoyScore counted pass + rush + receiving yards as one raw total, so RBs
 *    (rush AND receiving) always outscored WRs (receiving only). Now it's a
 *    receiver-vs-runner battle: receivingYards*1.2 + rushYards + recTD*30 + rushTD*25.
 *  - dpoyScore weighted sacks at 8 but INT at 7 / PD at 2, burying shutdown
 *    corners. Now INT is 12 and PD is 4 so an 8-INT/15-PD CB can match a DL.
 *
 * These guard the intended competitiveness without over-correcting (RBs and DLs
 * must still be able to win with dominant lines).
 */
import { describe, it, expect } from 'vitest';
import { opoyScore, dpoyScore, makeDpoyScorer, computeSeasonAwards, computeAwardRaces } from '@/lib/engine/awards';
import type { LeagueState } from '@/types';
import type { Player, Position, Team } from '@/types';

function makePlayer(id: string, position: Position, stats: Partial<Player['stats']>, teamId = 't1'): Player {
  return {
    id, firstName: 'Test', lastName: id, position, age: 26, experience: 4,
    ratings: { overall: 88, speed: 88, strength: 88, agility: 88, awareness: 88,
      stamina: 88, throwing: 88, catching: 88, carrying: 88, blocking: 88,
      tackling: 88, coverage: 88, passRush: 88, kicking: 88 },
    potential: 88, ratingHistory: [],
    stats: {
      passYards: 0, passTDs: 0, interceptions: 0, rushYards: 0, rushTDs: 0,
      receivingYards: 0, receivingTDs: 0, receptions: 0, tackles: 0, sacks: 0,
      defensiveINTs: 0, tacklesForLoss: 0, passDeflections: 0, forcedFumbles: 0,
      ...stats,
    } as Player['stats'],
    careerStats: {} as Player['careerStats'], contract: {} as Player['contract'],
    teamId, draftYear: null, draftPick: null, retired: false, injury: null, onIR: false,
  } as unknown as Player;
}

const teams: Team[] = [{ id: 't1', record: { wins: 11 } } as unknown as Team];

describe('OPOY formula rebalance', () => {
  it('lets a standout WR win over a merely good dual-threat RB', () => {
    // A monster WR year (1600 rec / 15 TD) should now beat a good-not-elite RB.
    const wr = makePlayer('wr', 'WR', { receivingYards: 1600, receivingTDs: 15 });
    const rb = makePlayer('rb', 'RB', { rushYards: 1400, rushTDs: 12, receivingYards: 250, receivingTDs: 1 });
    expect(opoyScore(wr)).toBeGreaterThan(opoyScore(rb));
  });

  it('makes the reported comparable WR competitive with a dual-threat RB', () => {
    // The reported case: 1400 rec / 12 TD WR vs 1500 rush / 300 rec / 15 TD RB.
    // Under the old raw-total formula the WR (1760) trailed the RB (2250) by ~22%
    // — effectively unwinnable. The rebalance must close that to a competitive
    // margin (within 15%) so a slightly better WR year flips it.
    const wr = makePlayer('wr', 'WR', { receivingYards: 1400, receivingTDs: 12 });
    const rb = makePlayer('rb', 'RB', { rushYards: 1500, rushTDs: 12, receivingYards: 300, receivingTDs: 3 });
    expect(opoyScore(wr) / opoyScore(rb)).toBeGreaterThan(0.85);
  });

  it('still lets a truly dominant RB win over an average WR', () => {
    const eliteRb = makePlayer('rb', 'RB', { rushYards: 2000, rushTDs: 20, receivingYards: 600, receivingTDs: 4 });
    const avgWr = makePlayer('wr', 'WR', { receivingYards: 1000, receivingTDs: 7 });
    expect(opoyScore(eliteRb)).toBeGreaterThan(opoyScore(avgWr));
  });

  it('ignores pass yards (OPOY excludes QBs by design)', () => {
    const trickPlay = makePlayer('wr', 'WR', { receivingYards: 1200, receivingTDs: 10, passYards: 500, passTDs: 5 });
    const clean = makePlayer('wr2', 'WR', { receivingYards: 1200, receivingTDs: 10 });
    expect(opoyScore(trickPlay)).toBe(opoyScore(clean));
  });
});

describe('DPOY formula rebalance', () => {
  // NOTE: the 2026-09-22 flat INT/PD bump is SUPERSEDED by the 2026-10-02
  // position-aware rewrite (obungaloo via Commish). Under position branches a
  // sack-heavy DL reclaims the mid-range from a comparable shutdown CB; a CB
  // now needs a genuinely elite ball-production season to win (see the
  // position-aware describe block below).
  it('lets a sack-heavy DL edge a comparable shutdown CB', () => {
    // 8 INT / 15 PD / 60 TKL CB vs 10-sack / 55-TKL / 12-TFL DL.
    const cb = makePlayer('cb', 'CB', { defensiveINTs: 8, passDeflections: 15, tackles: 60 });
    const dl = makePlayer('dl', 'DL', { sacks: 10, tackles: 55, tacklesForLoss: 12, forcedFumbles: 2 });
    expect(dpoyScore(dl, teams)).toBeGreaterThan(dpoyScore(cb, teams));
  });

  it('still lets a monster pass-rusher win over an average CB', () => {
    const eliteDl = makePlayer('dl', 'DL', { sacks: 18, tackles: 65, tacklesForLoss: 22, forcedFumbles: 5 });
    const avgCb = makePlayer('cb', 'CB', { defensiveINTs: 3, passDeflections: 8, tackles: 55 });
    expect(dpoyScore(eliteDl, teams)).toBeGreaterThan(dpoyScore(avgCb, teams));
  });
});

/**
 * DPOY position-aware scoring (P1 — 2026-10-02, obungaloo via Commish).
 *
 * Reported: "now that DPOY shows correctly, why does a CB with 4 INTs win it
 * over a DL with 17 sacks?" Root cause: dpoyScore() used one flat formula for
 * all defensive positions. Fix: position branches mirroring droyScore() —
 *   DL/LB: sacks*10 + TFL*3 + tackles*0.4 + FF*4 + winBonus
 *   CB/S:  INTs*9 + PD*3 + tackles*0.3 + FF*4 + winBonus
 */
describe('DPOY position-aware scoring', () => {
  it('always ranks a 17-sack DL above a 4-INT CB, all else equal', () => {
    const dl = makePlayer('dl', 'DL', { sacks: 17, tackles: 50, tacklesForLoss: 15, forcedFumbles: 3 });
    const cb = makePlayer('cb', 'CB', { defensiveINTs: 4, passDeflections: 12, tackles: 50, forcedFumbles: 3 });
    expect(dpoyScore(dl, teams)).toBeGreaterThan(dpoyScore(cb, teams));
  });

  it('lets a genuinely elite ball-hawk CB beat a modest DL', () => {
    // Historic corner season (9 INT / 20 PD) still takes it over a so-so rusher.
    const eliteCb = makePlayer('cb', 'CB', { defensiveINTs: 9, passDeflections: 20, tackles: 65, forcedFumbles: 3 });
    const modestDl = makePlayer('dl', 'DL', { sacks: 6, tackles: 45, tacklesForLoss: 8, forcedFumbles: 1 });
    expect(dpoyScore(eliteCb, teams)).toBeGreaterThan(dpoyScore(modestDl, teams));
  });

  it('scores identical raw stat lines differently by position (tie-breaker)', () => {
    // Same stat bag, different position: DL is credited for the sacks, the CB
    // is credited for the INTs/PDs — the formula must not treat them alike.
    const bag = { sacks: 8, defensiveINTs: 5, passDeflections: 10, tackles: 55, tacklesForLoss: 9, forcedFumbles: 2 };
    const dl = makePlayer('dl', 'DL', bag);
    const cb = makePlayer('cb', 'CB', bag);
    expect(dpoyScore(dl, teams)).not.toBe(dpoyScore(cb, teams));
  });
});

/**
 * DPOY position-group balance (2026-12-24, in-game feedback via Commish).
 *
 * Reported: DPOY only ever goes to pass rushers; CBs, safeties and linebackers
 * should be able to win it. Measured over 80 simulated seasons, a DL won all
 * 80. makeDpoyScorer() now measures each position against the top 10 at that
 * position in the same league and scales the lower-scoring groups up most of
 * the way (see awards.ts). dpoyScore() on its own is still the plain formula.
 */
describe('DPOY position-group balance', () => {
  // A league shaped like the sim's output: rushers pile up the most raw
  // points, then corners, then safeties and linebackers.
  const field = (): Player[] => {
    const out: Player[] = [];
    for (let i = 0; i < 12; i++) {
      out.push(makePlayer(`dl${i}`, 'DL', { sacks: 13 - i * 0.5, tacklesForLoss: 17 - i * 0.5, tackles: 55, forcedFumbles: 1 }, 'avg'));
      out.push(makePlayer(`lb${i}`, 'LB', { tackles: 120 - i * 4, sacks: 2, tacklesForLoss: 9, passDeflections: 2 }, 'avg'));
      out.push(makePlayer(`cb${i}`, 'CB', { defensiveINTs: 4, passDeflections: 24 - i, tackles: 45 }, 'avg'));
      out.push(makePlayer(`s${i}`, 'S', { defensiveINTs: 3, passDeflections: 11 - i * 0.5, tackles: 75 }, 'avg'));
    }
    return out;
  };
  const leagueTeams = [{ id: 'avg', record: { wins: 9 } }, { id: 't1', record: { wins: 9 } }] as unknown as Team[];
  const winnerOf = (players: Player[]) => {
    const score = makeDpoyScorer(players, leagueTeams);
    return [...players].sort((a, b) => score(b) - score(a))[0].id;
  };

  it('a linebacker far ahead of the other linebackers beats a good-but-ordinary top rusher', () => {
    const star = makePlayer('starLB', 'LB', { tackles: 165, sacks: 5, tacklesForLoss: 14, defensiveINTs: 2, passDeflections: 6, forcedFumbles: 3 });
    const players = [...field(), star];
    expect(winnerOf(players)).toBe('starLB');
    // Without the balance the plain formula still hands it to a DL.
    const plain = [...players].sort((a, b) => dpoyScore(b, leagueTeams) - dpoyScore(a, leagueTeams))[0];
    expect(plain.position).toBe('DL');
  });

  it('a ball-hawk safety can win it', () => {
    const star = makePlayer('starS', 'S', { defensiveINTs: 9, passDeflections: 14, tackles: 85, forcedFumbles: 1 });
    expect(winnerOf([...field(), star])).toBe('starS');
  });

  it('a shutdown corner can win it', () => {
    const star = makePlayer('starCB', 'CB', { defensiveINTs: 9, passDeflections: 30, tackles: 50 });
    expect(winnerOf([...field(), star])).toBe('starCB');
  });

  it('a dominant pass rusher still beats merely good seasons everywhere else', () => {
    const rusher = makePlayer('starDL', 'DL', { sacks: 19, tacklesForLoss: 24, tackles: 60, forcedFumbles: 4 });
    const goodLb = makePlayer('goodLB', 'LB', { tackles: 135, sacks: 3, tacklesForLoss: 10, passDeflections: 3 });
    const goodS = makePlayer('goodS', 'S', { defensiveINTs: 5, passDeflections: 12, tackles: 80 });
    expect(winnerOf([...field(), rusher, goodLb, goodS])).toBe('starDL');
  });

  it('with no standout, the award still goes to a pass rusher', () => {
    const top = winnerOf(field());
    expect(top.startsWith('dl')).toBe(true);
  });

  it('a 17-sack DL still beats a 4-INT corner (the 2026-10-02 report)', () => {
    const dl = makePlayer('dl17', 'DL', { sacks: 17, tackles: 50, tacklesForLoss: 15, forcedFumbles: 3 });
    const cb = makePlayer('cb4', 'CB', { defensiveINTs: 4, passDeflections: 12, tackles: 50, forcedFumbles: 3 });
    const score = makeDpoyScorer([...field(), dl, cb], leagueTeams);
    expect(score(dl)).toBeGreaterThan(score(cb));
  });

  it('never scales a position with almost no stats into the lead', () => {
    // A league whose safeties recorded next to nothing: the cap keeps a
    // two-tackle safety from being multiplied past real production.
    const players = field().filter(p => p.position !== 'S');
    const emptyS = makePlayer('emptyS', 'S', { tackles: 2 });
    const score = makeDpoyScorer([...players, emptyS], leagueTeams);
    expect(score(emptyS)).toBeLessThan(score(players.find(p => p.id === 'dl11')!));
    expect(Number.isFinite(score(emptyS))).toBe(true);
  });

  it('copes with an empty league', () => {
    const lone = makePlayer('lone', 'LB', { tackles: 10 });
    expect(makeDpoyScorer([], leagueTeams)(lone)).toBe(dpoyScore(lone, leagueTeams));
  });

  it('season award and award race agree on the leader', () => {
    const star = makePlayer('starLB', 'LB', { tackles: 165, sacks: 5, tacklesForLoss: 14, defensiveINTs: 2, passDeflections: 6, forcedFumbles: 3, gamesPlayed: 17 });
    const players = [...field().map(p => ({ ...p, stats: { ...p.stats, gamesPlayed: 17 } })), star];
    const state = { players, teams: leagueTeams, season: 2026 } as unknown as LeagueState;
    const won = computeSeasonAwards(state).find(a => a.award === 'Defensive POY');
    expect(won?.playerId).toBe('starLB');
    expect(computeAwardRaces(state).dpoy[0].playerId).toBe('starLB');
  });
});
