import { describe, it, expect } from 'vitest';
import oddsSnapshot from '@/../apps/bs-basketball/src/lib/data/predictions/nba-latest.json';
import { HOME_COURT, hostsGame, ratingUncertainty, winProb } from '@/../apps/bs-basketball/src/lib/predictions/gameModel';
import {
  CONFS,
  FINALS,
  SLOT_IDS,
  decodeScenario,
  defaultOrder,
  encodeScenario,
  finalsOrder,
  gameWinProb,
  matchupWinProb,
  moveTeam,
  pickFavorites,
  resolveBracket,
  sameOrder,
  seriesFromGames,
  seriesOdds,
  simRest,
  slotId,
  titleChances,
  type Conf,
  type MachineTeam,
  type Picks,
} from '@/../apps/bs-basketball/src/lib/predictions/playoffMachine';

/**
 * BS Hoops playoff machine (/predictions/playoff-machine): seeding, the play-in,
 * what happens to later picks when an earlier one changes, and that a finished
 * bracket always has exactly one champion. Runs on the committed odds snapshot,
 * the same shape the page gets from getNbaOdds().
 */

type SnapTeam = {
  abbrev: string; slug: string; city: string; name: string; color: string; conference: Conf;
  record: string; rating: number; playoffRating?: number; projectedWins: number; playoffs: number; champion: number;
};
const gamesPlayed = (record: string) => record.split('-').reduce((sum, n) => sum + (Number(n) || 0), 0);
const teams: MachineTeam[] = (oddsSnapshot as { teams: SnapTeam[] }).teams.map(t => ({
  abbrev: t.abbrev, slug: t.slug, city: t.city, name: t.name, color: t.color, conference: t.conference,
  record: t.record, projectedWins: t.projectedWins, rating: t.playoffRating ?? t.rating,
  ratingSd: ratingUncertainty(gamesPlayed(t.record)),
  playoffs: t.playoffs, champion: t.champion,
}));
const by = new Map(teams.map(t => [t.abbrev, t]));
const order = defaultOrder(teams);
/** The same league with every rating taken as exact, for checks against the plain game model. */
const sureTeams: MachineTeam[] = teams.map(t => ({ ...t, ratingSd: 0 }));

