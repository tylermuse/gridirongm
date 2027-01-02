/**
 * NBA playoff machine: the bracket logic behind /predictions/playoff-machine.
 *
 * BS Football's machine has the visitor pick every remaining game. The NBA has
 * hundreds left, so here the visitor sets each conference's final standings
 * (starting from the projected order on /predictions), plays the play-in, and
 * picks each best-of-seven series through the Finals.
 *
 * Everything here is a pure function of (teams, standings order, picks), so the
 * page can render the same bracket on the server and in the browser, and the
 * unit tests (tests/unit/hoops-playoffMachine.test.ts) can drive it directly.
 *
 * Win chances use the same model as the weekly odds (gameModel.ts), including
 * the part that says a rating is not exact: see "How sure the model is" below.
 *
 * Format (per conference)
 *  - Seeds 1-6 go straight to the first round.
 *  - Play-in: 7 hosts 8, and the winner is the 7 seed. 9 hosts 10, and the
 *    loser is out. The loser of 7/8 hosts the winner of 9/10 for the 8 seed.
 *  - First round 1v8, 4v5, 3v6, 2v7; the bracket is fixed (no reseeding), so
 *    1/8 meets 4/5 and 3/6 meets 2/7. Best of seven, 2-2-1-1-1, home court to
 *    the better seed.
 *  - Finals: home court to the better seed, then to the team projected for
 *    more wins (a stand-in for the better record, which is the real rule).
 *
 * Imports are relative (no `@/`) so the root vitest run can load this file.
 */
import { HOME_COURT, hostsGame, winProb } from './gameModel';

export const CONFS = ['East', 'West'] as const;
export type Conf = (typeof CONFS)[number];

/** What the machine needs to know about a team. Built on the server from getNbaOdds(). */
export interface MachineTeam {
  abbrev: string;
  slug: string;
  city: string;
  name: string;
  color: string;
  conference: Conf;
  record: string;
  projectedWins: number;
  /** Points per game against a league-average team, at playoff time. */
  rating: number;
  /** How unsure the forecast is about that rating: one standard deviation, in points. 0 means exact. */
  ratingSd: number;
  /** Weekly forecast, in percent: reach the first round / win the title. */
  playoffs: number;
  champion: number;
}

/** Each conference's standings, best first, as team abbreviations. */
export type Order = Record<Conf, string[]>;

export const PLAY_IN_SLOTS = ['pi78', 'pi910', 'pi8'] as const;
export const SERIES_SLOTS = ['r1a', 'r1b', 'r1c', 'r1d', 'sfa', 'sfb', 'cf'] as const;
export const CONF_SLOTS = [...PLAY_IN_SLOTS, ...SERIES_SLOTS] as const;
export type ConfSlot = (typeof CONF_SLOTS)[number];
export const FINALS = 'finals';
export const slotId = (conf: Conf, slot: ConfSlot): string => `${conf}.${slot}`;

/** Every matchup, in an order where each one's teams are settled by the ones before it. */
export const SLOT_IDS: string[] = [...CONFS.flatMap(c => CONF_SLOTS.map(s => slotId(c, s))), FINALS];

/** `games` is the series length (4-7) when it is known, which is when the machine simulated it. */
export interface Pick { winner: string; games?: number }
export type Picks = Record<string, Pick>;

export type Round = 'playIn' | 'first' | 'semis' | 'confFinals' | 'finals';

/** A team in a matchup. `seed` is its standings place in the play-in (7-10) and its playoff seed after (1-8). */
export interface Entrant { abbrev: string; seed: number }

export interface Matchup {
  id: string;
  /** Null for the Finals. */
  conf: Conf | null;
  round: Round;
  bestOf: 1 | 7;
  /** The side with home court (the host, in the play-in). Null until the games before it are picked. */
  home: Entrant | null;
  away: Entrant | null;
  /**
   * The model's chance that `home` wins the game or the series, 0-1, as it stood
   * before this matchup was picked. Null until both teams are known.
   */
  homeWin: number | null;
  winner: string | null;
  loser: string | null;
  games: number | null;
}

