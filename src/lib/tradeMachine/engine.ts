/**
 * Public NFL trade machine: pick two teams, choose what each sends, and see
 * whether each front office would say yes.
 *
 * The math is the game's own (src/lib/engine/tradeValue.ts): the same player
 * and pick values the AI general managers use inside BS Football, each team
 * valuing players through its own positional need, and the same rule that a
 * team accepts when what it gets is worth at least 95% of what it gives.
 *
 * No React and no server imports here, so it runs in the browser and in tests.
 */
import { basePlayerTradeValue, draftPickPointValue, needMultiplierFromShare, positionalStrength } from '@/lib/engine/tradeValue';

export interface TMPlayer {
  id: number;
  name: string;
  pos: string;
  ovr: number;
  pot: number;
  age: number;
  /** Salary in thousands of dollars. */
  salary: number;
  yearsLeft: number;
  /** Player page slug under /rosters/2026/players, when the page is indexable. */
  slug?: string;
}

export interface TMPick {
  id: number;
  round: number;
  /** Overall pick number in the projected draft order. */
  overall: number;
  /** Abbreviation of the team the pick originally belonged to. */
  from: string;
}

export interface TMTeam {
  abbrev: string;
  region: string;
  name: string;
  slug: string;
  colors: string[];
  logo: string;
  won: number;
  lost: number;
  tied: number;
  players: TMPlayer[];
  picks: TMPick[];
}

export interface TMData {
  season: number;
  draftYear: number;
  /** Date the draft order was last rebuilt (YYYY-MM-DD). */
  asOf: string;
  teams: TMTeam[];
}

/** The game's rule: a team takes a deal worth at least 95% of what it gives. */
export const ACCEPT_RATIO = 0.95;
export const MAX_ASSETS_PER_SIDE = 8;

export function teamFullName(t: Pick<TMTeam, 'region' | 'name'>): string {
  return `${t.region} ${t.name}`.trim();
}

export function recordLabel(t: Pick<TMTeam, 'won' | 'lost' | 'tied'>): string {
  return t.tied > 0 ? `${t.won}-${t.lost}-${t.tied}` : `${t.won}-${t.lost}`;
}

export function findTeam(data: TMData, key: string | null | undefined): TMTeam | undefined {
  if (!key) return undefined;
  const k = key.toLowerCase();
  return data.teams.find((t) => t.abbrev.toLowerCase() === k || t.slug === k);
}

export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

export function pickLabel(pick: TMPick, draftYear: number, owner?: TMTeam): string {
  const via = owner && pick.from !== owner.abbrev ? ` (via ${pick.from})` : '';
  return `${draftYear} ${ordinal(pick.round)}-round pick, #${pick.overall}${via}`;
}