/** Seeded generator so a failing bracket can be replayed. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const id = slotId;
const pick = (picks: Picks, slot: string, winner: string): Picks => ({ ...picks, [slot]: { winner } });

describe('playoff machine: game model', () => {
  it('gives home court 2-2-1-1-1', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(hostsGame)).toEqual([true, true, false, false, true, false, true]);
  });

  it('makes an even matchup a coin flip on a neutral floor and favors the home team otherwise', () => {
    expect(winProb(0)).toBeCloseTo(0.5, 10);
    expect(gameWinProb(0, 0)).toBeGreaterThan(0.5);
    expect(gameWinProb(3, 0)).toBeGreaterThan(gameWinProb(0, 0));
    // A matchup and its mirror image cover every outcome.
    expect(gameWinProb(2, -1) + (1 - gameWinProb(2, -1))).toBeCloseTo(1, 10);
  });

  it('adds up a best-of-seven to exactly one', () => {
    for (const [pHome, pRoad] of [[0.5, 0.5], [0.7, 0.55], [0.35, 0.2], [0.99, 0.9]]) {
      const s = seriesFromGames(pHome, pRoad);
      const total = [...s.hiIn, ...s.loIn].reduce((a, b) => a + b, 0);
      expect(total).toBeCloseTo(1, 10);
      expect(s.win).toBeCloseTo(s.hiIn.reduce((a, b) => a + b, 0), 10);
    }
    expect(seriesFromGames(0.5, 0.5).win).toBeCloseTo(0.5, 10);
    // 0.5^4 to sweep, either way.
    expect(seriesFromGames(0.5, 0.5).hiIn[0]).toBeCloseTo(1 / 16, 10);
  });

  it('plays the home games in the right order', () => {
    // If the home team wins every game, the team with home court wins in seven (it hosts four of the seven).
    const s = seriesFromGames(1, 0);
    expect(s.hiIn).toEqual([0, 0, 0, 1]);
    // A team that never loses sweeps.
    expect(seriesFromGames(1, 1).hiIn).toEqual([1, 0, 0, 0]);
    expect(seriesFromGames(0, 0).loIn).toEqual([1, 0, 0, 0]);
  });

  it('makes a series more lopsided than one game', () => {
    const one = gameWinProb(4, 0);
    expect(seriesOdds(4, 0).win).toBeGreaterThan(one);
    expect(seriesOdds(-4, 0).win).toBeLessThan(gameWinProb(-4, 0));
  });
});

describe('playoff machine: standings', () => {
  it('starts each conference from 15 teams in projected order', () => {
    for (const c of CONFS) {
      expect(order[c]).toHaveLength(15);
      expect(new Set(order[c]).size).toBe(15);
      for (const a of order[c]) expect(by.get(a)?.conference).toBe(c);
      const wins = order[c].map(a => by.get(a)!.projectedWins);
      expect(wins).toEqual([...wins].sort((x, y) => y - x));
    }
  });

  it('moves one team and shifts the teams between', () => {
    const moved = moveTeam(order, 'East', 11, 2);
    expect(moved.East[2]).toBe(order.East[11]);
    expect(moved.East.slice(3, 12)).toEqual(order.East.slice(2, 11));
    expect(moved.East.slice(0, 2)).toEqual(order.East.slice(0, 2));
    expect(moved.East.slice(12)).toEqual(order.East.slice(12));
    expect([...moved.East].sort()).toEqual([...order.East].sort());
    expect(moved.West).toBe(order.West);
    // Out-of-range and no-op moves change nothing.
    expect(moveTeam(order, 'East', 3, 3)).toBe(order);
    expect(moveTeam(order, 'East', 0, 15)).toBe(order);
    expect(sameOrder(order, moved)).toBe(false);
    expect(sameOrder(order, moveTeam(moved, 'East', 2, 11))).toBe(true);
  });
});

describe('playoff machine: seeding', () => {
  const b = resolveBracket(teams, order, {});

  it('has 21 matchups: three play-in games and seven series a conference, plus the Finals', () => {
    expect(SLOT_IDS).toHaveLength(21);
    expect(Object.keys(b.matchups).sort()).toEqual([...SLOT_IDS].sort());
    expect(SLOT_IDS.filter(s => b.matchups[s].bestOf === 1)).toHaveLength(6);
    expect(b.decided).toBe(0);
    expect(b.champion).toBeNull();
  });

  it('pairs 7 with 8 and 9 with 10 in the play-in, the better place hosting', () => {
    for (const c of CONFS) {
      const s = order[c];
      expect(b.matchups[id(c, 'pi78')]).toMatchObject({ home: { abbrev: s[6], seed: 7 }, away: { abbrev: s[7], seed: 8 }, bestOf: 1 });
      expect(b.matchups[id(c, 'pi910')]).toMatchObject({ home: { abbrev: s[8], seed: 9 }, away: { abbrev: s[9], seed: 10 }, bestOf: 1 });
      expect(b.matchups[id(c, 'pi8')]).toMatchObject({ home: null, away: null, homeWin: null });
    }
  });

  it('pairs the first round 1v8, 4v5, 3v6, 2v7 with the better seed at home', () => {
    for (const c of CONFS) {
      const s = order[c];
      expect(b.matchups[id(c, 'r1b')]).toMatchObject({ home: { abbrev: s[3], seed: 4 }, away: { abbrev: s[4], seed: 5 }, bestOf: 7 });
      expect(b.matchups[id(c, 'r1c')]).toMatchObject({ home: { abbrev: s[2], seed: 3 }, away: { abbrev: s[5], seed: 6 } });
      // 1 and 2 wait for the play-in.
      expect(b.matchups[id(c, 'r1a')]).toMatchObject({ home: { abbrev: s[0], seed: 1 }, away: null, homeWin: null });
      expect(b.matchups[id(c, 'r1d')]).toMatchObject({ home: { abbrev: s[1], seed: 2 }, away: null, homeWin: null });
      expect(b.seeds[c]).toEqual([...s.slice(0, 6), null, null]);
    }
  });

  it('shows a win chance between 0 and 1 wherever both teams are known', () => {
    for (const m of Object.values(b.matchups)) {
      if (m.home && m.away) {
        expect(m.homeWin).toBeGreaterThan(0);
        expect(m.homeWin).toBeLessThan(1);
      } else {
        expect(m.homeWin).toBeNull();
      }
    }
  });

  it('does not reseed: 1/8 meets 4/5 and 3/6 meets 2/7', () => {
    const s = order.East;
    let picks: Picks = {};
    picks = pick(picks, id('East', 'pi78'), s[6]);
    picks = pick(picks, id('East', 'pi910'), s[8]);
    picks = pick(picks, id('East', 'pi8'), s[7]);
    // Upsets everywhere: 8 over 1, 5 over 4, 6 over 3, 7 over 2.
    picks = pick(picks, id('East', 'r1a'), s[7]);
    picks = pick(picks, id('East', 'r1b'), s[4]);
    picks = pick(picks, id('East', 'r1c'), s[5]);
    picks = pick(picks, id('East', 'r1d'), s[6]);
    const r = resolveBracket(teams, order, picks);
    // The 5 seed has home court over the 8 seed; the 6 over the 7.
    expect(r.matchups[id('East', 'sfa')]).toMatchObject({ home: { abbrev: s[4], seed: 5 }, away: { abbrev: s[7], seed: 8 } });
    expect(r.matchups[id('East', 'sfb')]).toMatchObject({ home: { abbrev: s[5], seed: 6 }, away: { abbrev: s[6], seed: 7 } });
  });
});

describe('playoff machine: play-in', () => {
  const c: Conf = 'West';
  const [s7, s8, s9, s10] = order[c].slice(6, 10);

  /** Play the three games with the given results and return the bracket. */
  function playIn(w78: string, w910: string, w8: string) {
    let picks: Picks = {};
    picks = pick(picks, id(c, 'pi78'), w78);
    picks = pick(picks, id(c, 'pi910'), w910);
    picks = pick(picks, id(c, 'pi8'), w8);
    return resolveBracket(teams, order, picks);
  }

  it('sends the loser of 7/8 home to host the winner of 9/10', () => {
    let picks = pick({}, id(c, 'pi78'), s8);
    expect(resolveBracket(teams, order, picks).matchups[id(c, 'pi8')]).toMatchObject({ home: { abbrev: s7, seed: 7 }, away: null });
    picks = pick(picks, id(c, 'pi910'), s10);
    const m = resolveBracket(teams, order, picks).matchups[id(c, 'pi8')];
    expect(m).toMatchObject({ home: { abbrev: s7, seed: 7 }, away: { abbrev: s10, seed: 10 } });
    const sure = resolveBracket(sureTeams, order, picks).matchups[id(c, 'pi8')];
    expect(sure.homeWin).toBeCloseTo(gameWinProb(by.get(s7)!.rating, by.get(s10)!.rating), 8);
  });

  it('resolves all eight ways the play-in can go', () => {
    for (const w78 of [s7, s8]) {
      const l78 = w78 === s7 ? s8 : s7;
      for (const w910 of [s9, s10]) {
        for (const w8 of [l78, w910]) {
          const b = playIn(w78, w910, w8);
          // The 7/8 winner is the 7 seed and plays the 2 seed; the last game decides the 8 seed, who plays the 1.
          expect(b.seeds[c].slice(6)).toEqual([w78, w8]);
          expect(b.matchups[id(c, 'r1d')]).toMatchObject({ home: { abbrev: order[c][1], seed: 2 }, away: { abbrev: w78, seed: 7 } });
          expect(b.matchups[id(c, 'r1a')]).toMatchObject({ home: { abbrev: order[c][0], seed: 1 }, away: { abbrev: w8, seed: 8 } });
          // Eight different teams make the first round.
          expect(new Set(b.seeds[c]).size).toBe(8);
          // The 9/10 loser never gets in.
          const out910 = w910 === s9 ? s10 : s9;
          expect(b.seeds[c]).not.toContain(out910);
        }
      }
    }
  });

  it('never gives the 7 seed to a team from the 9/10 game', () => {
    for (const w910 of [s9, s10]) {
      const b = playIn(s7, w910, w910);
      expect(b.seeds[c][6]).toBe(s7);
      expect(b.seeds[c][7]).toBe(w910);
    }
  });

  it('ignores a pick for a team that is not in the game', () => {
    const b = resolveBracket(teams, order, { [id(c, 'pi78')]: { winner: s9 } });
    expect(b.matchups[id(c, 'pi78')].winner).toBeNull();
    expect(b.picks).toEqual({});
  });
});

