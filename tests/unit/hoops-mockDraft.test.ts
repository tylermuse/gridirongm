import { describe, it, expect } from 'vitest';
import oddsSnapshot from '@/../apps/bs-basketball/src/lib/data/predictions/nba-latest.json';
import boardFile from '@/../apps/bs-basketball/src/lib/data/mockDraft/prospects-2027.json';
import {
  buildDraftField,
  draftSlots,
  drawLottery,
  firstPickOdds,
  lotteryOutlook,
  projectedLotteryOrder,
  seededRandom,
  type LotteryGroup,
  type StandingsTeam,
} from '@/../apps/bs-basketball/src/lib/mockDraft/lottery';
import { resolveOwnership, OBLIGATIONS } from '@/../apps/bs-basketball/src/lib/mockDraft/picks2027';
import { decodeShare, encodeShare, gradePick, replayDraft, type Prospect } from '@/../apps/bs-basketball/src/lib/mockDraft/engine';
import { buildMockDraft, pickReason, RESTRICTIONS_2027, setupFor, simulatedOrder, simulatorData, teamView, type TeamInput } from '@/../apps/bs-basketball/src/lib/mockDraft/build';
import { computeNeeds, POSITIONS, type NeedsPlayer } from '@/../apps/bs-basketball/src/lib/mockDraft/needs';

/**
 * BS Hoops 2027 mock draft: the 3-2-1 lottery, the 60-pick order, who owns
 * each pick, and the pages built on them.
 */

interface OddsTeam { abbrev: string; slug: string; city: string; name: string; color: string; conference: 'East' | 'West'; record: string; projectedWins: number; playoffs: number }
const oddsTeams = (oddsSnapshot as { teams: OddsTeam[] }).teams;
const ABBREVS = oddsTeams.map(t => t.abbrev);
const standings: StandingsTeam[] = oddsTeams;
const board = (boardFile as { prospects: Prospect[] }).prospects;

const inputs: TeamInput[] = oddsTeams.map(t => ({ ...t, fullName: `${t.city} ${t.name}`, players: [] }));
const data = buildMockDraft(inputs, board);

