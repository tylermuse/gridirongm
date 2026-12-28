/**
 * Call state and tool handlers (spec §5.2). Pure: every function takes the
 * session and returns a new one. The client keeps the session in React state,
 * runs a handler when the model calls a tool, and sends `output` back.
 *
 * Nothing here executes a trade. An accepted offer becomes confirmable; the
 * client calls the store's executeTrade only after the player taps Confirm,
 * with the ids from `confirmableOffer`, and executeTrade re-checks everything.
 */
import {
  evaluateTradeOffer,
  suggestCounter,
  type TradeEvalState,
  type TradeEvaluation,
  type TradeOffer,
} from '@/lib/engine/tradeEvaluator';
import type { CallContext } from './context';
import { OFF_TOPIC_MIN_WORDS, OFF_TOPIC_STRIKE_LIMIT, PATIENCE_COST, PATIENCE_THIN_AT, VERDICT_BANDS, spokenPosition } from './constants';
import type { GmPersona } from './persona';
import { END_CALL_REASONS, type EndCallReason } from './tools';

export type Verdict = 'accept' | 'close' | 'far' | 'insulting' | 'blocked';
export type PatienceLeft = 'plenty' | 'thin' | 'gone';
/** Matches the gm_call_end event's outcome (spec §8). */
export type CallOutcome = 'deal' | 'no_deal' | 'gm_hung_up' | 'user_hung_up' | 'time_limit' | 'error';

export interface CallSession {
  counterpartTeamId: string;
  currentOffer: TradeOffer | null;
  /** Incoming call: key of the offer the GM's own team made. They stand by it even where it overpays. */
  ownOfferKey: string | null;
  /** Key of the last offer the engine accepted, or null. */
  acceptedOfferKey: string | null;
  /** The Confirm card is up for `currentOffer`. */
  confirmShown: boolean;
  offersMade: number;
  patience: number;
  lastVerdict: Verdict | null;
  offTopicStrikes: number;
  userTurns: number;
  tradeDone: boolean;
  /** Set once the call is over; the client closes the connection after the GM's goodbye. */
  outcome: CallOutcome | null;
  endReason: EndCallReason | 'time_limit' | 'user' | 'error' | null;
}

export function createCallSession(persona: GmPersona, counterpartTeamId: string): CallSession {
  return {
    counterpartTeamId,
    currentOffer: null,
    ownOfferKey: null,
    acceptedOfferKey: null,
    confirmShown: false,
    offersMade: 0,
    patience: persona.startingPatience,
    lastVerdict: null,
    offTopicStrikes: 0,
    userTurns: 0,
    tradeDone: false,
    outcome: null,
    endReason: null,
  };
}

/** Order-free key for an offer, so the same terms in another order match. */
export function offerKey(offer: TradeOffer): string {
  const part = (ids: string[]) => [...new Set(ids)].sort().join(',');
  return [offer.counterpartTeamId, part(offer.sendPlayerIds), part(offer.sendPickIds), part(offer.receivePlayerIds), part(offer.receivePickIds)].join('|');
}

export function verdictFor(ev: TradeEvaluation): Verdict {
  if (ev.ok) return 'accept';
  if (ev.blocker !== 'value') return 'blocked';
  if (ev.ratio >= VERDICT_BANDS.accept) return 'accept'; // unreachable while the bands match the engine; kept for safety
  if (ev.ratio >= VERDICT_BANDS.close) return 'close';
  if (ev.ratio >= VERDICT_BANDS.far) return 'far';
  return 'insulting';
}

/** A GM may overpay in an offer they made (draft-day callers go up to 1.25x). Below this
 *  ratio it is not a real proposal, and the normal verdict applies. */
const OWN_OFFER_MIN_RATIO = 0.75;

/** Cap, deadline and spent picks still block the GM's own offer; only the value check is waived. */
function standsByOwnOffer(ev: TradeEvaluation): boolean {
  return ev.blocker === 'value' && ev.ratio >= OWN_OFFER_MIN_RATIO;
}

function patienceLeft(patience: number): PatienceLeft {
  if (patience <= 0) return 'gone';
  return patience <= PATIENCE_THIN_AT ? 'thin' : 'plenty';
}

const PLAIN_REASON: Record<Exclude<Verdict, 'blocked'>, string> = {
  accept: 'The front office signs off on these terms.',
  close: 'Close, but a little short for us.',
  far: 'Well short of what it would take.',
  insulting: 'Not a serious offer.',
};

/** A need-fit add-on may overshoot the gap by this much before the plain
 *  cheapest package wins instead: a GM asks for his need, not a giveaway. */
const NEED_FIT_MAX_RATIO = 1.3;

export interface CounterAsk { add_players: { id: string; name: string; position: string }[]; add_picks: { id: string; label: string }[] }

