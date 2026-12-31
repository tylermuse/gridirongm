/**
 * Who owns each 2027 NBA draft pick, once the order is known.
 *
 * Hand-checked data, not generated. Every obligation below is from RealGM's
 * "Future Draft Pick Details" page, read in full on 2026-12-30 (it covers
 * transactions through 2026-12-19), and was checked row by row against
 * Tankathon's 30 team pages and Hoops Rumors' two 2027 traded-pick trackers:
 * no disagreement on any of the 60 picks. A pick that is not mentioned here
 * belongs to the team that earned it. No 2027 pick is forfeited. Update this
 * file when a 2027 pick is traded.
 *
 * Most 2027 picks carry a condition that depends on where they land (a
 * protected range, a swap right, "the more favorable of two"), so ownership is
 * a function of the draft order, not a table. `resolveOwnership` applies each
 * obligation to an order; `OBLIGATIONS` describes them for the pages.
 *
 * A swap right is assumed to be used whenever it gives its holder the better
 * pick, which is what a team would do.
 */

import type { DraftSlot } from './lottery';

export const PICKS_SOURCES = [
  { name: 'RealGM future draft pick details', url: 'https://basketball.realgm.com/nba/draft/future_drafts/detailed' },
  { name: 'Tankathon team pages', url: 'https://www.tankathon.com/full-draft' },
  { name: 'Hoops Rumors traded first-round picks for 2027', url: 'https://www.hoopsrumors.com/2026/09/traded-first-round-picks-for-2027-nba-draft.html' },
];
/** The day the sources were read, and the last transaction they cover. */
export const PICKS_READ = '2026-12-30';
export const PICKS_TRADES_THROUGH = '2026-12-19';

export interface OwnedPick extends DraftSlot {
  /** The team that makes the pick. */
  owner: string;
}

export interface Obligation {
  round: 1 | 2;
  /** Every team with a stake in it. */
  teams: string[];
  text: string;
}

