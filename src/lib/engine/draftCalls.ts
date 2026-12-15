/**
 * Draft-day calls: while the user is on the clock, CPU teams picking later
 * offer to trade up into the slot.
 *
 * The rule: every offer has a motive the player can see. A team only calls for
 * a prospect who tops its own board (the same ranking it drafts with) and who
 * is unlikely to still be there at its next pick. Everything here is pure and
 * seeded by the pick on the clock, so a reload shows the same offers.
 *
 * Free and Premium users get the same offers; only the presentation differs.
 * Offers pay a premium over the chart, so accepting one must go through
 * executeTrade with skipValueCheck (the CPU team already agreed to it).
 */

import { POSITIONS, ROSTER_LIMITS, type DraftPick, type LeagueState, type Player, type Position, type Team } from '@/types';
import { rankProspects, teamContextFromRoster, type DraftAIProspect, type DraftAITeamContext } from './draftAI';
import { isDraftPickSpent, resolvePickOnClock } from './draftPicks';
import { pickTradeValue, type TradeOffer } from './tradeEvaluator';

export type DraftCallReason = 'need' | 'qb' | 'run' | 'value';

export interface DraftCall {
  id: string;
  fromTeamId: string;
  /** Who they want with the user's pick. */
  targetProspectId: string;
  /** What the user gets. Players are never offered for now. */
  give: { pickIds: string[]; playerIds: string[] };
  /** What the user gives up: the pick on the clock, plus rarely a late pick. */
  take: { pickIds: string[] };
  reason: DraftCallReason;
  /** What the GM says. Template text, no LLM. */
  pitch: string;
  /** Chart value the user gets / gives up. */
  valueRatio: number;
}

export type DraftCallState = Pick<
  LeagueState,
  | 'teams' | 'players' | 'userTeamId' | 'season' | 'phase' | 'freeAgents'
  | 'draftOrder' | 'draftPickOrder' | 'currentDraftYear' | 'draftResults' | 'champions'
>;

/** The caller's package as a trade from the user's side. */
export function draftCallOffer(call: DraftCall): TradeOffer {
  return {
    counterpartTeamId: call.fromTeamId,
    sendPlayerIds: [], sendPickIds: call.take.pickIds,
    receivePlayerIds: call.give.playerIds, receivePickIds: call.give.pickIds,
  };
}

/**
 * True when `offer` costs the caller no more than the package they called with
 * (the same terms, or the user asks for less or adds more). They already agreed
 * to pay that, so it skips the value check their overpay would fail.
 */
export function withinCallersOffer(call: DraftCall, offer: TradeOffer): boolean {
  return offer.counterpartTeamId === call.fromTeamId
    && call.take.pickIds.every(id => offer.sendPickIds.includes(id))
    && offer.receivePickIds.every(id => call.give.pickIds.includes(id))
    && offer.receivePlayerIds.every(id => call.give.playerIds.includes(id));
}

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

export const MAX_CALLS = 2;
/** Callers come from the rest of this round, and at least this many picks ahead. */
const CALLER_WINDOW = 10;
/** A team counts as a threat to take the target if he is this high on its board. */
const THREAT_BOARD_DEPTH = 3;
const MIN_THREATS = 2;
/** Minimum lead of the caller's #1 prospect over its #2 (15 points = 1 OVR). Only rules out near-ties: a
 *  higher bar silences whole classes whose prospects are closely ranked. Keener teams are weighted up instead. */
const MIN_SCORE_GAP = 3;
const BIG_SCORE_GAP = 45;
/** Chance the first motivated team calls, then the second, by round (last entry covers later rounds). */
const FIRST_CALL_CHANCE = [0.7, 0.38, 0.38, 0.08];
const SECOND_CALL_CHANCE = [0.4, 0.2, 0.2, 0.05];
/** A QB need or a run on the position makes the phone likelier to ring. */
const URGENT_CHANCE_BOOST = 1.25;
export const MIN_RATIO = 1.0;
export const NORMAL_MAX_RATIO = 1.15;
export const DESPERATE_MAX_RATIO = 1.25;
const RUN_WINDOW = 6;
const RUN_COUNT = 3;

const byRound = (table: number[], round: number) => table[Math.min(round, table.length) - 1];

// ---------------------------------------------------------------------------
// Seeded rng
// ---------------------------------------------------------------------------