/**
 * The GM's specific counter: what the caller would have to add to `offer` for
 * the front office to sign off, with everything already in it staying in.
 * First choice is one of the caller's players at a position the AI team needs
 * (most needed first) that gets it done without overpaying; otherwise the
 * cheapest package the engine finds. Every answer is checked with
 * evaluateTradeOffer. Null when nothing the caller could add would do it.
 */
export function counterAsk(state: TradeEvalState, ctx: CallContext, offer: TradeOffer): CounterAsk | null {
  const sending = new Set(offer.sendPlayerIds);
  let pick: { sendPlayerIds: string[]; sendPickIds: string[] } | null = null;
  let bestRatio = Infinity;
  for (const pos of ctx.ai.needs) {
    for (const p of ctx.user.players) {
      if (p.position !== pos || sending.has(p.id)) continue;
      const ev = evaluateTradeOffer(state, { ...offer, sendPlayerIds: [...offer.sendPlayerIds, p.id] });
      if (ev.ok && ev.ratio <= NEED_FIT_MAX_RATIO && ev.ratio < bestRatio) {
        bestRatio = ev.ratio;
        pick = { sendPlayerIds: [p.id], sendPickIds: [] };
      }
    }
    if (pick) break; // the most-needed position that works wins
  }
  pick ??= suggestCounter(state, {
    counterpartTeamId: offer.counterpartTeamId,
    receivePlayerIds: offer.receivePlayerIds,
    receivePickIds: offer.receivePickIds,
    sendPlayerIds: offer.sendPlayerIds,
    sendPickIds: offer.sendPickIds,
  });
  if (!pick || (pick.sendPlayerIds.length === 0 && pick.sendPickIds.length === 0)) return null;
  const player = (id: string) => ctx.user.players.find(p => p.id === id);
  return {
    add_players: pick.sendPlayerIds.map(id => ({ id, name: player(id)?.name ?? id, position: spokenPosition(player(id)?.position ?? '') })),
    add_picks: pick.sendPickIds.map(id => ({ id, label: ctx.user.picks.find(p => p.id === id)?.label ?? id })),
  };
}

type ToolOutput = Record<string, unknown>;
export interface ToolResult { session: CallSession; output: ToolOutput }

function readIds(args: Record<string, unknown>, key: string): string[] | null {
  const v = args[key];
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) return null;
  return [...new Set(v as string[])];
}

function parseArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  }
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function handleSetOffer(session: CallSession, args: Record<string, unknown>, state: TradeEvalState, ctx: CallContext): ToolResult {
  const lists = {
    send_player_ids: readIds(args, 'send_player_ids'),
    send_pick_ids: readIds(args, 'send_pick_ids'),
    receive_player_ids: readIds(args, 'receive_player_ids'),
    receive_pick_ids: readIds(args, 'receive_pick_ids'),
  };
  if (Object.values(lists).some(l => l === null)) {
    return { session, output: { error: 'bad_arguments', message: 'Each field must be a list of id strings.' } };
  }
  const { send_player_ids: sp, send_pick_ids: sk, receive_player_ids: rp, receive_pick_ids: rk } = lists as Record<string, string[]>;

  // Every id must be in the packet, on the right side. Name the ones that are not.
  const sides = {
    userPlayer: new Map(ctx.user.players.map(p => [p.id, p.name])),
    userPick: new Map(ctx.user.picks.map(p => [p.id, p.label])),
    aiPlayer: new Map(ctx.ai.players.map(p => [p.id, p.name])),
    aiPick: new Map(ctx.ai.picks.map(p => [p.id, p.label])),
  };
  const rejected: { id: string; problem: string }[] = [];
  const check = (ids: string[], mine: Map<string, string>, other: Map<string, string>, whose: string, otherWhose: string) => {
    for (const id of ids) {
      if (mine.has(id)) continue;
      const name = other.get(id);
      rejected.push({ id, problem: name ? `${name} belongs to ${otherWhose}, not ${whose}` : 'not a player or pick on either team' });
    }
  };
  check(sp, sides.userPlayer, sides.aiPlayer, 'the caller', 'your team');
  check(sk, sides.userPick, sides.aiPick, 'the caller', 'your team');
  check(rp, sides.aiPlayer, sides.userPlayer, 'your team', 'the caller');
  check(rk, sides.aiPick, sides.userPick, 'your team', 'the caller');
  if (rejected.length > 0) return { session, output: { error: 'unknown_ids', rejected } };
  if (rp.length === 0 && rk.length === 0) {
    return { session, output: { error: 'empty_ask', message: 'The caller has not asked for any of your players or picks yet.' } };
  }

  const offer: TradeOffer = { counterpartTeamId: session.counterpartTeamId, sendPlayerIds: sp, sendPickIds: sk, receivePlayerIds: rp, receivePickIds: rk };
  const ev = evaluateTradeOffer(state, offer);
  const verdict = session.ownOfferKey === offerKey(offer) && standsByOwnOffer(ev) ? 'accept' : verdictFor(ev);
  const cost = verdict === 'far' ? PATIENCE_COST.far : verdict === 'insulting' ? PATIENCE_COST.insulting : 0;
  const patience = Math.max(0, session.patience - cost);
  const left = patienceLeft(patience);
  const key = offerKey(offer);
  const next: CallSession = {
    ...session,
    currentOffer: offer,
    // A changed offer withdraws an earlier acceptance and its Confirm card.
    acceptedOfferKey: verdict === 'accept' ? key : null,
    confirmShown: session.confirmShown && session.acceptedOfferKey === key && verdict === 'accept',
    offersMade: session.offersMade + 1,
    patience,
    lastVerdict: verdict,
    ...(left === 'gone' ? { outcome: 'gm_hung_up' as const, endReason: 'out_of_patience' as const } : {}),
  };
  const output: ToolOutput = {
    verdict,
    plain_reason: verdict === 'blocked' ? (ev.reason ?? 'The trade cannot happen.').replace(/ — AI rejected$/, '') : PLAIN_REASON[verdict],
    patience_left: left,
  };
  if (verdict === 'blocked') output.blocker = ev.blocker;
  if (verdict === 'close' || verdict === 'far' || verdict === 'insulting') {
    const counter = counterAsk(state, ctx, offer);
    output.counter = counter ?? { none_possible: true, why: 'Nothing the caller could add would get this done.' };
  }
  return { session: next, output };
}

