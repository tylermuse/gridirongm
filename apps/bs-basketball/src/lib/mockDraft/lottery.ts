/**
 * The NBA's "3-2-1" draft lottery, first used for the 2027 draft, and the
 * draft order that follows from it. Pure functions with relative imports only,
 * so the pages, the simulator in the browser and the unit tests share one copy.
 *
 * Rules, from the league's explainer (nba.com/news/nba-draft-lottery-explainer,
 * read 2026-12-30):
 *  - 16 teams are in the lottery: the 10 teams that miss both the playoffs and
 *    the play-in, the No. 9 and No. 10 play-in seeds in each conference, and
 *    the loser of each conference's No. 7 vs. No. 8 play-in game.
 *  - Balls: 3 for a team that misses the play-in, except the three worst
 *    records, which are "draft relegated" and get 2; 2 for a No. 9 or No. 10
 *    seed; 1 for a 7-vs-8 loser. 37 balls in all, so a team's chance at No. 1
 *    is its balls out of 37 (8.1%, 5.4% or 2.7%).
 *  - The lottery sets all of the first 16 picks. A relegated team can fall no
 *    lower than No. 12; everyone else can fall to No. 16.
 *  - Picks 17-30 go to the other 14 teams in reverse order of record.
 *  - Round two: picks 31-46 are the first 16 picks in reverse (the lottery
 *    winner picks 46th), and picks 47-60 repeat the order of picks 17-30.
 *
 *  - A team's own pick cannot be No. 1 two drafts running, or in the top five
 *    three drafts running, whoever holds it. For 2027 that bars Washington's
 *    pick from No. 1 (it was No. 1 in 2026) and Utah's from the top five (No. 5
 *    in 2025, No. 2 in 2026).
 *
 * What the league has not published, and how this file handles it:
 *  - The drawing itself. Here each pick from No. 1 down is drawn from the teams
 *    still waiting, weighted by balls, and once the relegated teams still
 *    waiting exactly fill the picks left through No. 12, only they are drawn.
 *    That reproduces every cell of the league's own illustrative odds table
 *    (16% / 28% / 61% for a bottom-three team to land top 3 / 5 / 10, and so on).
 *  - A barred team that is drawn too high. Reported by Yahoo's Kevin O'Connor
 *    (relayed by Hoops Rumors, SI and Bleacher Report) and not in the league's
 *    release: the team moves down to the first pick it may have, No. 2 or No. 6.
 *  - Ties in record. The league has broken them with a drawing; here the
 *    projected record from the season odds breaks them (see worseFirst).
 */

export type Conference = 'East' | 'West';

/** What the order is seeded from: one row per team. */
export interface StandingsTeam {
  abbrev: string;
  conference: Conference;
  /** Projected final wins from the season odds (current record plus the simulated rest of the schedule). */
  projectedWins: number;
  /** Playoff chance in percent. Breaks ties in projected wins: the lower chance is the worse team. */
  playoffs: number;
}

export type LotteryGroup = 'relegated' | 'missedPlayIn' | 'playInSeed' | 'sevenEightLoser';

export interface LotteryTeam {
  abbrev: string;
  group: LotteryGroup;
  balls: 1 | 2 | 3;
  /** The lowest pick this team can be given. */
  floor: number;
  /** Projected seed in its conference, 8 to 15. */
  conferenceSeed: number;
  /** 1 = worst projected record of the 16. */
  recordRank: number;
  /** Its own pick may not be No. 1 (it was No. 1 last year). */
  barredFromFirst?: boolean;
  /** Its own pick may not be in the top five (it was top five in both of the last two drafts). */
  barredFromTopFive?: boolean;
}

export interface DraftField {
  /** The 16 lottery teams, worst projected record first. */
  lottery: LotteryTeam[];
  /** The 14 other teams in the order of picks 17-30 (worst projected record first). */
  rest: string[];
}

export const LOTTERY_SIZE = 16;
export const RELEGATED_FLOOR = 12;
export const BALLS: Record<LotteryGroup, 1 | 2 | 3> = { relegated: 2, missedPlayIn: 3, playInSeed: 2, sevenEightLoser: 1 };

export const GROUP_LABEL: Record<LotteryGroup, string> = {
  relegated: 'Bottom three (draft relegated)',
  missedPlayIn: 'Missed the play-in',
  playInSeed: 'No. 9 or No. 10 seed',
  sevenEightLoser: 'Lost the 7-vs-8 game',
};