describe('playoff machine: changing an earlier result', () => {
  const full = pickFavorites(teams, order, {});

  it('keeps the later picks that still make sense and drops the ones that do not', () => {
    const before = resolveBracket(teams, order, full);
    expect(before.decided).toBe(21);
    const c: Conf = 'East';
    const m = before.matchups[id(c, 'r1b')];
    // Flip the 4/5 series to the team that lost it.
    const flipped = resolveBracket(teams, order, { ...full, [id(c, 'r1b')]: { winner: m.loser! } });
    expect(flipped.matchups[id(c, 'r1b')].winner).toBe(m.loser);
    const semi = flipped.matchups[id(c, 'sfa')];
    expect([semi.home?.abbrev, semi.away?.abbrev]).toContain(m.loser);
    // The semifinal pick survives only if it was for the other team in it.
    if (before.matchups[id(c, 'sfa')].winner === m.winner) {
      expect(semi.winner).toBeNull();
      expect(flipped.picks[id(c, 'sfa')]).toBeUndefined();
    } else {
      expect(semi.winner).toBe(before.matchups[id(c, 'sfa')].winner);
    }
    // The other conference is untouched.
    for (const slot of ['r1a', 'r1b', 'r1c', 'r1d', 'sfa', 'sfb', 'cf'] as const) {
      expect(flipped.matchups[id('West', slot)].winner).toBe(before.matchups[id('West', slot)].winner);
    }
  });

  it('clears every pick a removed team had made', () => {
    const before = resolveBracket(teams, order, full);
    const champ = before.champion!;
    const c = by.get(champ)!.conference;
    const from = order[c].indexOf(champ);
    // Drop the champion to last place: every series it won is open again.
    const dropped = resolveBracket(teams, moveTeam(order, c, from, 14), full);
    expect(dropped.champion).toBeNull();
    for (const m of Object.values(dropped.matchups)) {
      expect(m.winner).not.toBe(champ);
      expect(m.home?.abbrev).not.toBe(champ);
      expect(m.away?.abbrev).not.toBe(champ);
    }
    expect(dropped.decided).toBeLessThan(21);
  });

  it('only ever keeps a pick whose team is in that matchup', () => {
    const rng = mulberry32(7);
    for (let n = 0; n < 200; n++) {
      // Random picks, many of them impossible.
      const picks: Picks = {};
      for (const slot of SLOT_IDS) if (rng() < 0.7) picks[slot] = { winner: teams[Math.floor(rng() * teams.length)].abbrev };
      const b = resolveBracket(teams, order, picks);
      for (const [slot, p] of Object.entries(b.picks)) {
        const m = b.matchups[slot];
        expect([m.home?.abbrev, m.away?.abbrev]).toContain(p.winner);
        expect(m.winner).toBe(p.winner);
      }
      expect(Object.keys(b.picks)).toHaveLength(b.decided);
    }
  });
});