function handleGetCounter(session: CallSession, state: TradeEvalState, ctx: CallContext): ToolResult {
  const offer = session.currentOffer;
  if (!offer) return { session, output: { result: 'none_possible', why: 'The caller has not named what they want yet.' } };
  if (session.acceptedOfferKey === offerKey(offer)) {
    return { session, output: { result: 'already_enough', why: 'The current offer already works. Nothing needs to be added.' } };
  }
  const counter = counterAsk(state, ctx, offer);
  if (!counter) return { session, output: { result: 'none_possible', why: 'Nothing the caller could add would get this done.' } };
  return {
    session,
    output: { result: 'add_to_offer', note: 'Add these on top of what the caller already offers. Everything already in the offer stays in.', ...counter },
  };
}

function handleRequestConfirmation(session: CallSession): ToolResult {
  if (!session.currentOffer || !session.acceptedOfferKey || offerKey(session.currentOffer) !== session.acceptedOfferKey) {
    return { session, output: { result: 'not_agreed' } };
  }
  return { session: { ...session, confirmShown: true }, output: { result: 'shown' } };
}

function handleEndCall(session: CallSession, args: Record<string, unknown>): ToolResult {
  const reason = END_CALL_REASONS.includes(args.reason as EndCallReason) ? (args.reason as EndCallReason) : 'goodbye';
  if (session.outcome) return { session, output: { result: 'ok' } };
  const outcome: CallOutcome = reason === 'off_topic' || reason === 'out_of_patience'
    ? 'gm_hung_up'
    : session.tradeDone ? 'deal' : 'no_deal';
  return { session: { ...session, outcome, endReason: reason, confirmShown: false }, output: { result: 'ok' } };
}

/** Runs one tool call from the model. `rawArgs` is the JSON string the API sends (or an object). */
export function handleToolCall(
  session: CallSession,
  name: string,
  rawArgs: unknown,
  state: TradeEvalState,
  ctx: CallContext,
): ToolResult {
  if (session.outcome && name !== 'end_call') return { session, output: { error: 'call_over' } };
  const args = parseArgs(rawArgs);
  switch (name) {
    case 'set_offer': return handleSetOffer(session, args, state, ctx);
    case 'get_counter': return handleGetCounter(session, state, ctx);
    case 'request_confirmation': return handleRequestConfirmation(session);
    case 'end_call': return handleEndCall(session, args);
    default: return { session, output: { error: 'unknown_tool' } };
  }
}

/**
 * Incoming call: puts the GM's own trade offer on the table before anyone
 * speaks, judged by the engine like any other, so the terms card shows it and
 * "yes, as is" goes straight to request_confirmation. It is the GM's offer, so
 * it does not count as one of the caller's and costs no patience.
 */