/** Plain-language list of every 2027 pick that is not simply its team's own. */
export const OBLIGATIONS: Obligation[] = [
  // Round 1
  { round: 1, teams: ['ATL', 'SAS'], text: "San Antonio owns Atlanta's first-round pick outright." },
  { round: 1, teams: ['NOP', 'MIL', 'ATL'], text: "New Orleans gets the better of its own and Milwaukee's first-round picks. Atlanta gets the other one unless it lands in the top four, in which case New Orleans keeps both." },
  { round: 1, teams: ['NYK', 'BKN', 'NOP'], text: "New York's first-round pick goes to Brooklyn if it lands 1-16 and to New Orleans if it lands 17-30." },
  { round: 1, teams: ['HOU', 'BKN'], text: "Houston can swap its own first-round pick for Brooklyn's." },
  { round: 1, teams: ['PHX', 'HOU'], text: "Houston owns Phoenix's first-round pick outright." },
  { round: 1, teams: ['DAL', 'CHA'], text: "Dallas' first-round pick goes to Charlotte unless it lands in the top two." },
  { round: 1, teams: ['MIA', 'CHA'], text: "Miami's first-round pick goes to Charlotte unless it lands in the top 14." },
  { round: 1, teams: ['UTA', 'CLE', 'MIN', 'MEM', 'PHX'], text: "Of the Utah, Cleveland and Minnesota first-round picks, Memphis gets the best, Utah the second best and Phoenix the last." },
  { round: 1, teams: ['DEN', 'OKC'], text: "Denver's first-round pick goes to Oklahoma City unless it lands in the top five." },
  { round: 1, teams: ['SAS', 'SAC', 'OKC'], text: "San Antonio's first-round pick goes to Sacramento if it lands 1-16 and to Oklahoma City if it lands 17-30." },
  { round: 1, teams: ['OKC', 'LAC', 'DEN', 'TOR'], text: "Oklahoma City can swap its own pick or the Denver pick for the Clippers' first-round pick, and the Clippers can then swap the pick they hold for Toronto's." },
  { round: 1, teams: ['LAL', 'MEM'], text: "The Lakers' first-round pick goes to Memphis unless it lands in the top four." },
  // Round 2
  { round: 2, teams: ['ATL', 'DAL'], text: "Atlanta's second-round pick goes to Dallas only if it lands 56-60." },
  { round: 2, teams: ['BOS', 'ORL', 'UTA', 'PHX'], text: "Of the Boston and Orlando second-round picks, Utah gets the better and Phoenix the other." },
  { round: 2, teams: ['BKN', 'DAL', 'WAS', 'MIL'], text: "Of the Brooklyn and Dallas second-round picks, Washington gets the better and Milwaukee the other." },
  { round: 2, teams: ['MEM', 'CHA'], text: "Charlotte owns Memphis' second-round pick." },
  { round: 2, teams: ['NOP', 'POR', 'CHA', 'HOU'], text: "Of the New Orleans and Portland second-round picks, Charlotte gets the better. Portland keeps the other unless it lands 56-60, when it goes to Houston." },
  { round: 2, teams: ['CHA', 'SAC', 'OKC', 'SAS'], text: "Charlotte's second-round pick goes to Sacramento if San Antonio's first-round pick lands 17-30. If that pick lands 1-16, Oklahoma City gets both Charlotte's and Sacramento's second-round picks instead." },
  { round: 2, teams: ['CLE', 'CHI'], text: "Chicago owns Cleveland's second-round pick." },
  { round: 2, teams: ['CHI', 'OKC'], text: "Oklahoma City owns Chicago's second-round pick." },
  { round: 2, teams: ['DEN', 'UTA'], text: "Utah owns Denver's second-round pick." },
  { round: 2, teams: ['GSW', 'PHX', 'PHI', 'WAS'], text: "Of the Golden State and Phoenix second-round picks, Philadelphia gets the better and Washington the other." },
  { round: 2, teams: ['OKC', 'HOU', 'IND', 'MIA', 'PHI', 'NOP', 'NYK', 'SAS'], text: "Of the Oklahoma City, Houston, Indiana and Miami second-round picks, Philadelphia gets the best, New Orleans the second best and New York the third. San Antonio gets the better of its own second-round pick and the last of those four, and Miami gets the other." },
  { round: 2, teams: ['PHI', 'WAS'], text: "Philadelphia then holds three second-round picks (its own and the two above) and owes Washington the second best of them." },
  { round: 2, teams: ['UTA', 'IND'], text: "Indiana owns Utah's second-round pick." },
  { round: 2, teams: ['LAC', 'UTA'], text: "Utah owns the Clippers' second-round pick." },
  { round: 2, teams: ['LAL', 'NOP', 'MEM'], text: "The Lakers' second-round pick goes to New Orleans, or to Memphis if the Lakers keep their first-round pick." },
  { round: 2, teams: ['MIN', 'POR'], text: "Portland owns Minnesota's second-round pick." },
  { round: 2, teams: ['WAS', 'NYK'], text: "New York owns Washington's second-round pick." },
];