/** Rng for the pick on the clock: the same league at the same pick always gets the same calls. */
export function draftCallRng(state: DraftCallState): () => number {
  const slot = (state.draftPickOrder?.length ?? 0) - state.draftOrder.length;
  const key = `${state.userTeamId}|${state.currentDraftYear ?? state.season}|${slot}|${state.draftPickOrder?.[slot] ?? ''}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------

interface Package { give: DraftPick[]; take: DraftPick[]; ratio: number }

/**
 * The caller's own next pick plus the smallest add-on that makes the user
 * whole: fewest extra picks first, then this year's before next year's, then
 * the cheapest for the caller. If even the smallest add-on overpays, the
 * caller asks for one of the user's later picks back.
 */
function buildPackage(
  slotPick: DraftPick,
  callerPick: DraftPick,
  callerExtras: DraftPick[],
  userLatePicks: DraftPick[],
  valueOf: (pk: DraftPick) => number,
  maxRatio: number,
): Package | null {
  const fits = (give: DraftPick[], take: DraftPick[]): Package | null => {
    const got = give.reduce((s, pk) => s + valueOf(pk), 0);
    const gave = take.reduce((s, pk) => s + valueOf(pk), 0);
    const ratio = gave > 0 ? got / gave : 0;
    return ratio >= MIN_RATIO && ratio <= maxRatio ? { give, take, ratio } : null;
  };
  const cheapest = (options: (Package | null)[]): Package | null =>
    options.reduce<Package | null>((best, o) => (o && (!best || o.ratio < best.ratio) ? o : best), null);

  const singles = callerExtras.map(pk => [pk]);
  const pairs = callerExtras.flatMap((a, i) => callerExtras.slice(i + 1).map(b => [a, b]));
  const thisYear = (extras: DraftPick[]) => extras.every(pk => pk.year === slotPick.year);

  for (const tier of [
    [[]],
    singles.filter(thisYear), singles.filter(e => !thisYear(e)),
    pairs.filter(thisYear), pairs.filter(e => !thisYear(e)),
  ]) {
    const found = cheapest(tier.map(extras => fits([callerPick, ...extras], [slotPick])));
    if (found) return found;
  }
  return cheapest(singles.flatMap(extras => userLatePicks.map(late => fits([callerPick, ...extras], [slotPick, late]))));
}

const ROUND_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
const POSITION_PLURALS: Record<Position, string> = {
  QB: 'Quarterbacks', RB: 'Running backs', WR: 'Receivers', TE: 'Tight ends', OL: 'Linemen',
  DL: 'Pass rushers', LB: 'Linebackers', CB: 'Corners', S: 'Safeties', K: 'Kickers', P: 'Punters',
};
const POSITION_NOUNS: Record<Position, string> = {
  QB: 'a quarterback', RB: 'a running back', WR: 'a receiver', TE: 'a tight end', OL: 'a lineman',
  DL: 'help up front', LB: 'a linebacker', CB: 'a corner', S: 'a safety', K: 'a kicker', P: 'a punter',
};

function joinWords(parts: string[]): string {
  if (parts.length <= 2) return parts.join(' and ');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function buildPitch(
  reason: DraftCallReason, target: Player, pkg: Package,
  slotNumber: (pk: DraftPick) => number | undefined, draftYear: number, rng: () => number,
): string {
  const label = (pk: DraftPick, whose: string) => {
    const slot = slotNumber(pk);
    if (slot && pk.round === pkg.take[0].round) return `#${slot}`;
    const word = ROUND_WORDS[pk.round - 1] ?? `round ${pk.round} pick`;
    return pk.year === draftYear ? `${whose} ${word}${slot ? ` (#${slot})` : ''}` : `${whose} ${pk.year} ${word}`;
  };
  const [first, ...extras] = pkg.give;
  const [a, b] = extras;
  // Two picks in the same later round: "our seconds (#39 and #58)", not "our second (#39) and our second (#58)".
  const paired = extras.length === 2 && a.year === b.year && a.round === b.round && a.round !== pkg.take[0].round;
  const word = paired ? `${ROUND_WORDS[a.round - 1] ?? `round ${a.round} pick`}s` : '';
  const slots = paired && slotNumber(a) && slotNumber(b) ? ` (#${slotNumber(a)} and #${slotNumber(b)})` : '';
  const get = joinWords(paired
    ? [label(first, 'our'), `${a.year === draftYear ? 'our' : `two ${a.year}`} ${word}${slots}`]
    : pkg.give.map(pk => label(pk, 'our')));
  const give = joinWords(pkg.take.map((pk, i) => (i === 0 ? `#${slotNumber(pk)}` : label(pk, 'your'))));
  const deal = `Give us ${give} and you get ${get}.`;
  const name = target.lastName;
  const lines: Record<DraftCallReason, string[]> = {
    qb: [
      `We're not leaving without a quarterback. ${deal}`,
      `${name} is our guy, and we don't think he gets to us. ${deal}`,
    ],
    run: [
      `${POSITION_PLURALS[target.position]} are flying off the board. We'll pay to jump the line. ${deal}`,
      `If we sit here, we miss out on ${name}. ${deal}`,
    ],
    need: [
      `We need ${POSITION_NOUNS[target.position]}, and ${name} won't last. ${deal}`,
      `We've got a hole to fill and ${name} fills it. ${deal}`,
    ],
    value: [
      `We've got ${name} at the top of our board and we don't want to wait. ${deal}`,
      `${name} shouldn't still be there. We want to come get him. ${deal}`,
    ],
  };
  return lines[reason][Math.floor(rng() * lines[reason].length)];
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

interface Candidate {
  team: Team;
  target: Player;
  pkg: Package;
  reason: DraftCallReason;
  gap: number;
}

/** Offers for the user's pick on the clock. Empty when the user is not on the clock. */
export function generateDraftDayCalls(
  state: DraftCallState,
  rng: () => number = draftCallRng(state),
): DraftCall[] {
  const { draftPickOrder, draftOrder, userTeamId, teams } = state;
  if (state.phase !== 'draft' || !draftPickOrder?.length || draftOrder[0] !== userTeamId) return [];
  const slotIndex = draftPickOrder.length - draftOrder.length;
  if (slotIndex < 0) return []; // old era saves: the order is longer than the pick list, so slots can't be trusted

  const draftYear = state.currentDraftYear ?? state.season;
  const ownedPicks = new Map(teams.flatMap(t => t.draftPicks.map(pk => [pk.id, pk] as const)));
  const round = ownedPicks.get(draftPickOrder[slotIndex])?.round ?? Math.ceil((slotIndex + 1) / teams.length);
  const slotPickId = resolvePickOnClock(teams, { draftPickOrder, slotIndex, draftYear, teamId: userTeamId, round });
  const slotPick = slotPickId && slotPickId === draftPickOrder[slotIndex] ? ownedPicks.get(slotPickId) : undefined;
  if (!slotPick) return [];

  // Prospects still available, as the CPU teams see them.
  const open = new Set(state.freeAgents);
  const prospectsById = new Map(state.players.filter(p => p.experience === 0 && open.has(p.id)).map(p => [p.id, p]));
  if (prospectsById.size < 2) return [];
  const prospects: DraftAIProspect[] = [...prospectsById.values()].map(p => ({
    id: p.id, position: p.position, overall: p.ratings.overall, potential: p.potential,
  }));

  const rosters = new Map<string, Player[]>();
  for (const p of state.players) {
    if (!p.teamId) continue;
    const list = rosters.get(p.teamId);
    if (list) list.push(p); else rosters.set(p.teamId, [p]);
  }
  const boards = new Map<string, { ctx: DraftAITeamContext; ranked: { playerId: string; score: number }[] }>();
  const boardFor = (teamId: string) => {
    let board = boards.get(teamId);
    if (!board) {
      const ctx = teamContextFromRoster(
        (rosters.get(teamId) ?? []).map(p => ({
          position: p.position, overall: p.ratings.overall, experience: p.experience, potential: p.potential,
        })),
        POSITIONS,
      );
      // Neutral noise: the team's real opinion, not a roll of the dice.
      board = { ctx, ranked: rankProspects(prospects, ctx, () => 0.5) };
      boards.set(teamId, board);
    }
    return board;
  };
  const wants = (teamId: string, playerId: string) =>
    boardFor(teamId).ranked.slice(0, THREAT_BOARD_DEPTH).some(r => r.playerId === playerId);

  const recent = (state.draftResults ?? []).slice(-RUN_WINDOW).map(r => r.playerId);
  const recentPositions = new Map<Position, number>();
  for (const p of state.players) {
    if (recent.includes(p.id)) recentPositions.set(p.position, (recentPositions.get(p.position) ?? 0) + 1);
  }

  const valueOf = (pk: DraftPick) => pickTradeValue(pk, teams, draftPickOrder);
  const slotNumber = (pk: DraftPick) => {
    const i = draftPickOrder.indexOf(pk.id);
    return i >= 0 ? i + 1 : undefined;
  };
  /** A team's usable picks from this draft and the next, after the slot on the clock. */
  const usablePicks = (teamId: string) =>
    (teams.find(t => t.id === teamId)?.draftPicks ?? []).filter(pk =>
      pk.id !== slotPick.id && pk.ownerTeamId === teamId && pk.year <= draftYear + 1 && !isDraftPickSpent(pk, state)
      && (pk.year !== draftYear || draftPickOrder.indexOf(pk.id) > slotIndex));
  const userLatePicks = usablePicks(userTeamId).filter(pk => pk.year === draftYear && pk.round > round + 1);

  const roundEnd = draftPickOrder.findIndex((id, i) => i > slotIndex && (ownedPicks.get(id)?.round ?? round) !== round);
  const windowEnd = Math.max(roundEnd === -1 ? draftPickOrder.length : roundEnd, slotIndex + 1 + CALLER_WINDOW);

  const candidates: Candidate[] = [];
  const between = new Set<string>();
  for (let i = slotIndex + 1; i < Math.min(windowEnd, draftPickOrder.length); i++) {
    const callerPick = ownedPicks.get(draftPickOrder[i]);
    const teamId = callerPick?.ownerTeamId;
    if (!callerPick || !teamId || teamId === userTeamId || between.has(teamId)) continue;
    const team = teams.find(t => t.id === teamId);
    const { ctx, ranked } = boardFor(teamId);
    const target = prospectsById.get(ranked[0].playerId);
    const gap = ranked[0].score - ranked[1].score;

    const threats = [...between].filter(id => wants(id, ranked[0].playerId)).length;
    between.add(teamId);
    if (!team || !target || gap < MIN_SCORE_GAP) continue;
    if (!wants(userTeamId, target.id) && threats < MIN_THREATS) continue;

    const needsQb = target.position === 'QB' && ctx.countByPosition.QB < 2 && !ctx.hasDevQB && ctx.bestQbOvr < 78;
    const reason: DraftCallReason = needsQb ? 'qb'
      : (recentPositions.get(target.position) ?? 0) >= RUN_COUNT ? 'run'
      : ctx.countByPosition[target.position] < ROSTER_LIMITS[target.position].min ? 'need'
      : 'value';
    const desperate = needsQb || gap >= BIG_SCORE_GAP;
    const pkg = buildPackage(
      slotPick, callerPick, usablePicks(teamId).filter(pk => pk.id !== callerPick.id), userLatePicks, valueOf,
      desperate ? DESPERATE_MAX_RATIO : NORMAL_MAX_RATIO,
    );
    if (pkg) candidates.push({ team, target, pkg, reason, gap });
  }

  const calls: DraftCall[] = [];
  for (const table of [FIRST_CALL_CHANCE, SECOND_CALL_CHANCE].slice(0, MAX_CALLS)) {
    if (candidates.length === 0) break;
    const urgent = candidates.some(c => c.reason === 'qb' || c.reason === 'run');
    if (rng() >= byRound(table, round) * (urgent ? URGENT_CHANCE_BOOST : 1)) break;
    // The keenest teams are likeliest to be the ones who pick up the phone.
    const weights = candidates.map(c => Math.min(c.gap, 100) * (c.reason === 'qb' ? 2 : c.reason === 'run' ? 1.5 : 1));
    let roll = rng() * weights.reduce((a, b) => a + b, 0);
    let index = weights.findIndex(w => (roll -= w) < 0);
    if (index < 0) index = candidates.length - 1;
    const [{ team, target, pkg, reason }] = candidates.splice(index, 1);
    calls.push({
      id: `draft-call-${slotPick.id}-${team.id}`,
      fromTeamId: team.id,
      targetProspectId: target.id,
      give: { pickIds: pkg.give.map(pk => pk.id), playerIds: [] },
      take: { pickIds: pkg.take.map(pk => pk.id) },
      reason,
      pitch: buildPitch(reason, target, pkg, slotNumber, draftYear, rng),
      valueRatio: pkg.ratio,
    });
  }
  return calls;
}