export function salaryLabel(thousands: number): string {
  return thousands ? `$${(thousands / 1000).toFixed(1)}M` : '—';
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

export function playerValue(p: TMPlayer): number {
  return basePlayerTradeValue({ age: p.age, position: p.pos, overall: p.ovr, potential: p.pot, yearsLeft: p.yearsLeft });
}

export function pickValue(pick: TMPick): number {
  return draftPickPointValue(pick.overall);
}

function strengthAt(team: TMTeam, pos: string): number {
  return positionalStrength(team.players.filter((p) => p.pos === pos).map((p) => p.ovr));
}

/** How much `team` marks a player at `pos` up (a need) or down (already stacked). */
export function needMultiplier(data: TMData, team: TMTeam, pos: string): number {
  if (data.teams.length <= 1) return 1;
  const mine = strengthAt(team, pos);
  const weaker = data.teams.filter((t) => t.abbrev !== team.abbrev && strengthAt(t, pos) < mine).length;
  return needMultiplierFromShare(weaker / (data.teams.length - 1));
}

export function playerValueFor(data: TMData, team: TMTeam, p: TMPlayer): number {
  return playerValue(p) * needMultiplier(data, team, p.pos);
}

// ---------------------------------------------------------------------------
// A trade
// ---------------------------------------------------------------------------

export interface Side {
  players: number[];
  picks: number[];
}

export interface Trade {
  a: string;
  b: string;
  /** What team A sends to team B. */
  aGives: Side;
  /** What team B sends to team A. */
  bGives: Side;
}

export const EMPTY_SIDE: Side = { players: [], picks: [] };

export interface SideResult {
  team: TMTeam;
  /** Value of what this team sends, as this team sees it. */
  gives: number;
  /** Value of what this team receives, as this team sees it. */
  gets: number;
  accepts: boolean;
  /** Extra value this team would need to say yes (0 when it accepts). */
  shortfall: number;
  grade: string;
}

export type Verdict = 'empty' | 'one-sided' | 'fair' | 'a-declines' | 'b-declines' | 'both-decline';

export interface Suggestion {
  /** The team that should add something. */
  from: TMTeam;
  kind: 'pick' | 'player';
  id: number;
  label: string;
}

export interface TradeResult {
  verdict: Verdict;
  a: SideResult;
  b: SideResult;
  /** One asset that would get the declining team to yes, when one exists. */
  suggestion: Suggestion | null;
}

function resolve(team: TMTeam, side: Side): { players: TMPlayer[]; picks: TMPick[] } {
  return {
    players: side.players.map((id) => team.players.find((p) => p.id === id)).filter((p): p is TMPlayer => !!p),
    picks: side.picks.map((id) => team.picks.find((p) => p.id === id)).filter((p): p is TMPick => !!p),
  };
}

function gradeFor(gives: number, gets: number): string {
  if (gives <= 0 && gets <= 0) return '—';
  if (gives <= 0) return 'A+';
  const r = gets / gives;
  if (r >= 1.5) return 'A+';
  if (r >= 1.25) return 'A';
  if (r >= 1.1) return 'B+';
  if (r >= ACCEPT_RATIO) return 'B';
  if (r >= 0.8) return 'C';
  if (r >= 0.6) return 'D';
  return 'F';
}

export function evaluateTrade(data: TMData, trade: Trade): TradeResult | null {
  const teamA = findTeam(data, trade.a);
  const teamB = findTeam(data, trade.b);
  if (!teamA || !teamB || teamA.abbrev === teamB.abbrev) return null;

  const fromA = resolve(teamA, trade.aGives);
  const fromB = resolve(teamB, trade.bGives);

  // Each team values every player in the deal through its own needs: the ones
  // it would add and the ones it would lose.
  const worth = (viewer: TMTeam, assets: { players: TMPlayer[]; picks: TMPick[] }) =>
    assets.players.reduce((s, p) => s + playerValueFor(data, viewer, p), 0) + assets.picks.reduce((s, p) => s + pickValue(p), 0);

  const side = (team: TMTeam, sends: typeof fromA, receives: typeof fromA): SideResult => {
    const gives = worth(team, sends);
    const gets = worth(team, receives);
    const accepts = gets >= gives * ACCEPT_RATIO;
    return { team, gives, gets, accepts, shortfall: accepts ? 0 : gives * ACCEPT_RATIO - gets, grade: gradeFor(gives, gets) };
  };

  const a = side(teamA, fromA, fromB);
  const b = side(teamB, fromB, fromA);

  const aCount = fromA.players.length + fromA.picks.length;
  const bCount = fromB.players.length + fromB.picks.length;
  let verdict: Verdict;
  if (aCount === 0 && bCount === 0) verdict = 'empty';
  else if (aCount === 0 || bCount === 0) verdict = 'one-sided';
  else if (a.accepts && b.accepts) verdict = 'fair';
  else if (!a.accepts && !b.accepts) verdict = 'both-decline';
  else verdict = a.accepts ? 'b-declines' : 'a-declines';

  let suggestion: Suggestion | null = null;
  if (verdict === 'a-declines') suggestion = suggest(data, a, teamB, trade.bGives, b);
  else if (verdict === 'b-declines') suggestion = suggest(data, b, teamA, trade.aGives, a);

  return { verdict, a, b, suggestion };
}

/**
 * The smallest single asset `giver` could add that gets `decliner` to yes
 * without pushing `giver` itself past its own limit. Picks are tried first:
 * they are worth the same to everyone, so they are the cleanest way to even
 * a deal out.
 */
function suggest(data: TMData, decliner: SideResult, giver: TMTeam, alreadyGiven: Side, giverSide: SideResult): Suggestion | null {
  const need = decliner.shortfall;
  if (need <= 0) return null;
  const giverStillAccepts = (lostValue: number) => giverSide.gets >= (giverSide.gives + lostValue) * ACCEPT_RATIO;

  const picks = giver.picks
    .filter((p) => !alreadyGiven.picks.includes(p.id))
    .map((p) => ({ p, v: pickValue(p) }))
    .filter((x) => x.v >= need && giverStillAccepts(x.v))
    .sort((x, y) => x.v - y.v);
  if (picks[0]) {
    return { from: giver, kind: 'pick', id: picks[0].p.id, label: pickLabel(picks[0].p, data.draftYear, giver) };
  }

  const players = giver.players
    .filter((p) => !alreadyGiven.players.includes(p.id))
    .map((p) => ({ p, toDecliner: playerValueFor(data, decliner.team, p), toGiver: playerValueFor(data, giver, p) }))
    .filter((x) => x.toDecliner >= need && giverStillAccepts(x.toGiver))
    .sort((x, y) => x.toDecliner - y.toDecliner);
  if (players[0]) {
    const p = players[0].p;
    return { from: giver, kind: 'player', id: p.id, label: `${p.pos} ${p.name}` };
  }
  return null;
}

/** One sentence for the result card and for the share preview. */
export function verdictLine(result: TradeResult): string {
  const a = teamFullName(result.a.team);
  const b = teamFullName(result.b.team);
  switch (result.verdict) {
    case 'empty':
      return 'Add players or picks to both sides to see if the deal works.';
    case 'one-sided':
      return 'Both teams have to send something.';
    case 'fair':
      return `Both front offices say yes. The ${a} and ${b} would make this trade.`;
    case 'a-declines':
      return `The ${a} say no. They would be giving up more than they get back.`;
    case 'b-declines':
      return `The ${b} say no. They would be giving up more than they get back.`;
    case 'both-decline':
      return 'Neither team says yes. Each values what it would lose above what it would get.';
  }
}

// ---------------------------------------------------------------------------
// Share links: ?a=dal&b=phi&ag=p123.d45&bg=p9
// ---------------------------------------------------------------------------

function encodeSide(side: Side): string {
  return [...side.players.map((id) => `p${id}`), ...side.picks.map((id) => `d${id}`)].join('.');
}

function decodeSide(raw: string | null, team: TMTeam): Side {
  const side: Side = { players: [], picks: [] };
  for (const token of (raw ?? '').split('.').slice(0, MAX_ASSETS_PER_SIDE * 2)) {
    const id = Number(token.slice(1));
    if (!Number.isInteger(id)) continue;
    if (token[0] === 'p' && team.players.some((p) => p.id === id) && !side.players.includes(id)) side.players.push(id);
    if (token[0] === 'd' && team.picks.some((p) => p.id === id) && !side.picks.includes(id)) side.picks.push(id);
  }
  // A link can't carry more than a side is allowed to hold.
  const room = Math.max(0, MAX_ASSETS_PER_SIDE - side.players.length);
  side.players = side.players.slice(0, MAX_ASSETS_PER_SIDE);
  side.picks = side.picks.slice(0, room);
  return side;
}

export function encodeTradeQuery(trade: Trade): string {
  const q = new URLSearchParams();
  q.set('a', trade.a.toLowerCase());
  q.set('b', trade.b.toLowerCase());
  const ag = encodeSide(trade.aGives);
  const bg = encodeSide(trade.bGives);
  if (ag) q.set('ag', ag);
  if (bg) q.set('bg', bg);
  return q.toString();
}

/** Reads a share link. Unknown teams and assets that have since moved are dropped, never guessed. */
export function parseTradeQuery(data: TMData, query: URLSearchParams): Trade | null {
  const a = findTeam(data, query.get('a'));
  if (!a) return null;
  const bRaw = findTeam(data, query.get('b'));
  const b = bRaw && bRaw.abbrev !== a.abbrev ? bRaw : undefined;
  return {
    a: a.abbrev,
    b: b?.abbrev ?? '',
    aGives: decodeSide(query.get('ag'), a),
    bGives: b ? decodeSide(query.get('bg'), b) : { players: [], picks: [] },
  };
}

/** A team's most valuable players on the open market (no one team's needs applied). */
export function topTradeChips(team: TMTeam, count: number): Array<{ player: TMPlayer; value: number }> {
  return team.players
    .map((player) => ({ player, value: playerValue(player) }))
    .sort((x, y) => y.value - x.value)
    .slice(0, count);
}

/**
 * The pick a value is closest to on the chart, as "a late 2nd-round pick".
 * Uses the chart's curve before rounding: the rounded chart is 0 or 1 for most
 * of the last three rounds, which would make every small value "a 5th".
 */
export function pickEquivalent(value: number, teamCount = 32): string {
  const curve = (n: number) => 3000 * Math.exp(-0.065 * (n - 1));
  const last = 7 * teamCount;
  if (value < curve(last)) return 'less than a 7th-round pick';
  if (value > curve(1) * 1.15) return 'more than the #1 overall pick';
  let best = 1;
  for (let n = 1; n <= last; n++) {
    if (Math.abs(curve(n) - value) < Math.abs(curve(best) - value)) best = n;
  }
  const round = Math.ceil(best / teamCount);
  const inRound = best - (round - 1) * teamCount;
  const third = teamCount / 3;
  const part = inRound <= third ? 'an early' : inRound <= 2 * third ? 'a mid' : 'a late';
  return `${part} ${ordinal(round)}-round pick`;
}