/** Own picks restricted by the league's consecutive-year rule, keyed by team abbreviation. */
export interface PickRestrictions {
  /** Teams whose own pick was No. 1 in the previous draft. */
  noFirst?: readonly string[];
  /** Teams whose own pick was in the top five of both previous drafts. */
  noTopFive?: readonly string[];
}

/** Worse team first. */
function worseFirst(a: StandingsTeam, b: StandingsTeam): number {
  return a.projectedWins - b.projectedWins || a.playoffs - b.playoffs || a.abbrev.localeCompare(b.abbrev);
}

/** A conference's projected seeds, best first. */
export function conferenceSeeds(teams: readonly StandingsTeam[], conference: Conference): StandingsTeam[] {
  return teams.filter(t => t.conference === conference).sort((a, b) => worseFirst(b, a));
}

/**
 * Split the league into the 16 lottery teams and the 14 others.
 *
 * The 7-vs-8 game has not been played, so its projected loser is the No. 8
 * seed (the No. 7 seed hosts and is the better team by projection).
 */
export function buildDraftField(teams: readonly StandingsTeam[], restrictions: PickRestrictions = {}): DraftField {
  const lottery: Array<Omit<LotteryTeam, 'recordRank'> & { row: StandingsTeam }> = [];
  const rest: StandingsTeam[] = [];
  for (const conference of ['East', 'West'] as const) {
    conferenceSeeds(teams, conference).forEach((row, i) => {
      const seed = i + 1;
      if (seed <= 7) { rest.push(row); return; }
      const group: LotteryGroup = seed === 8 ? 'sevenEightLoser' : seed <= 10 ? 'playInSeed' : 'missedPlayIn';
      lottery.push({ abbrev: row.abbrev, group, balls: BALLS[group], floor: LOTTERY_SIZE, conferenceSeed: seed, row });
    });
  }
  // The three worst records among the teams that missed the play-in are relegated.
  lottery
    .filter(t => t.group === 'missedPlayIn')
    .sort((a, b) => worseFirst(a.row, b.row))
    .slice(0, 3)
    .forEach(t => { t.group = 'relegated'; t.balls = BALLS.relegated; t.floor = RELEGATED_FLOOR; });

  lottery.sort((a, b) => worseFirst(a.row, b.row));
  rest.sort(worseFirst);
  const noFirst = new Set(restrictions.noFirst ?? []);
  const noTopFive = new Set(restrictions.noTopFive ?? []);
  return {
    lottery: lottery.map((t, i) => ({
      abbrev: t.abbrev,
      group: t.group,
      balls: t.balls,
      floor: t.floor,
      conferenceSeed: t.conferenceSeed,
      recordRank: i + 1,
      ...(noFirst.has(t.abbrev) ? { barredFromFirst: true } : {}),
      ...(noTopFive.has(t.abbrev) ? { barredFromTopFive: true } : {}),
    })),
    rest: rest.map(t => t.abbrev),
  };
}

/**
 * Chance of the No. 1 pick, in percent. Exact: a team's balls out of the balls of
 * every team allowed to pick first (37 with no team barred; 31 for 2027, which
 * gives 9.7%, 6.5% and 3.2%).
 */
export function firstPickOdds(field: readonly LotteryTeam[], team: LotteryTeam): number {
  if (team.barredFromFirst || team.barredFromTopFive) return 0;
  const total = field.filter(t => !t.barredFromFirst && !t.barredFromTopFive).reduce((s, t) => s + t.balls, 0);
  return total ? (team.balls / total) * 100 : 0;
}

/** mulberry32: the same small seeded generator the season odds use. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The consecutive-year rule: a team drawn higher than its own pick may land is
 * moved down to the first pick it may have, and the teams behind it move up.
 */
export function applyRestrictions<T extends Pick<LotteryTeam, 'barredFromFirst' | 'barredFromTopFive'>>(order: readonly T[]): T[] {
  const out = [...order];
  for (const t of order) {
    if (!t.barredFromTopFive) continue;
    const i = out.indexOf(t);
    if (i < 5) { out.splice(i, 1); out.splice(5, 0, t); }
  }
  if (out[0]?.barredFromFirst) {
    const next = out.findIndex(t => !t.barredFromFirst);
    if (next > 0) { const [moved] = out.splice(0, 1); out.splice(next, 0, moved); }
  }
  return out;
}