export function seedOffer(session: CallSession, offer: TradeOffer, state: TradeEvalState): CallSession {
  const ev = evaluateTradeOffer(state, offer);
  const verdict = standsByOwnOffer(ev) ? 'accept' : verdictFor(ev);
  return {
    ...session,
    currentOffer: offer,
    ownOfferKey: offerKey(offer),
    acceptedOfferKey: verdict === 'accept' ? offerKey(offer) : null,
    confirmShown: false,
    lastVerdict: verdict,
  };
}

/** The offer the Confirm card may execute, or null if there is nothing agreed on screen. */
export function confirmableOffer(session: CallSession): TradeOffer | null {
  if (!session.confirmShown || !session.currentOffer || !session.acceptedOfferKey) return null;
  return offerKey(session.currentOffer) === session.acceptedOfferKey ? session.currentOffer : null;
}

/** After the Confirm tap ran executeTrade. On failure the card comes down and talks can go on. */
export function recordTradeResult(session: CallSession, success: boolean): CallSession {
  if (!success) return { ...session, confirmShown: false, acceptedOfferKey: null };
  return { ...session, confirmShown: false, tradeDone: true };
}

/** The client ended the call (hang-up button, time limit, error). */
export function endCallByClient(session: CallSession, why: 'user' | 'time_limit' | 'error'): CallSession {
  if (session.outcome) return session;
  const outcome: CallOutcome = why === 'time_limit' ? 'time_limit' : why === 'error' ? 'error' : session.tradeDone ? 'deal' : 'user_hung_up';
  return { ...session, outcome, endReason: why, confirmShown: false };
}

// ---------------------------------------------------------------------------
// Off-topic strikes
// ---------------------------------------------------------------------------

// Words that only come up when talking about a trade. Everyday words ("want",
// "get", "yes", "first") are left out on purpose: "I want to know your
// favorite food" must not pass as trade talk.
const TRADE_WORDS = [
  'trade', 'trades', 'deal', 'offer', 'offers', 'swap', 'pick', 'picks', 'round', 'rounder', 'draft',
  'player', 'players', 'contract', 'cap', 'salary', 'counter', 'package', 'sweeten', 'sweetener', 'accept',
  '1st', '2nd', '3rd', '4th', '5th', '6th', '7th',
  'qb', 'quarterback', 'rb', 'wr', 'receiver', 'te', 'ol', 'tackle', 'guard', 'lineman', 'edge', 'lb',
  'linebacker', 'cb', 'cornerback', 'safety', 'kicker', 'punter', 'roster', 'rookie', 'veteran',
  'bye', 'goodbye',
];

/** Rough check that a caller's turn is about the trade: a trade word, a
 *  position, or the name of a player or team in the packet. */
export function isOnTopic(transcript: string, ctx: CallContext): boolean {
  const words = new Set(transcript.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean));
  if (TRADE_WORDS.some(w => words.has(w))) return true;
  const names = [...ctx.user.players, ...ctx.ai.players].flatMap(p => p.name.toLowerCase().split(/\s+/));
  const teamWords = `${ctx.user.name} ${ctx.ai.name}`.toLowerCase().split(/\s+/);
  return [...names, ...teamWords].some(n => n.length >= 3 && words.has(n.replace(/[^a-z0-9']/g, '')));
}

export type TurnAction = 'none' | 'warned' | 'hang_up';

/**
 * Call after each caller turn has been answered, with the transcript of what
 * the caller said and whether the model called set_offer, get_counter or
 * request_confirmation for it. A turn counts as off topic when no trade tool
 * ran and it reads as off topic; the first turn (the hello) and very short
 * turns never count. The first strike is the GM's warning; at
 * OFF_TOPIC_STRIKE_LIMIT the call is over, whatever the model did. On
 * 'hang_up' the client sends SIGN_OFF_INSTRUCTIONS.off_topic, waits for the
 * goodbye, and closes the connection.
 */
export function noteCallerTurn(
  session: CallSession,
  turn: { transcript: string; usedTradeTool: boolean },
  ctx: CallContext,
): { session: CallSession; action: TurnAction } {
  const userTurns = session.userTurns + 1;
  const base = { ...session, userTurns };
  if (session.outcome) return { session: base, action: 'none' };
  const wordCount = turn.transcript.trim().split(/\s+/).filter(Boolean).length;
  const exempt = userTurns === 1 || turn.usedTradeTool || wordCount < OFF_TOPIC_MIN_WORDS || isOnTopic(turn.transcript, ctx);
  if (exempt) return { session: base, action: 'none' };
  const offTopicStrikes = session.offTopicStrikes + 1;
  if (offTopicStrikes >= OFF_TOPIC_STRIKE_LIMIT) {
    return {
      session: { ...base, offTopicStrikes, outcome: 'gm_hung_up', endReason: 'off_topic', confirmShown: false },
      action: 'hang_up',
    };
  }
  return { session: { ...base, offTopicStrikes }, action: 'warned' };
}