export interface Bracket {
  matchups: Record<string, Matchup>;
  /** Playoff seeds 1-8. Seeds 7 and 8 are null until the play-in decides them. */
  seeds: Record<Conf, Array<string | null>>;
  /** The picks that still apply: a pick is dropped once its team is no longer in that matchup. */
  picks: Picks;
  decided: number;
  champion: string | null;
  /** What the picks so far say about each team that has played. A team not listed is at its rating. */
  form: Record<string, Form>;
}

// ─── Win chances ────────────────────────────────────────────────────────

/** Chance the home team wins one game. */
export function gameWinProb(homeRating: number, awayRating: number): number {
  return winProb(homeRating - awayRating + HOME_COURT);
}

export interface SeriesOdds {
  /** Chance the team with home court wins the series. */
  win: number;
  /** Chance it wins in exactly 4, 5, 6 and 7 games. */
  hiIn: [number, number, number, number];
  /** Chance the other team wins in exactly 4, 5, 6 and 7 games. */
  loIn: [number, number, number, number];
}

/**
 * Best-of-seven from the home-court team's chance in a home game and in a road
 * game. Exact: walks every (wins, losses) state in game order.
 */
export function seriesFromGames(pHome: number, pRoad: number): SeriesOdds {
  const hiIn: SeriesOdds['hiIn'] = [0, 0, 0, 0];
  const loIn: SeriesOdds['loIn'] = [0, 0, 0, 0];
  const state = [0, 1, 2, 3].map(() => [0, 0, 0, 0]); // state[hi wins][lo wins]
  state[0][0] = 1;
  for (let g = 0; g < 7; g++) {
    const pw = hostsGame(g) ? pHome : pRoad;
    for (let a = 0; a <= 3; a++) {
      const b = g - a;
      if (b < 0 || b > 3) continue;
      const p = state[a][b];
      if (!p) continue;
      if (a === 3) hiIn[g - 3] += p * pw; else state[a + 1][b] += p * pw;
      if (b === 3) loIn[g - 3] += p * (1 - pw); else state[a][b + 1] += p * (1 - pw);
    }
  }
  return { win: hiIn[0] + hiIn[1] + hiIn[2] + hiIn[3], hiIn, loIn };
}

/** Best-of-seven between two ratings; `hiRating` belongs to the team with home court. */
export function seriesOdds(hiRating: number, loRating: number): SeriesOdds {
  return seriesFromGames(gameWinProb(hiRating, loRating), 1 - gameWinProb(loRating, hiRating));
}

// ─── How sure the model is about each team ──────────────────────────────

/**
 * The weekly forecast does not take a rating as exact. Each season it simulates
 * gives every team one "true strength" error that lasts the whole season
 * (nbaOdds.ts), so a favorite's title chance is lower than its rating alone
 * would give, and the team that wins an upset is usually a team that drew a good
 * error.
 *
 * The machine reaches the same numbers without simulating. Each team is spread
 * over seven strength levels, the Gauss-Hermite points of a normal curve
 * `ratingSd` wide, and a `Form` is the chance it sits at each level. A team
 * starts on the curve itself (LEVEL_W). Every result it is picked to win or
 * lose then reweights its levels (`learn`), so a team sent through an upset
 * carries a little credit for it into its next series.
 */
const LEVEL_Z = [-3.7504397177, -2.3667594107, -1.1544053947, 0, 1.1544053947, 2.3667594107, 3.7504397177];
const LEVEL_W = [0.0005482689, 0.030757124, 0.2401231786, 0.4571428571, 0.2401231786, 0.030757124, 0.0005482689];

/** The chance a team sits at each strength level. Sums to 1. */
export type Form = number[];
const START: Form = LEVEL_W;

/** [home level][away level]: the chance the home side wins when both strengths are known. */
type WinTable = number[][];

const tables = new Map<string, WinTable>();