/** One drawing: the 16 lottery teams in pick order (index 0 = No. 1). */
export function drawLottery(field: readonly LotteryTeam[], rand: () => number): string[] {
  const left = [...field];
  const drawn: LotteryTeam[] = [];
  for (let pick = 1; left.length > 0; pick++) {
    // Teams with a floor must be drawn once they exactly fill the picks left through it.
    const floors = [...new Set(left.map(t => t.floor))].sort((a, b) => a - b);
    let pool = left;
    for (const floor of floors) {
      const due = left.filter(t => t.floor <= floor);
      if (due.length >= floor - pick + 1) { pool = due; break; }
    }
    const balls = pool.reduce((s, t) => s + t.balls, 0);
    let roll = rand() * balls;
    let winner = pool[pool.length - 1];
    for (const t of pool) {
      roll -= t.balls;
      if (roll < 0) { winner = t; break; }
    }
    drawn.push(winner);
    left.splice(left.indexOf(winner), 1);
  }
  return applyRestrictions(drawn).map(t => t.abbrev);
}

export interface LotteryOutlook {
  abbrev: string;
  /** Percent chance of No. 1. */
  first: number;
  /** Percent chance of a top-three, top-five and top-ten pick. */
  topThree: number;
  topFive: number;
  topTen: number;
  /** Mean pick over the simulated drawings. */
  averagePick: number;
  /** Best and worst pick the team can get. */
  best: number;
  worst: number;
}

const OUTLOOK_DRAWS = 20000;
const OUTLOOK_SEED = 2027;

/** Each lottery team's outlook over many drawings. Deterministic: fixed seed, fixed number of drawings. */
export function lotteryOutlook(field: readonly LotteryTeam[], draws = OUTLOOK_DRAWS): LotteryOutlook[] {
  const rand = seededRandom(OUTLOOK_SEED);
  const tally = new Map(field.map(t => [t.abbrev, { sum: 0, three: 0, five: 0, ten: 0 }]));
  for (let i = 0; i < draws; i++) {
    drawLottery(field, rand).forEach((abbrev, slot) => {
      const t = tally.get(abbrev)!;
      t.sum += slot + 1;
      if (slot < 3) t.three++;
      if (slot < 5) t.five++;
      if (slot < 10) t.ten++;
    });
  }
  return field.map(t => {
    const n = tally.get(t.abbrev)!;
    return {
      abbrev: t.abbrev,
      first: firstPickOdds(field, t),
      topThree: (n.three / draws) * 100,
      topFive: (n.five / draws) * 100,
      topTen: (n.ten / draws) * 100,
      averagePick: n.sum / draws,
      best: t.barredFromTopFive ? 6 : t.barredFromFirst ? 2 : 1,
      worst: t.floor,
    };
  });
}

/**
 * The projected lottery order: no drawing, the 16 teams in order of the pick
 * they can expect (more balls first, then the No. 12 floor), the worse record
 * first among teams with the same chances, and the consecutive-year rule
 * applied. This is the order the hub and team pages show; the simulator runs a
 * real drawing instead.
 */
export function projectedLotteryOrder(field: readonly LotteryTeam[]): string[] {
  // Teams with the same balls and floor have the same expected pick, so the sort needs no simulation.
  const sorted = [...field].sort((a, b) => b.balls - a.balls || a.floor - b.floor || a.recordRank - b.recordRank);
  return applyRestrictions(sorted).map(t => t.abbrev);
}

export interface DraftSlot {
  /** 1 to 60. */
  pick: number;
  round: 1 | 2;
  /** The team whose record earned the slot. */
  original: string;
}

/** All 60 slots from a lottery result: by the team that earned each one, before trades. */
export function draftSlots(lotteryOrder: readonly string[], rest: readonly string[]): DraftSlot[] {
  const first = [...lotteryOrder, ...rest];
  const second = [...lotteryOrder].reverse().concat(rest);
  return [
    ...first.map((original, i) => ({ pick: i + 1, round: 1 as const, original })),
    ...second.map((original, i) => ({ pick: first.length + i + 1, round: 2 as const, original })),
  ];
}