describe('playoff machine: a finished bracket', () => {
  /** Everything a finished bracket has to satisfy. */
  function expectComplete(ord: typeof order, picks: Picks) {
    const b = resolveBracket(teams, ord, picks);
    expect(b.decided).toBe(21);
    for (const m of Object.values(b.matchups)) {
      expect(m.home && m.away && m.winner && m.loser).toBeTruthy();
      expect([m.home!.abbrev, m.away!.abbrev]).toContain(m.winner);
      expect(m.loser).not.toBe(m.winner);
    }
    // One champion: the Finals winner, a conference champion, from the 20 teams that could get in.
    const champ = b.champion!;
    expect(champ).toBe(b.matchups[FINALS].winner);
    const confChamps = CONFS.map(c => b.matchups[id(c, 'cf')].winner);
    expect(confChamps).toContain(champ);
    expect(new Set(confChamps).size).toBe(2);
    const c = by.get(champ)!.conference;
    expect(ord[c].slice(0, 10)).toContain(champ);
    // The champion won a first-round series, a semifinal, a conference final and the Finals.
    const wonBy = Object.values(b.matchups).filter(m => m.bestOf === 7 && m.winner === champ).map(m => m.round).sort();
    expect(wonBy).toEqual(['confFinals', 'finals', 'first', 'semis']);
    // Nobody plays on after losing a series, and each conference has seven series losers.
    for (const conf of CONFS) {
      const losers = Object.values(b.matchups).filter(m => m.conf === conf && m.bestOf === 7).map(m => m.loser);
      expect(new Set(losers).size).toBe(7);
      expect(new Set(b.seeds[conf]).size).toBe(8);
    }
    return b;
  }

  it('ends with one champion when the favorites win', () => {
    const picks = pickFavorites(teams, order, {});
    const b = expectComplete(order, picks);
    for (const m of Object.values(b.matchups)) {
      expect(m.winner).toBe(m.homeWin! >= 0.5 ? m.home!.abbrev : m.away!.abbrev);
    }
  });

  it('ends with one champion however the games are simulated', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const picks = simRest(teams, order, {}, mulberry32(seed));
      const b = expectComplete(order, picks);
      for (const m of Object.values(b.matchups)) {
        if (m.bestOf === 7) {
          expect(m.games).toBeGreaterThanOrEqual(4);
          expect(m.games).toBeLessThanOrEqual(7);
        } else {
          expect(m.games).toBeNull();
        }
      }
    }
  });

  it('ends with one champion from any standings order', () => {
    const rng = mulberry32(99);
    for (let n = 0; n < 60; n++) {
      let ord = order;
      for (let k = 0; k < 12; k++) {
        const c = CONFS[Math.floor(rng() * 2)];
        ord = moveTeam(ord, c, Math.floor(rng() * 15), Math.floor(rng() * 15));
      }
      expectComplete(ord, simRest(teams, ord, {}, rng));
    }
  });

  it('keeps the picks already made when it sims the rest', () => {
    const c: Conf = 'East';
    const s = order[c];
    // Pick the lower place in both play-in openers, then let the machine finish.
    const mine: Picks = { [id(c, 'pi78')]: { winner: s[7] }, [id(c, 'pi910')]: { winner: s[9] } };
    for (let seed = 1; seed <= 40; seed++) {
      const picks = simRest(teams, order, mine, mulberry32(seed));
      expect(picks[id(c, 'pi78')]).toEqual({ winner: s[7] });
      expect(picks[id(c, 'pi910')]).toEqual({ winner: s[9] });
      const b = expectComplete(order, picks);
      expect(b.seeds[c][6]).toBe(s[7]);
      expect([s[6], s[9]]).toContain(b.seeds[c][7]);
    }
  });

  it('lets the favorite win more often than not', () => {
    const c: Conf = 'West';
    const m = resolveBracket(teams, order, {}).matchups[id(c, 'r1b')];
    const rng = mulberry32(5);
    let homeWins = 0;
    const runs = 2000;
    for (let n = 0; n < runs; n++) if (simRest(teams, order, {}, rng)[id(c, 'r1b')].winner === m.home!.abbrev) homeWins++;
    expect(Math.abs(homeWins / runs - m.homeWin!)).toBeLessThan(0.04);
  });
});