describe('3-2-1 lottery field', () => {
  const field = buildDraftField(standings);

  it('puts 16 teams in the lottery and 14 outside it', () => {
    expect(field.lottery).toHaveLength(16);
    expect(field.rest).toHaveLength(14);
    expect(new Set([...field.lottery.map(t => t.abbrev), ...field.rest]).size).toBe(30);
  });

  it('gives out 37 balls: 3 relegated teams at 2, 7 at 3, four 9-10 seeds at 2, two 7-8 losers at 1', () => {
    const count = (g: LotteryGroup) => field.lottery.filter(t => t.group === g);
    expect(count('relegated').map(t => t.balls)).toEqual([2, 2, 2]);
    expect(count('missedPlayIn').map(t => t.balls)).toEqual([3, 3, 3, 3, 3, 3, 3]);
    expect(count('playInSeed').map(t => t.balls)).toEqual([2, 2, 2, 2]);
    expect(count('sevenEightLoser').map(t => t.balls)).toEqual([1, 1]);
    expect(field.lottery.reduce((s, t) => s + t.balls, 0)).toBe(37);
  });

  it('relegates the three worst records and floors them at No. 12', () => {
    const worstThree = [...standings].sort((a, b) => a.projectedWins - b.projectedWins).slice(0, 3).map(t => t.abbrev).sort();
    const relegated = field.lottery.filter(t => t.group === 'relegated');
    expect(relegated.map(t => t.abbrev).sort()).toEqual(worstThree);
    expect(relegated.every(t => t.floor === 12)).toBe(true);
    expect(field.lottery.filter(t => t.group !== 'relegated').every(t => t.floor === 16)).toBe(true);
  });

  it('has No. 1 odds that sum to 100% and match the league (8.1%, 5.4%, 2.7%)', () => {
    const odds = field.lottery.map(t => firstPickOdds(field.lottery, t));
    expect(odds.reduce((s, x) => s + x, 0)).toBeCloseTo(100, 9);
    const by = (g: LotteryGroup) => firstPickOdds(field.lottery, field.lottery.find(t => t.group === g)!);
    expect(by('missedPlayIn')).toBeCloseTo(8.1, 1);
    expect(by('relegated')).toBeCloseTo(5.4, 1);
    expect(by('playInSeed')).toBeCloseTo(5.4, 1);
    expect(by('sevenEightLoser')).toBeCloseTo(2.7, 1);
  });

  it("reproduces the league's published top-3 / top-5 / top-10 odds for each group", () => {
    // NBA "3-2-1 Lottery: Illustrative Odds Distribution" (no team restricted).
    const official: Record<LotteryGroup, [number, number, number, number]> = {
      relegated: [16, 28, 61, 8.1],
      missedPlayIn: [24, 39, 73, 7.4],
      playInSeed: [16, 28, 59, 9.1],
      sevenEightLoser: [8, 15, 35, 11.7],
    };
    const outlook = lotteryOutlook(field.lottery, 40000);
    for (const t of field.lottery) {
      const o = outlook.find(x => x.abbrev === t.abbrev)!;
      const [three, five, ten, avg] = official[t.group];
      expect(Math.abs(o.topThree - three), `${t.abbrev} top 3`).toBeLessThan(1.5);
      expect(Math.abs(o.topFive - five), `${t.abbrev} top 5`).toBeLessThan(1.5);
      expect(Math.abs(o.topTen - ten), `${t.abbrev} top 10`).toBeLessThan(1.5);
      expect(Math.abs(o.averagePick - avg), `${t.abbrev} average`).toBeLessThan(0.2);
    }
  });

  it('never drops a relegated team below No. 12 and always places all 16 teams', () => {
    const rand = seededRandom(7);
    const relegated = new Set(field.lottery.filter(t => t.group === 'relegated').map(t => t.abbrev));
    for (let i = 0; i < 3000; i++) {
      const order = drawLottery(field.lottery, rand);
      expect(new Set(order).size).toBe(16);
      order.forEach((abbrev, slot) => { if (relegated.has(abbrev)) expect(slot + 1).toBeLessThanOrEqual(12); });
    }
  });
});

describe('2027 pick restrictions', () => {
  // Put both restricted teams in the lottery whatever the snapshot says.
  const forced = standings.map(t => (t.abbrev === 'WAS' || t.abbrev === 'UTA' ? { ...t, projectedWins: 20, playoffs: 0 } : t));
  const field = buildDraftField(forced, RESTRICTIONS_2027);

  it("keeps Washington's pick out of No. 1 and Utah's out of the top five", () => {
    const rand = seededRandom(11);
    let wasSecond = 0;
    let utaSixth = 0;
    const draws = 4000;
    for (let i = 0; i < draws; i++) {
      const order = drawLottery(field.lottery, rand);
      expect(order[0]).not.toBe('WAS');
      expect(order.indexOf('UTA')).toBeGreaterThanOrEqual(5);
      if (order[1] === 'WAS') wasSecond++;
      if (order[5] === 'UTA') utaSixth++;
    }
    // A barred team that is drawn too high moves down to its first allowed pick, so those picks are common.
    expect(wasSecond / draws).toBeGreaterThan(0.1);
    expect(utaSixth / draws).toBeGreaterThan(0.3);
  });

  it('still has No. 1 odds that sum to 100%', () => {
    const odds = field.lottery.map(t => firstPickOdds(field.lottery, t));
    expect(odds.reduce((s, x) => s + x, 0)).toBeCloseTo(100, 9);
    expect(firstPickOdds(field.lottery, field.lottery.find(t => t.abbrev === 'WAS')!)).toBe(0);
    expect(firstPickOdds(field.lottery, field.lottery.find(t => t.abbrev === 'UTA')!)).toBe(0);
  });

  it('applies the restrictions to the projected order too', () => {
    const order = projectedLotteryOrder(field.lottery);
    expect(order[0]).not.toBe('WAS');
    expect(order.indexOf('UTA')).toBeGreaterThanOrEqual(5);
  });
});