function winTable(home: MachineTeam, away: MachineTeam, bestOf: 1 | 7): WinTable {
  const hSd = home.ratingSd || 0, aSd = away.ratingSd || 0;
  const key = `${bestOf}|${home.rating}|${hSd}|${away.rating}|${aSd}`;
  let table = tables.get(key);
  if (!table) {
    table = LEVEL_Z.map(zh => LEVEL_Z.map(za => {
      const h = home.rating + hSd * zh, a = away.rating + aSd * za;
      return bestOf === 1 ? gameWinProb(h, a) : seriesOdds(h, a).win;
    }));
    if (tables.size > 4000) tables.clear();
    tables.set(key, table);
  }
  return table;
}

/** Chance the home side wins, weighing every strength the two teams might have. */
function expectWin(table: WinTable, home: Form, away: Form): number {
  let p = 0;
  for (let i = 0; i < home.length; i++) {
    if (!home[i]) continue;
    for (let j = 0; j < away.length; j++) p += home[i] * away[j] * table[i][j];
  }
  return p;
}

/** What a result says about the two teams: each one's form once it is known who won. */
function learn(table: WinTable, home: Form, away: Form, homeWon: boolean): [Form, Form] {
  const h = home.map(() => 0), a = away.map(() => 0);
  let total = 0;
  for (let i = 0; i < home.length; i++) {
    for (let j = 0; j < away.length; j++) {
      const p = home[i] * away[j] * (homeWon ? table[i][j] : 1 - table[i][j]);
      h[i] += p; a[j] += p; total += p;
    }
  }
  return total > 0 ? [h.map(x => x / total), a.map(x => x / total)] : [home, away];
}

/**
 * The chance the home side wins one game (`bestOf` 1) or a best-of-seven
 * between two teams nothing has been picked for yet.
 */
export function matchupWinProb(home: MachineTeam, away: MachineTeam, bestOf: 1 | 7): number {
  return expectWin(winTable(home, away, bestOf), START, START);
}

// ─── Standings order ────────────────────────────────────────────────────

/** Projected standings: most projected wins first, as on the /predictions tables. */
export function defaultOrder(teams: MachineTeam[]): Order {
  const sorted = (c: Conf) => teams
    .filter(t => t.conference === c)
    .sort((a, b) => b.projectedWins - a.projectedWins || b.champion - a.champion || a.abbrev.localeCompare(b.abbrev))
    .map(t => t.abbrev);
  return { East: sorted('East'), West: sorted('West') };
}

/** Move the team at `from` to `to` (0-based places); everyone between shifts one place. */
export function moveTeam(order: Order, conf: Conf, from: number, to: number): Order {
  const list = [...order[conf]];
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return order;
  const [team] = list.splice(from, 1);
  list.splice(to, 0, team);
  return { ...order, [conf]: list };
}

export function sameOrder(a: Order, b: Order): boolean {
  return CONFS.every(c => a[c].length === b[c].length && a[c].every((t, i) => t === b[c][i]));
}

// ─── The bracket ────────────────────────────────────────────────────────

const validGames = (n: unknown): n is number => n === 4 || n === 5 || n === 6 || n === 7;

/** Better seed first. Keeps the given order while either side is still open. */
function bySeed(x: Entrant | null, y: Entrant | null): [Entrant | null, Entrant | null] {
  return x && y && y.seed < x.seed ? [y, x] : [x, y];
}

/** Finals home court: better seed, then more projected wins, then the better rating, then the East. */
export function finalsOrder(
  east: Entrant | null, west: Entrant | null, by: Map<string, MachineTeam>,
): [Entrant | null, Entrant | null] {
  if (!east || !west) return [east, west];
  const e = by.get(east.abbrev), w = by.get(west.abbrev);
  const d = east.seed - west.seed
    || (w?.projectedWins ?? 0) - (e?.projectedWins ?? 0)
    || (w?.rating ?? 0) - (e?.rating ?? 0);
  return d <= 0 ? [east, west] : [west, east];
}

/**
 * Lay out every matchup from the standings and the picks so far. A pick only
 * counts while its team is in that matchup, so changing the standings or an
 * earlier result clears the later picks it made impossible.
 */