describe('playoff machine: how sure the model is about a rating', () => {
  const c: Conf = 'East';
  const s = order[c];
  /** Which way a form leans: above 0 means better than the rating, below 0 worse. */
  const lean = (form: number[] | undefined) => (form ?? []).reduce((sum, x, i, all) => sum + x * (i - (all.length - 1) / 2), 0);

  it('has the snapshot teams still unsure, less so than before the season', () => {
    for (const t of teams) {
      expect(t.ratingSd).toBeGreaterThan(0);
      expect(t.ratingSd).toBeLessThanOrEqual(ratingUncertainty(0));
    }
    expect(ratingUncertainty(82)).toBeLessThan(ratingUncertainty(20));
  });

  it('is the plain game model when every rating is exact', () => {
    const hi = by.get(s[0])!, lo = by.get(s[7])!;
    const sureHi = { ...hi, ratingSd: 0 }, sureLo = { ...lo, ratingSd: 0 };
    expect(matchupWinProb(sureHi, sureLo, 1)).toBeCloseTo(gameWinProb(hi.rating, lo.rating), 8);
    expect(matchupWinProb(sureHi, sureLo, 7)).toBeCloseTo(seriesOdds(hi.rating, lo.rating).win, 8);
    // And then a result says nothing new about a team: the next round's chance does not depend on it.
    const b = resolveBracket(sureTeams, order, pickFavorites(sureTeams, order, {}));
    for (const m of Object.values(b.matchups)) {
      const h = by.get(m.home!.abbrev)!, a = by.get(m.away!.abbrev)!;
      const plain = m.bestOf === 1 ? gameWinProb(h.rating, a.rating) : seriesOdds(h.rating, a.rating).win;
      expect(m.homeWin).toBeCloseTo(plain, 8);
    }
  });

  it('pulls a favorite back toward even, and never past it', () => {
    const b = resolveBracket(teams, order, {});
    const sure = resolveBracket(sureTeams, order, {});
    for (const m of Object.values(b.matchups)) {
      if (m.homeWin === null) continue;
      const plain = sure.matchups[m.id].homeWin!;
      // Skip near coin flips, where the two numbers sit on top of each other.
      if (Math.abs(plain - 0.5) < 0.03) continue;
      expect(Math.abs(m.homeWin - 0.5)).toBeLessThan(Math.abs(plain - 0.5));
      expect(m.homeWin > 0.5).toBe(plain > 0.5);
    }
  });

  it('gives a team credit for the series it is picked to win', () => {
    const top = s[0], eighth = s[7];
    // Send the 8th-place team through the play-in and past the 1 seed.
    let picks = pick({}, id(c, 'pi78'), s[6]);
    picks = pick(picks, id(c, 'pi910'), s[8]);
    picks = pick(picks, id(c, 'pi8'), eighth);
    const before = resolveBracket(teams, order, picks);
    expect(before.form[top]).toBeUndefined();
    const upset = resolveBracket(teams, order, pick(picks, id(c, 'r1a'), eighth));
    const chalk = resolveBracket(teams, order, pick(picks, id(c, 'r1a'), top));
    // The upset says a lot about both teams; the expected result says a little.
    expect(lean(upset.form[eighth])).toBeGreaterThan(lean(before.form[eighth]));
    expect(lean(upset.form[top])).toBeLessThan(0);
    expect(lean(chalk.form[top])).toBeGreaterThan(0);
    expect(lean(chalk.form[top])).toBeLessThan(lean(upset.form[eighth]) - lean(before.form[eighth]));
    for (const f of Object.values(upset.form)) expect(f.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 9);

    // So the team that pulled the upset has a better chance in the next round than its rating alone gives.
    const next = pick(pick(picks, id(c, 'r1a'), eighth), id(c, 'r1b'), s[3]);
    const semi = resolveBracket(teams, order, next).matchups[id(c, 'sfa')];
    expect(semi).toMatchObject({ home: { abbrev: s[3], seed: 4 }, away: { abbrev: eighth, seed: 8 } });
    expect(1 - semi.homeWin!).toBeGreaterThan(1 - matchupWinProb(by.get(s[3])!, by.get(eighth)!, 7));
  });

  it('shows each matchup its chance from before it was picked', () => {
    const open = resolveBracket(teams, order, {}).matchups[id(c, 'pi78')];
    const picked = resolveBracket(teams, order, pick({}, id(c, 'pi78'), s[7])).matchups[id(c, 'pi78')];
    expect(picked.homeWin).toBeCloseTo(open.homeWin!, 12);
    expect(open.homeWin).toBeCloseTo(matchupWinProb(by.get(s[6])!, by.get(s[7])!, 1), 12);
  });
});