describe('draft order', () => {
  const field = buildDraftField(standings, RESTRICTIONS_2027);

  it('has 60 picks, numbered 1 to 60, one per team per round', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const slots = draftSlots(drawLottery(field.lottery, seededRandom(seed)), field.rest);
      expect(slots.map(s => s.pick)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
      for (const round of [1, 2] as const) {
        expect(slots.filter(s => s.round === round).map(s => s.original).sort()).toEqual([...ABBREVS].sort());
      }
    }
  });

  it('reverses the lottery order for picks 31-46 and repeats picks 17-30 for 47-60', () => {
    const slots = draftSlots(drawLottery(field.lottery, seededRandom(3)), field.rest);
    const team = (pick: number) => slots[pick - 1].original;
    for (let i = 1; i <= 16; i++) expect(team(47 - i)).toBe(team(i));
    for (let i = 17; i <= 30; i++) expect(team(i + 30)).toBe(team(i));
  });

  it('orders picks 17-30 from the worst projected record to the best', () => {
    const wins = new Map(standings.map(t => [t.abbrev, t.projectedWins]));
    const rest = field.rest.map(a => wins.get(a)!);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
  });
});

describe('2027 pick ownership', () => {
  const field = buildDraftField(standings, RESTRICTIONS_2027);

  it('keeps 60 unique picks with a real owner for any lottery result', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const picks = simulatedOrder(field, seed);
      expect(picks).toHaveLength(60);
      expect(new Set(picks.map(p => p.pick)).size).toBe(60);
      expect(new Set(picks.map(p => `${p.round}:${p.original}`)).size).toBe(60);
      expect(picks.every(p => ABBREVS.includes(p.owner))).toBe(true);
    }
  });

  it("matches Tankathon's owner for every pick of its 2026-12-30 projected order", () => {
    // Team that earned each slot, picks 1-60, and the team Tankathon shows making the pick.
    const round1 = 'SAC MIL LAC NOP BKN UTA WAS CHI TOR GSW CHA IND PHX POR CLE OKC NYK ORL DEN ATL DET MIA MEM DAL MIN PHI HOU BOS LAL SAS'.split(' ');
    const round2 = 'OKC CLE POR PHX IND CHA GSW TOR CHI WAS BKN UTA NOP LAC MIL SAC NYK ORL DEN DET ATL MIA MEM DAL MIN PHI HOU BOS LAL SAS'.split(' ');
    const owners1 = 'SAC NOP OKC NOP HOU MEM WAS CHI LAC GSW CHA IND HOU POR UTA OKC NOP ORL TOR SAS DET CHA MEM CHA PHX PHI BKN BOS MEM OKC'.split(' ');
    const owners2 = 'PHI CHI CHA WAS NOP SAC WAS TOR OKC NYK WAS IND POR UTA MIL SAC NYK UTA UTA DET ATL NYK CHA MIL POR PHI SAS PHX NOP MIA'.split(' ');
    const slots = [
      ...round1.map((original, i) => ({ pick: i + 1, round: 1 as const, original })),
      ...round2.map((original, i) => ({ pick: i + 31, round: 2 as const, original })),
    ];
    expect(resolveOwnership(slots).map(p => p.owner)).toEqual([...owners1, ...owners2]);
  });

  it('applies the protections at their edges', () => {
    const order = (first: string[]) => {
      const rest = ABBREVS.filter(a => !first.includes(a));
      const r1 = [...first, ...rest];
      return resolveOwnership([
        ...r1.map((original, i) => ({ pick: i + 1, round: 1 as const, original })),
        ...[...r1].reverse().map((original, i) => ({ pick: i + 31, round: 2 as const, original })),
      ]);
    };
    const owner = (picks: ReturnType<typeof order>, round: 1 | 2, original: string) => picks.find(p => p.round === round && p.original === original)!.owner;

    // Lakers' pick in the top four: they keep it and their second-round pick goes to Memphis.
    const lakersHigh = order(['LAL']);
    expect(owner(lakersHigh, 1, 'LAL')).toBe('LAL');
    expect(owner(lakersHigh, 2, 'LAL')).toBe('MEM');
    // Fifth or later: the first goes to Memphis and the second to New Orleans.
    const lakersFifth = order(['SAC', 'IND', 'CHI', 'BOS', 'LAL']);
    expect(owner(lakersFifth, 1, 'LAL')).toBe('MEM');
    expect(owner(lakersFifth, 2, 'LAL')).toBe('NOP');

    // San Antonio's pick 1-16 goes to Sacramento, and Oklahoma City gets two second-round picks instead.
    const spursHigh = order(['SAS']);
    expect(owner(spursHigh, 1, 'SAS')).toBe('SAC');
    expect(owner(spursHigh, 2, 'CHA')).toBe('OKC');
    expect(owner(spursHigh, 2, 'SAC')).toBe('OKC');

    // New Orleans and Milwaukee both in the top four: New Orleans keeps both.
    const both = order(['NOP', 'MIL']);
    expect(owner(both, 1, 'NOP')).toBe('NOP');
    expect(owner(both, 1, 'MIL')).toBe('NOP');

    // Dallas at No. 2 keeps its pick; Miami at No. 14 keeps its pick.
    expect(owner(order(['SAC', 'DAL']), 1, 'DAL')).toBe('DAL');
    const fourteen = ABBREVS.filter(a => !['MIA', 'DAL', 'LAL', 'SAS', 'NYK'].includes(a)).slice(0, 13);
    expect(owner(order([...fourteen, 'MIA']), 1, 'MIA')).toBe('MIA');
    expect(owner(order([...fourteen, 'BOS', 'MIA']), 1, 'MIA')).toBe('CHA');

    // Denver in the top five keeps its pick, so Oklahoma City has only its own to swap.
    expect(owner(order(['DEN']), 1, 'DEN')).toBe('DEN');
  });

  it('describes obligations only for real teams', () => {
    for (const o of OBLIGATIONS) expect(o.teams.every(t => ABBREVS.includes(t)), o.text).toBe(true);
  });
});