export function resolveBracket(teams: MachineTeam[], order: Order, picks: Picks): Bracket {
  const by = new Map(teams.map(t => [t.abbrev, t]));
  const matchups: Record<string, Matchup> = {};
  const kept: Picks = {};
  const form: Bracket['form'] = {};
  const seeds: Bracket['seeds'] = { East: [], West: [] };

  const make = (id: string, conf: Conf | null, round: Round, home: Entrant | null, away: Entrant | null): Matchup => {
    const bestOf = round === 'playIn' ? 1 : 7;
    const m: Matchup = { id, conf, round, bestOf, home, away, homeWin: null, winner: null, loser: null, games: null };
    const h = home && by.get(home.abbrev), a = away && by.get(away.abbrev);
    if (home && away && h && a) {
      const table = winTable(h, a, bestOf);
      const hForm = form[home.abbrev] ?? START, aForm = form[away.abbrev] ?? START;
      m.homeWin = expectWin(table, hForm, aForm);
      const pick = picks[id];
      if (pick && (pick.winner === home.abbrev || pick.winner === away.abbrev)) {
        m.winner = pick.winner;
        m.loser = pick.winner === home.abbrev ? away.abbrev : home.abbrev;
        m.games = bestOf === 7 && validGames(pick.games) ? pick.games : null;
        kept[id] = m.games ? { winner: m.winner, games: m.games } : { winner: m.winner };
        [form[home.abbrev], form[away.abbrev]] = learn(table, hForm, aForm, m.winner === home.abbrev);
      }
    }
    matchups[id] = m;
    return m;
  };
  const winnerOf = (m: Matchup): Entrant | null => (m.winner ? (m.winner === m.home?.abbrev ? m.home : m.away) : null);
  const loserOf = (m: Matchup): Entrant | null => (m.loser ? (m.loser === m.home?.abbrev ? m.home : m.away) : null);

  const champs: Record<Conf, Entrant | null> = { East: null, West: null };
  for (const c of CONFS) {
    const s = order[c];
    const at = (i: number): Entrant | null => (s[i] ? { abbrev: s[i], seed: i + 1 } : null);
    const reseed = (e: Entrant | null, seed: number): Entrant | null => (e ? { abbrev: e.abbrev, seed } : null);

    const pi78 = make(slotId(c, 'pi78'), c, 'playIn', at(6), at(7));
    const pi910 = make(slotId(c, 'pi910'), c, 'playIn', at(8), at(9));
    const pi8 = make(slotId(c, 'pi8'), c, 'playIn', loserOf(pi78), winnerOf(pi910));
    const seed7 = reseed(winnerOf(pi78), 7);
    const seed8 = reseed(winnerOf(pi8), 8);
    seeds[c] = [...[0, 1, 2, 3, 4, 5].map(i => s[i] ?? null), seed7?.abbrev ?? null, seed8?.abbrev ?? null];

    const r1a = make(slotId(c, 'r1a'), c, 'first', at(0), seed8);
    const r1b = make(slotId(c, 'r1b'), c, 'first', at(3), at(4));
    const r1c = make(slotId(c, 'r1c'), c, 'first', at(2), at(5));
    const r1d = make(slotId(c, 'r1d'), c, 'first', at(1), seed7);
    const sfa = make(slotId(c, 'sfa'), c, 'semis', ...bySeed(winnerOf(r1a), winnerOf(r1b)));
    const sfb = make(slotId(c, 'sfb'), c, 'semis', ...bySeed(winnerOf(r1c), winnerOf(r1d)));
    const cf = make(slotId(c, 'cf'), c, 'confFinals', ...bySeed(winnerOf(sfa), winnerOf(sfb)));
    champs[c] = winnerOf(cf);
  }
  const finals = make(FINALS, null, 'finals', ...finalsOrder(champs.East, champs.West, by));

  return {
    matchups,
    seeds,
    picks: kept,
    decided: SLOT_IDS.filter(id => matchups[id].winner).length,
    champion: finals.winner,
    form,
  };
}

// ─── Filling the bracket in ─────────────────────────────────────────────

export type Rng = () => number;