describe('playoff machine: the Finals', () => {
  it('gives home court to the better seed, then the better projected record', () => {
    const e = order.East[0], w = order.West[0];
    expect(finalsOrder({ abbrev: e, seed: 3 }, { abbrev: w, seed: 1 }, by)[0]).toEqual({ abbrev: w, seed: 1 });
    expect(finalsOrder({ abbrev: e, seed: 2 }, { abbrev: w, seed: 5 }, by)[0]).toEqual({ abbrev: e, seed: 2 });
    const better = by.get(e)!.projectedWins >= by.get(w)!.projectedWins ? e : w;
    expect(finalsOrder({ abbrev: e, seed: 1 }, { abbrev: w, seed: 1 }, by)[0]?.abbrev).toBe(better);
    // Open until both conference champions are known.
    expect(finalsOrder({ abbrev: e, seed: 1 }, null, by)).toEqual([{ abbrev: e, seed: 1 }, null]);
  });
});

describe('playoff machine: chances from here', () => {
  const sum = (m: Map<string, { playoffs: number; confTitle: number; champion: number }>, key: 'playoffs' | 'confTitle' | 'champion', c?: Conf) =>
    [...m].filter(([a]) => !c || by.get(a)!.conference === c).reduce((s, [, v]) => s + v[key], 0);

  it('adds up: one champion, one winner a conference, eight playoff teams a conference', () => {
    const ch = titleChances(teams, order, {});
    expect(sum(ch, 'champion')).toBeCloseTo(100, 6);
    for (const c of CONFS) {
      expect(sum(ch, 'confTitle', c)).toBeCloseTo(100, 6);
      expect(sum(ch, 'playoffs', c)).toBeCloseTo(800, 6);
      order[c].slice(0, 6).forEach(a => expect(ch.get(a)!.playoffs).toBeCloseTo(100, 6));
      order[c].slice(10).forEach(a => expect(ch.get(a)).toEqual({ playoffs: 0, confTitle: 0, champion: 0 }));
      // The 7 and 8 places get two chances, the 9 and 10 places have to win twice.
      const [p7, p8, p9, p10] = order[c].slice(6, 10).map(a => ch.get(a)!.playoffs);
      expect(Math.min(p7, p8)).toBeGreaterThan(Math.max(p9, p10));
    }
  });

  it('still adds up part-way through a bracket', () => {
    const rng = mulberry32(21);
    for (let n = 0; n < 40; n++) {
      const full = simRest(teams, order, {}, rng);
      // Keep a random first stretch of the bracket.
      const keep = Math.floor(rng() * SLOT_IDS.length);
      const picks: Picks = {};
      SLOT_IDS.slice(0, keep).forEach(s => { picks[s] = full[s]; });
      const ch = titleChances(teams, order, picks);
      expect(sum(ch, 'champion')).toBeCloseTo(100, 6);
      for (const c of CONFS) expect(sum(ch, 'confTitle', c)).toBeCloseTo(100, 6);
      // A team that already lost has no chance left.
      const b = resolveBracket(teams, order, picks);
      for (const m of Object.values(b.matchups)) {
        if (m.loser && m.id !== id(m.conf ?? 'East', 'pi78')) expect(ch.get(m.loser)!.champion).toBeCloseTo(0, 9);
      }
    }
  });

  it('is certain once the bracket is finished', () => {
    const picks = simRest(teams, order, {}, mulberry32(3));
    const b = resolveBracket(teams, order, picks);
    const ch = titleChances(teams, order, picks);
    for (const t of teams) {
      expect(ch.get(t.abbrev)!.champion).toBeCloseTo(t.abbrev === b.champion ? 100 : 0, 6);
      const confChamp = b.matchups[id(t.conference, 'cf')].winner;
      expect(ch.get(t.abbrev)!.confTitle).toBeCloseTo(t.abbrev === confChamp ? 100 : 0, 6);
    }
  });

  it('matches what simulating the bracket many times gives', () => {
    const ch = titleChances(teams, order, {});
    const runs = 6000;
    const rng = mulberry32(11);
    const titles = new Map<string, number>();
    for (let n = 0; n < runs; n++) {
      const champ = resolveBracket(teams, order, simRest(teams, order, {}, rng)).champion!;
      titles.set(champ, (titles.get(champ) ?? 0) + 1);
    }
    for (const t of teams) {
      const simulated = ((titles.get(t.abbrev) ?? 0) / runs) * 100;
      expect(Math.abs(simulated - ch.get(t.abbrev)!.champion)).toBeLessThan(2.5);
    }
  });

  it('matches a season-style simulation that draws every team one true strength', () => {
    // Written apart from the machine: normal errors (not its seven levels), no shortcuts in the play-in.
    const rng = mulberry32(2027);
    const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const runs = 40000;
    const titles = new Map<string, number>(), confs = new Map<string, number>(), fields = new Map<string, number>();
    const bump = (m: Map<string, number>, a: string) => m.set(a, (m.get(a) ?? 0) + 100 / runs);
    for (let n = 0; n < runs; n++) {
      const strength = new Map(teams.map(t => [t.abbrev, t.rating + t.ratingSd * normal()]));
      const game = (home: string, away: string) => (rng() < winProb(strength.get(home)! - strength.get(away)! + HOME_COURT) ? home : away);
      const series = (hi: string, lo: string) => {
        let a = 0, b = 0;
        for (let g = 0; a < 4 && b < 4; g++) {
          const hiWon = hostsGame(g) ? game(hi, lo) === hi : game(lo, hi) === hi;
          if (hiWon) a++; else b++;
        }
        return a === 4 ? hi : lo;
      };
      const champs = CONFS.map(c => {
        const st = order[c];
        const w78 = game(st[6], st[7]);
        const l78 = w78 === st[6] ? st[7] : st[6];
        const seed8 = game(l78, game(st[8], st[9]));
        const seeds = [...st.slice(0, 6), w78, seed8];
        bump(fields, w78); bump(fields, seed8);
        const advance = (x: number, y: number) => (series(seeds[Math.min(x, y)], seeds[Math.max(x, y)]) === seeds[x] ? x : y);
        const seed = advance(advance(advance(0, 7), advance(3, 4)), advance(advance(2, 5), advance(1, 6)));
        bump(confs, seeds[seed]);
        return { abbrev: seeds[seed], seed: seed + 1 };
      });
      const [hi, lo] = finalsOrder(champs[0], champs[1], by);
      bump(titles, series(hi!.abbrev, lo!.abbrev));
    }
    const ch = titleChances(teams, order, {});
    for (const t of teams) {
      expect(Math.abs((titles.get(t.abbrev) ?? 0) - ch.get(t.abbrev)!.champion)).toBeLessThan(1);
      expect(Math.abs((confs.get(t.abbrev) ?? 0) - ch.get(t.abbrev)!.confTitle)).toBeLessThan(1);
      if (order[t.conference].indexOf(t.abbrev) >= 6) {
        expect(Math.abs((fields.get(t.abbrev) ?? 0) - ch.get(t.abbrev)!.playoffs)).toBeLessThan(1);
      }
    }
  });

  it('moves with the standings', () => {
    const c: Conf = 'East';
    const last = order[c][14];
    expect(titleChances(teams, order, {}).get(last)!.playoffs).toBe(0);
    const promoted = moveTeam(order, c, 14, 0);
    const ch = titleChances(teams, promoted, {});
    expect(ch.get(last)!.playoffs).toBeCloseTo(100, 6);
    expect(ch.get(last)!.champion).toBeGreaterThan(0);
    // The team that was 10th is now 11th and out.
    expect(ch.get(order[c][9])!.playoffs).toBe(0);
  });
});