describe('prospect board', () => {
  it('has at least 60 real prospects with every field the pages show', () => {
    expect(board.length).toBeGreaterThanOrEqual(60);
    expect(new Set(board.map(p => p.id)).size).toBe(board.length);
    expect(board.map(p => p.rank).sort((a, b) => a - b)).toEqual(Array.from({ length: board.length }, (_, i) => i + 1));
    expect(new Set(board.map(p => p.name)).size).toBe(board.length);
    for (const p of board) {
      expect(p.name.trim().length, `name ${p.id}`).toBeGreaterThan(3);
      expect(POSITIONS, p.name).toContain(p.pos);
      if (p.pos2) expect(POSITIONS, p.name).toContain(p.pos2);
      expect(p.team.trim().length, p.name).toBeGreaterThan(1);
      expect(p.height, p.name).toMatch(/^[5-7]-\d{1,2}$/);
      expect(p.age, p.name).toBeGreaterThan(16);
      expect(p.age, p.name).toBeLessThan(26);
      expect(p.note.length, p.name).toBeGreaterThan(60);
      expect(p.note, p.name).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe('roster needs', () => {
  const p = (name: string, pos: string, ovr: number, age = 25, secondaryPos: string | null = null): NeedsPlayer => ({ name, pos, secondaryPos, ovr, age });
  const deep = (tag: string, ovr: number): NeedsPlayer[] =>
    POSITIONS.flatMap(pos => [p(`${tag} ${pos} one`, pos, ovr), p(`${tag} ${pos} two`, pos, ovr - 5)]);

  it('ranks a team with a weak position last there and calls it a major need', () => {
    const thin = deep('Thin', 80).map(x => (x.pos === 'C' ? { ...x, ovr: x.ovr - 20 } : x));
    const needs = computeNeeds([{ abbrev: 'AAA', players: deep('A', 80) }, { abbrev: 'BBB', players: deep('B', 78) }, { abbrev: 'CCC', players: thin }, { abbrev: 'DDD', players: deep('D', 76) }]);
    expect(needs.CCC.byPos.C.leagueRank).toBe(4);
    expect(needs.CCC.byPos.C.level).toBe(3);
    expect(needs.CCC.ordered[0].pos).toBe('C');
    expect(needs.AAA.byPos.C.leagueRank).toBe(1);
    expect(needs.AAA.byPos.C.level).toBe(0);
  });

  it('lets a reserve from the next position cover a missing backup, but never a starter', () => {
    const roster = [p('Point', 'PG', 80), p('Guard', 'SG', 85), p('Sixth Man', 'SG', 77), p('Wing', 'SF', 83), p('Big Forward', 'PF', 82), p('Center', 'C', 81)];
    const sf = computeNeeds([{ abbrev: 'AAA', players: roster }]).AAA.byPos.SF;
    expect(sf.starter).toMatchObject({ name: 'Wing', listed: 'SF', cover: false });
    // Guard and Big Forward start at their own positions, so the reserve guard is the cover.
    expect(sf.backup).toMatchObject({ name: 'Sixth Man', listed: 'SG', cover: true });
  });

  it('raises the need by a step when the starter is 32 or older', () => {
    const old = deep('Old', 80).map(x => (x.name === 'Old PG one' ? { ...x, age: 34 } : x));
    const needs = computeNeeds([{ abbrev: 'OLD', players: old }, { abbrev: 'NEW', players: deep('New', 70) }]);
    expect(needs.OLD.byPos.PG.aging).toBe(true);
    expect(needs.OLD.byPos.PG.level).toBe(needs.OLD.byPos.SG.level + 1);
  });
});

describe('house mock and team pages', () => {
  it('drafts 60 different prospects, one at every pick', () => {
    expect(data.house.map(s => s.pick)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(new Set(data.house.map(s => s.prospectId)).size).toBe(60);
    expect(data.projected.map(p => p.owner)).toEqual(data.house.map(s => s.owner));
  });

  it('explains a team\'s second pick by a position its first pick did not cover', () => {
    const players = (tag: string, ovr: number): NeedsPlayer[] =>
      POSITIONS.flatMap(pos => [{ name: `${tag} ${pos} one`, pos, secondaryPos: null, ovr, age: 25 }, { name: `${tag} ${pos} two`, pos, secondaryPos: null, ovr: ovr - 5, age: 25 }]);
    const withRosters = buildMockDraft(inputs.map((t, i) => ({ ...t, players: players(t.abbrev, 70 + (i % 10)) })), board);
    const firstRound = withRosters.house.filter(s => s.round === 1);
    for (const sel of firstRound) {
      const reason = pickReason(withRosters, sel);
      expect(reason, `pick ${sel.pick}`).toMatch(/^(The top player left on the board|No\. \d+ on the board)/);
      expect(reason).not.toMatch(/undefined|NaN/);
    }
    const twice = withRosters.teams.map(t => firstRound.filter(s => s.owner === t.abbrev)).find(picks => picks.length >= 2);
    expect(twice).toBeDefined();
    const [a, b] = twice!.map(sel => pickReason(withRosters, sel).split('. ').slice(1).join('. '));
    expect(a).not.toBe(b);
  });

  it('gives a reason for every first-round pick', () => {
    for (const sel of data.house.filter(s => s.round === 1)) {
      const reason = pickReason(data, sel);
      expect(reason.length, `pick ${sel.pick}`).toBeGreaterThan(30);
      expect(reason).not.toMatch(/undefined|NaN/);
    }
  });

  it('resolves a page for every team, and the 30 pages cover all 60 picks', () => {
    const views = oddsTeams.map(t => teamView(data, t.slug));
    expect(views.every(v => v !== undefined)).toBe(true);
    expect(views.reduce((n, v) => n + v!.picks.length, 0)).toBe(60);
    for (const v of views) {
      expect(v!.picks.every(p => p.owner === v!.team.abbrev)).toBe(true);
      expect(v!.sent.every(p => p.original === v!.team.abbrev && p.owner !== v!.team.abbrev)).toBe(true);
      // A team's own two slots are either made by it or sent to someone else.
      const own = v!.picks.filter(p => p.original === v!.team.abbrev).length + v!.sent.length;
      expect(own, v!.team.abbrev).toBe(2);
      for (const p of v!.picks) expect(p.targets.length, `${v!.team.abbrev} pick ${p.pick}`).toBeGreaterThan(0);
      expect(v!.needs.ordered).toHaveLength(5);
    }
    expect(teamView(data, 'not-a-team')).toBeUndefined();
  });

  it('uses lower-case abbreviations as team slugs, the same as the roster pages', () => {
    for (const t of data.teams) expect(t.slug).toBe(t.abbrev.toLowerCase());
  });
});

describe('simulator replay', () => {
  const sim = simulatorData(data);

  it('rebuilds the same draft from the same seed', () => {
    const a = replayDraft(setupFor(sim, 4242), 4242, null, []);
    const b = replayDraft(setupFor(sim, 4242), 4242, null, []);
    expect(a.complete).toBe(true);
    expect(a.selections).toEqual(b.selections);
    expect(new Set(a.selections.map(s => s.prospectId)).size).toBe(60);
    const other = replayDraft(setupFor(sim, 4243), 4243, null, []);
    expect(other.selections).not.toEqual(a.selections);
  });

  it("stops at the visitor's pick, takes the visitor's choice, and finishes", () => {
    for (const team of ['SAC', 'OKC', 'BOS']) {
      const seed = 99;
      const setup = setupFor(sim, seed);
      const owned = setup.order.filter(p => p.owner === team);
      const picks: number[] = [];
      let run = replayDraft(setup, seed, team, picks);
      while (!run.complete) {
        expect(run.onClock!.owner).toBe(team);
        // Take the lowest-ranked player still on the board: a choice no other team would make.
        const choice = run.available[run.available.length - 1];
        picks.push(choice.id);
        run = replayDraft(setup, seed, team, picks);
      }
      expect(picks).toHaveLength(owned.length);
      expect(run.selections).toHaveLength(60);
      expect(run.selections.filter(s => s.byUser).map(s => s.prospectId)).toEqual(picks);
      expect(new Set(run.selections.map(s => s.prospectId)).size).toBe(60);
    }
  });

  it('round-trips a share link and rejects a bad one', () => {
    const share = { team: 'LAL', seed: 123456789, picks: [3, 17, 44] };
    expect(decodeShare(`?${encodeShare(share)}`, ABBREVS)).toEqual(share);
    expect(decodeShare('?team=xyz&seed=5', ABBREVS)).toBeNull();
    expect(decodeShare('?team=lal&seed=abc', ABBREVS)).toBeNull();
    // A team with no seed is the "preselect this team" link from a team page, not a draft.
    expect(decodeShare('?team=lal', ABBREVS)).toBeNull();
    expect(decodeShare('?team=lal&seed=', ABBREVS)).toBeNull();
    expect(decodeShare('?team=lal&seed=99999999999', ABBREVS)).toBeNull();
    expect(decodeShare('?team=lal&seed=0', ABBREVS)).toEqual({ team: 'LAL', seed: 0, picks: [] });
    expect(decodeShare('', ABBREVS)).toBeNull();
  });

  it('grades value above a reach', () => {
    expect(gradePick(20, 10, 0).score).toBeGreaterThan(gradePick(20, 20, 0).score);
    expect(gradePick(20, 20, 0).score).toBeGreaterThan(gradePick(20, 35, 0).score);
    expect(gradePick(20, 20, 3).score).toBeGreaterThan(gradePick(20, 20, 0).score);
  });
});