/** Play one open matchup, game by game, between teams whose strengths are known for this run. */
function simMatchup(m: Matchup, strength: Map<string, number>, rng: Rng): Pick | null {
  if (!m.home || !m.away) return null;
  const hi = strength.get(m.home.abbrev), lo = strength.get(m.away.abbrev);
  if (hi === undefined || lo === undefined) return null;
  const pHome = gameWinProb(hi, lo), pRoad = 1 - gameWinProb(lo, hi);
  if (m.bestOf === 1) return { winner: rng() < pHome ? m.home.abbrev : m.away.abbrev };
  let a = 0, b = 0, g = 0;
  while (a < 4 && b < 4) {
    if (rng() < (hostsGame(g) ? pHome : pRoad)) a++; else b++;
    g++;
  }
  return { winner: a === 4 ? m.home.abbrev : m.away.abbrev, games: g };
}

/** Decide every open matchup in bracket order, keeping the picks already made. */
function fillBracket(teams: MachineTeam[], order: Order, picks: Picks, choose: (m: Matchup) => Pick | null): Picks {
  let next = resolveBracket(teams, order, picks).picks;
  for (const id of SLOT_IDS) {
    const m = resolveBracket(teams, order, next).matchups[id];
    if (m.winner) continue;
    const pick = choose(m);
    if (pick) next = { ...next, [id]: pick };
  }
  return next;
}

/**
 * "Sim the rest": play out everything that is not picked yet. Like one season
 * of the weekly forecast, each run first settles how good every team really is
 * (a strength level drawn from its form, so the picks already made count), then
 * plays the open games with those strengths.
 */
export function simRest(teams: MachineTeam[], order: Order, picks: Picks, rng: Rng = Math.random): Picks {
  const { form } = resolveBracket(teams, order, picks);
  const strength = new Map<string, number>();
  for (const t of teams) {
    const f = form[t.abbrev] ?? START;
    let level = 0;
    for (let r = rng(); level < f.length - 1 && r >= f[level]; level++) r -= f[level];
    strength.set(t.abbrev, t.rating + (t.ratingSd || 0) * LEVEL_Z[level]);
  }
  return fillBracket(teams, order, picks, m => simMatchup(m, strength, rng));
}

/** Give every open matchup to the team the model favors. */
export function pickFavorites(teams: MachineTeam[], order: Order, picks: Picks): Picks {
  return fillBracket(teams, order, picks, m => (
    m.home && m.away && m.homeWin !== null ? { winner: m.homeWin >= 0.5 ? m.home.abbrev : m.away.abbrev } : null
  ));
}

// ─── Chances from here ──────────────────────────────────────────────────

/** Percent chances given the standings and the picks so far. */
export interface TeamChances { playoffs: number; confTitle: number; champion: number }

/** Who could be in a bracket slot: each team's chance of being there, split over its strength levels. */
type Slot = Array<{ e: Entrant; mass: Form }>;

const massOf = (f: Form): number => f.reduce((sum, x) => sum + x, 0);

/**
 * Every team's chance to reach the first round, win its conference and win the
 * title, with the standings as set and the picks made, and every open game left
 * to the model. Exact up to the seven strength levels (no simulation): the
 * eight ways each play-in can go are walked one by one, and inside each the two
 * halves of the bracket are independent until the conference finals.
 *
 * One small shortcut: when a play-in is still open, the 7 seed and the 8 seed
 * are each given what their own games say about them, but not the little that
 * the 7/8 game says about the pair together. They can only meet again in the
 * conference finals, and the difference is far below the rounding on the page.
 */