describe('playoff machine: share links', () => {
  it('says nothing for the untouched bracket', () => {
    expect(encodeScenario(teams, order, {})).toEqual({});
    expect(decodeScenario(teams, {})).toEqual({ order, picks: {} });
  });

  it('round-trips standings, picks and series lengths', () => {
    const rng = mulberry32(42);
    for (let n = 0; n < 50; n++) {
      let ord = order;
      for (let k = 0; k < 4; k++) ord = moveTeam(ord, CONFS[Math.floor(rng() * 2)], Math.floor(rng() * 15), Math.floor(rng() * 15));
      const full = simRest(teams, ord, {}, rng);
      const picks: Picks = {};
      for (const s of SLOT_IDS) if (rng() < 0.8) picks[s] = full[s];
      const q = encodeScenario(teams, ord, picks);
      const back = decodeScenario(teams, q);
      expect(back.order).toEqual(ord);
      expect(back.picks).toEqual(resolveBracket(teams, ord, picks).picks);
    }
  });

  it('writes a finished bracket as 21 winners', () => {
    const picks = simRest(teams, order, {}, mulberry32(8));
    const q = encodeScenario(teams, order, picks);
    expect(q.e).toBeUndefined();
    expect(q.w).toBeUndefined();
    const tokens = q.p!.split('.');
    expect(tokens).toHaveLength(21);
    for (const t of tokens) expect(t).toMatch(/^[A-Z]{2,4}[4-7]?$/);
  });

  it('falls back to the projected order when a link does not fit this season', () => {
    const bad = decodeScenario(teams, { e: 'BOS.NYK', w: `${order.West.slice(0, 14).join('.')}.XXX`, p: 'ZZZ.???.<script>' });
    expect(bad).toEqual({ order, picks: {} });
    // Lower case is fine.
    const moved = moveTeam(order, 'East', 5, 0);
    expect(decodeScenario(teams, { e: moved.East.join('.').toLowerCase() }).order).toEqual(moved);
  });
});