/** Apply every 2027 obligation to a draft order. Returns all 60 picks with their owners, in pick order. */
export function resolveOwnership(slots: readonly DraftSlot[]): OwnedPick[] {
  const key = (round: 1 | 2, team: string) => `${round}:${team}`;
  const pickNo = new Map(slots.map(s => [key(s.round, s.original), s.pick]));
  const owner = new Map(slots.map(s => [key(s.round, s.original), s.original]));
  const no = (round: 1 | 2, team: string) => {
    const n = pickNo.get(key(round, team));
    if (n == null) throw new Error(`No round ${round} slot for ${team}`);
    return n;
  };
  const give = (round: 1 | 2, original: string, to: string) => { owner.set(key(round, original), to); };
  /** Picks by the team that earned them, most favorable (earliest) first. */
  const best = (round: 1 | 2, originals: string[]) => [...originals].sort((a, b) => no(round, a) - no(round, b));

  // ── Round 1 ────────────────────────────────────────────────────────────────
  give(1, 'ATL', 'SAS');
  {
    const [better, other] = best(1, ['NOP', 'MIL']);
    give(1, better, 'NOP');
    give(1, other, no(1, other) > 4 ? 'ATL' : 'NOP');
  }
  give(1, 'NYK', no(1, 'NYK') <= 16 ? 'BKN' : 'NOP');
  {
    const [better, other] = best(1, ['HOU', 'BKN']);
    give(1, better, 'HOU');
    give(1, other, 'BKN');
  }
  give(1, 'PHX', 'HOU');
  if (no(1, 'DAL') > 2) give(1, 'DAL', 'CHA');
  if (no(1, 'MIA') > 14) give(1, 'MIA', 'CHA');
  {
    const [first, second, third] = best(1, ['UTA', 'CLE', 'MIN']);
    give(1, first, 'MEM');
    give(1, second, 'UTA');
    give(1, third, 'PHX');
  }
  const sasToOkc = no(1, 'SAS') >= 17;
  give(1, 'SAS', sasToOkc ? 'OKC' : 'SAC');
  {
    // Oklahoma City holds its own pick and, outside the top five, Denver's. It swaps
    // the worse of them for the Clippers' pick when that is the better one, so the
    // Clippers end up with the last of the group. They can then swap it for Toronto's.
    const okcSide = no(1, 'DEN') > 5 ? ['OKC', 'DEN'] : ['OKC'];
    const group = best(1, [...okcSide, 'LAC']);
    const clippersHold = group[group.length - 1];
    group.slice(0, -1).forEach(original => give(1, original, 'OKC'));
    const [better, other] = best(1, [clippersHold, 'TOR']);
    give(1, better, 'LAC');
    give(1, other, 'TOR');
  }
  const lakersConvey = no(1, 'LAL') > 4;
  if (lakersConvey) give(1, 'LAL', 'MEM');

  // ── Round 2 ────────────────────────────────────────────────────────────────
  if (no(2, 'ATL') >= 56) give(2, 'ATL', 'DAL');
  {
    const [better, other] = best(2, ['BOS', 'ORL']);
    give(2, better, 'UTA');
    give(2, other, 'PHX');
  }
  {
    const [better, other] = best(2, ['BKN', 'DAL']);
    give(2, better, 'WAS');
    give(2, other, 'MIL');
  }
  give(2, 'MEM', 'CHA');
  {
    const [better, other] = best(2, ['NOP', 'POR']);
    give(2, better, 'CHA');
    give(2, other, no(2, other) >= 56 ? 'HOU' : 'POR');
  }
  if (sasToOkc) {
    give(2, 'CHA', 'SAC');
  } else {
    give(2, 'CHA', 'OKC');
    give(2, 'SAC', 'OKC');
  }
  give(2, 'CLE', 'CHI');
  give(2, 'CHI', 'OKC');
  give(2, 'DEN', 'UTA');
  const [gswPhxBetter, gswPhxOther] = best(2, ['GSW', 'PHX']);
  give(2, gswPhxOther, 'WAS');
  const [four1, four2, four3, four4] = best(2, ['OKC', 'HOU', 'IND', 'MIA']);
  give(2, four2, 'NOP');
  give(2, four3, 'NYK');
  {
    const [better, other] = best(2, [four4, 'SAS']);
    give(2, better, 'SAS');
    give(2, other, 'MIA');
  }
  {
    const [first, second, third] = best(2, ['PHI', gswPhxBetter, four1]);
    give(2, first, 'PHI');
    give(2, second, 'WAS');
    give(2, third, 'PHI');
  }
  give(2, 'UTA', 'IND');
  give(2, 'LAC', 'UTA');
  give(2, 'LAL', lakersConvey ? 'NOP' : 'MEM');
  give(2, 'MIN', 'POR');
  give(2, 'WAS', 'NYK');

  return slots.map(s => ({ ...s, owner: owner.get(key(s.round, s.original))! }));
}

/** Every pick left with the team that earned it: the order before any trade. */
export function ownPicksOnly(slots: readonly DraftSlot[]): OwnedPick[] {
  return slots.map(s => ({ ...s, owner: s.original }));
}