export function titleChances(teams: MachineTeam[], order: Order, picks: Picks): Map<string, TeamChances> {
  const by = new Map(teams.map(t => [t.abbrev, t]));
  const bracket = resolveBracket(teams, order, picks);
  const out = new Map<string, TeamChances>(teams.map(t => [t.abbrev, { playoffs: 0, confTitle: 0, champion: 0 }]));
  const add = (abbrev: string, key: keyof TeamChances, p: number) => { const o = out.get(abbrev); if (o) o[key] += p * 100; };
  const formOf = (abbrev: string): Form => bracket.form[abbrev] ?? START;
  const table = (home: Entrant, away: Entrant, bestOf: 1 | 7) => winTable(by.get(home.abbrev)!, by.get(away.abbrev)!, bestOf);

  /** The ways one play-in game can go: one way if it is picked, otherwise both, with each team's form after it. */
  const game = (home: Entrant, hForm: Form, away: Entrant, aForm: Form, id: string) => {
    const m = bracket.matchups[id];
    if (m.winner) {
      // resolveBracket has already folded this result into both teams' form.
      const w = m.winner === home.abbrev ? home : away, l = w === home ? away : home;
      return [{ w, l, p: 1, wForm: formOf(w.abbrev), lForm: formOf(l.abbrev) }];
    }
    const t = table(home, away, 1);
    const pHome = expectWin(t, hForm, aForm);
    const ways: Array<{ w: Entrant; l: Entrant; p: number; wForm: Form; lForm: Form }> = [];
    if (pHome > 0) { const [h, a] = learn(t, hForm, aForm, true); ways.push({ w: home, l: away, p: pHome, wForm: h, lForm: a }); }
    if (pHome < 1) { const [h, a] = learn(t, hForm, aForm, false); ways.push({ w: away, l: home, p: 1 - pHome, wForm: a, lForm: h }); }
    return ways;
  };

  /** Who comes out of a series between the teams in two slots, and how strong they are likely to be. */
  const series = (A: Slot, B: Slot, id: string, order2: (x: Entrant, y: Entrant) => [Entrant, Entrant]): Slot => {
    const m = bracket.matchups[id];
    if (m.winner && m.home && m.away) {
      const e = m.winner === m.home.abbrev ? m.home : m.away;
      return [{ e, mass: formOf(e.abbrev) }];
    }
    const acc = new Map<string, { e: Entrant; mass: Form }>();
    const entry = (e: Entrant): Form => {
      const k = `${e.abbrev}|${e.seed}`;
      let cur = acc.get(k);
      if (!cur) { cur = { e, mass: LEVEL_Z.map(() => 0) }; acc.set(k, cur); }
      return cur.mass;
    };
    for (const x of A) for (const y of B) {
      const [hi, lo] = order2(x.e, y.e);
      const hiMass = hi === x.e ? x.mass : y.mass, loMass = hi === x.e ? y.mass : x.mass;
      const t = table(hi, lo, 7);
      const hiOut = entry(hi), loOut = entry(lo);
      for (let i = 0; i < hiMass.length; i++) {
        if (!hiMass[i]) continue;
        for (let j = 0; j < loMass.length; j++) {
          const w = hiMass[i] * loMass[j];
          hiOut[i] += w * t[i][j];
          loOut[j] += w * (1 - t[i][j]);
        }
      }
    }
    return [...acc.values()];
  };
  const seedOrder = (x: Entrant, y: Entrant): [Entrant, Entrant] => (y.seed < x.seed ? [y, x] : [x, y]);

  const champs: Record<Conf, Slot> = { East: [], West: [] };
  for (const c of CONFS) {
    const s = order[c];
    if (s.length < 10 || s.slice(0, 10).some(abbrev => !by.has(abbrev))) continue;
    const at = (i: number): Entrant => ({ abbrev: s[i], seed: i + 1 });
    const one = (e: Entrant, f: Form = formOf(e.abbrev)): Slot => [{ e, mass: f }];
    for (let i = 0; i < 6; i++) add(s[i], 'playoffs', 1);

    const winners = new Map<string, { e: Entrant; mass: Form }>();
    for (const g78 of game(at(6), formOf(s[6]), at(7), formOf(s[7]), slotId(c, 'pi78'))) {
      for (const g910 of game(at(8), formOf(s[8]), at(9), formOf(s[9]), slotId(c, 'pi910'))) {
        for (const g8 of game(g78.l, g78.lForm, g910.w, g910.wForm, slotId(c, 'pi8'))) {
          const wt = g78.p * g910.p * g8.p;
          if (wt <= 0) continue;
          const seed7: Entrant = { abbrev: g78.w.abbrev, seed: 7 };
          const seed8: Entrant = { abbrev: g8.w.abbrev, seed: 8 };
          add(seed7.abbrev, 'playoffs', wt);
          add(seed8.abbrev, 'playoffs', wt);
          const r1 = (hi: Slot, lo: Slot, slot: ConfSlot) => series(hi, lo, slotId(c, slot), seedOrder);
          const sfa = series(r1(one(at(0)), one(seed8, g8.wForm), 'r1a'), r1(one(at(3)), one(at(4)), 'r1b'), slotId(c, 'sfa'), seedOrder);
          const sfb = series(r1(one(at(2)), one(at(5)), 'r1c'), r1(one(at(1)), one(seed7, g78.wForm), 'r1d'), slotId(c, 'sfb'), seedOrder);
          for (const x of series(sfa, sfb, slotId(c, 'cf'), seedOrder)) {
            add(x.e.abbrev, 'confTitle', wt * massOf(x.mass));
            const k = `${x.e.abbrev}|${x.e.seed}`;
            const cur = winners.get(k);
            if (cur) x.mass.forEach((v, i) => { cur.mass[i] += wt * v; });
            else winners.set(k, { e: x.e, mass: x.mass.map(v => wt * v) });
          }
        }
      }
    }
    champs[c] = [...winners.values()];
  }

  // The Finals: home court depends on both champions, so every pairing is weighed on its own.
  const finalsOrder2 = (x: Entrant, y: Entrant) => finalsOrder(x, y, by) as [Entrant, Entrant];
  for (const x of series(champs.East, champs.West, FINALS, finalsOrder2)) add(x.e.abbrev, 'champion', massOf(x.mass));
  return out;
}

// ─── Sharing: the scenario in the page address ──────────────────────────

/** Query values for a scenario. A key is left out when it matches the default. */
export interface ScenarioQuery { e?: string; w?: string; p?: string }

/**
 * `e` / `w`: a conference's standings as abbreviations, best first, only when
 * changed from the projected order. `p`: one token per matchup in SLOT_IDS
 * order, the winner plus the series length when known ("BOS6"), empty for an
 * open matchup, with the open ones at the end trimmed.
 */
export function encodeScenario(teams: MachineTeam[], order: Order, picks: Picks): ScenarioQuery {
  const base = defaultOrder(teams);
  const kept = resolveBracket(teams, order, picks).picks;
  const q: ScenarioQuery = {};
  if (order.East.join('.') !== base.East.join('.')) q.e = order.East.join('.');
  if (order.West.join('.') !== base.West.join('.')) q.w = order.West.join('.');
  const p = SLOT_IDS.map(id => (kept[id] ? `${kept[id].winner}${kept[id].games ?? ''}` : '')).join('.').replace(/\.+$/, '');
  if (p) q.p = p;
  return q;
}

/** Read a scenario back. Anything that does not fit this season's teams falls back to the default. */
export function decodeScenario(
  teams: MachineTeam[], q: { e?: string | null; w?: string | null; p?: string | null },
): { order: Order; picks: Picks } {
  const base = defaultOrder(teams);
  const readOrder = (raw: string | null | undefined, conf: Conf): string[] => {
    if (!raw) return base[conf];
    const list = raw.toUpperCase().split('.');
    const want = [...base[conf]].sort().join('.');
    return [...list].sort().join('.') === want ? list : base[conf];
  };
  const order: Order = { East: readOrder(q.e, 'East'), West: readOrder(q.w, 'West') };
  const picks: Picks = {};
  (q.p ?? '').toUpperCase().split('.').slice(0, SLOT_IDS.length).forEach((token, i) => {
    const m = /^([A-Z]{2,4})([4-7])?$/.exec(token);
    if (m) picks[SLOT_IDS[i]] = m[2] ? { winner: m[1], games: Number(m[2]) } : { winner: m[1] };
  });
  return { order, picks: resolveBracket(teams, order, picks).picks };
}
