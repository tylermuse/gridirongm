/**
 * Server-side rules for GM calls (spec §5.3, with Tyler's 2026-12-05 changes):
 * who may call, the caps, the shape of what the browser posts, and the
 * Realtime session the server mints. Pure, so the routes stay thin and the
 * rules are unit tested.
 *
 * Changes from the spec: calls are Premium-only (no free weekly allowance, so
 * no GM_CALL_FREE_PER_WEEK), and the model is the flagship only.
 */
import type { CallContext, PacketPick, PacketPlayer, PacketTeam } from './context';
import { GM_VOICES, GM_VOICE_SPEED, type GmVoice } from './constants';
import { GM_ARCHETYPES, archetypeProfile, type GmArchetype, type GmPersona } from './persona';
import { buildGmInstructions, type CallDirection } from './prompt';
import { GM_CALL_TOOLS } from './tools';
import { GM_CALL_LIVE_BACKEND_MODEL, GM_CALL_LIVE_MODEL, buildLiveCallSession } from './live';
import type { TradeOffer } from '@/lib/engine/tradeEvaluator';
import type { TeamStrategy } from '@/lib/engine/teamStrategy';
import { POSITIONS, type Position } from '@/types';

export const GM_CALL_FLAGSHIP_MODEL = 'gpt-realtime-2.1';
/** The client secret only has to live until the browser posts its SDP offer. */
export const GM_CALL_SECRET_TTL_S = 60;
/** Largest SDP offer accepted with a call. One audio track and a data channel is a few thousand characters. */
export const GM_CALL_MAX_SDP_CHARS = 20_000;
/** Largest packet the session route accepts, in characters of JSON: the packet plus the SDP offer. */
export const GM_CALL_MAX_BODY_CHARS = 80_000 + GM_CALL_MAX_SDP_CHARS;

export type GmCallsFlag = 'off' | 'admin' | 'on';
export type GmCallMode = 'voice' | 'text';
/** What a spoken call runs on. 'live' is GPT-Live (./live.ts); 'realtime' is the Realtime API, kept as the way back. */
export type GmCallVoiceEngine = 'live' | 'realtime';

export interface GmCallConfig {
  flag: GmCallsFlag;
  /** The Realtime model: typed calls, and spoken ones when voiceEngine is 'realtime'. */
  model: string;
  voiceEngine: GmCallVoiceEngine;
  liveModel: string;
  liveBackendModel: string;
  premiumPerDay: number;
  dailyLimit: number;
}

const intEnv = (v: string | undefined, fallback: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Reads the env vars Tyler sets in Vercel. Defaults: off, flagship, spoken calls on GPT-Live
 *  (GM_CALL_VOICE_ENGINE=realtime switches them back without a deploy), 20 per Premium user per day, 500 per day in all. */
export function readGmCallConfig(env: Record<string, string | undefined> = process.env): GmCallConfig {
  const raw = env.GM_CALLS?.trim().toLowerCase();
  return {
    flag: raw === 'on' || raw === 'admin' ? raw : 'off',
    model: env.GM_CALL_REALTIME_MODEL?.trim() || GM_CALL_FLAGSHIP_MODEL,
    voiceEngine: env.GM_CALL_VOICE_ENGINE?.trim().toLowerCase() === 'realtime' ? 'realtime' : 'live',
    liveModel: env.GM_CALL_LIVE_MODEL?.trim() || GM_CALL_LIVE_MODEL,
    liveBackendModel: env.GM_CALL_LIVE_BACKEND_MODEL?.trim() || GM_CALL_LIVE_BACKEND_MODEL,
    premiumPerDay: intEnv(env.GM_CALL_PREMIUM_PER_DAY, 20),
    dailyLimit: intEnv(env.GM_CALL_DAILY_LIMIT, 500),
  };
}

/** Why a caller can't start a call. The client maps each code to its own UI. */
export type GmCallDenial =
  | { status: 401; code: 'sign_in' }
  | { status: 503; code: 'disabled' }
  | { status: 403; code: 'not_available' }
  | { status: 402; code: 'premium_required' }
  | { status: 429; code: 'phones_busy' }
  | { status: 429; code: 'daily_limit' };

/** Who the caller is, before counting calls. Null means they may go on to the caps. */
export function accessDenial(
  config: GmCallConfig,
  user: { signedIn: boolean; tier: 'free' | 'premium'; isAdmin: boolean },
): GmCallDenial | null {
  if (!user.signedIn) return { status: 401, code: 'sign_in' };
  if (config.flag === 'off') return { status: 503, code: 'disabled' };
  if (user.isAdmin) return null;
  if (config.flag === 'admin') return { status: 403, code: 'not_available' };
  if (user.tier !== 'premium') return { status: 402, code: 'premium_required' };
  return null;
}

/** The caps. Admins are exempt from both, so Tyler can always test. */
export function capDenial(
  config: GmCallConfig,
  counts: { userToday: number; allToday: number },
  isAdmin: boolean,
): GmCallDenial | null {
  if (isAdmin) return null;
  if (counts.allToday >= config.dailyLimit) return { status: 429, code: 'phones_busy' };
  if (counts.userToday >= config.premiumPerDay) return { status: 429, code: 'daily_limit' };
  return null;
}

/** Midnight UTC today, the start of the daily caps. */
export function startOfUtcDay(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

// ---------------------------------------------------------------------------
// What the browser posts
// ---------------------------------------------------------------------------

export interface GmCallRequest {
  mode: GmCallMode;
  persona: GmPersona;
  context: CallContext;
  openingOffer: TradeOffer | null;
  /** 'incoming': the GM called about their own trade offer, which is then `openingOffer`. */
  direction: CallDirection;
  /** The browser's WebRTC offer, sent with a spoken call so it can run on GPT-Live. Null from a typed call. */
  sdp: string | null;
}

class Invalid extends Error {}
const fail = (what: string): never => { throw new Invalid(what); };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function str(v: unknown, what: string, max = 60): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) fail(what);
  // One line, no control characters: these strings are pasted into the prompt.
  return (v as string).replace(/[\u0000-\u001f\u007f]/g, ' ');
}
function num(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(what);
  return v as number;
}
function list<T>(v: unknown, what: string, max: number, each: (x: unknown, i: number) => T): T[] {
  if (!Array.isArray(v) || v.length > max) fail(what);
  return (v as unknown[]).map(each);
}
const ids = (v: unknown, what: string) => list(v ?? [], what, 12, (x, i) => str(x, `${what}[${i}]`, 64));

function player(v: unknown, what: string): PacketPlayer {
  if (!isObj(v)) fail(what);
  const p = v as Record<string, unknown>;
  if (!POSITIONS.includes(p.position as Position)) fail(`${what}.position`);
  return {
    id: str(p.id, `${what}.id`, 64),
    name: str(p.name, `${what}.name`),
    position: p.position as Position,
    age: num(p.age, `${what}.age`, 15, 60),
    overall: num(p.overall, `${what}.overall`, 0, 120),
    salary: num(p.salary, `${what}.salary`, 0, 200),
    yearsLeft: num(p.yearsLeft, `${what}.yearsLeft`, 0, 15),
  };
}
function pick(v: unknown, what: string): PacketPick {
  if (!isObj(v)) fail(what);
  const p = v as Record<string, unknown>;
  return { id: str(p.id, `${what}.id`, 64), label: str(p.label, `${what}.label`) };
}
function team(v: unknown, what: string): PacketTeam {
  if (!isObj(v)) fail(what);
  const t = v as Record<string, unknown>;
  return {
    id: str(t.id, `${what}.id`, 64),
    name: str(t.name, `${what}.name`),
    record: str(t.record, `${what}.record`, 12),
    capRoom: num(t.capRoom, `${what}.capRoom`, -1000, 1000),
    players: list(t.players, `${what}.players`, 120, (x, i) => player(x, `${what}.players[${i}]`)),
    picks: list(t.picks, `${what}.picks`, 60, (x, i) => pick(x, `${what}.picks[${i}]`)),
  };
}
const STRATEGIES: TeamStrategy[] = ['Rebuilding', 'Win Now', 'Developing', 'Contending'];
const positions = (v: unknown, what: string) =>
  list(v, what, POSITIONS.length, (x, i) => (POSITIONS.includes(x as Position) ? (x as Position) : fail(`${what}[${i}]`)));

/**
 * Checks what the browser posted and returns it with every free-text field
 * bounded. The GM's style comes from the archetype on the server, not from the
 * request. Throws nothing: returns { error } on bad input.
 */
export function parseGmCallRequest(raw: string): { ok: true; value: GmCallRequest } | { ok: false; error: string } {
  if (raw.length > GM_CALL_MAX_BODY_CHARS) return { ok: false, error: 'too_large' };
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { ok: false, error: 'bad_json' }; }
  try {
    if (!isObj(body)) fail('body');
    const b = body as Record<string, unknown>;
    const mode: GmCallMode = b.mode === 'text' ? 'text' : b.mode === 'voice' ? 'voice' : fail('mode');

    if (!isObj(b.persona)) fail('persona');
    const p = b.persona as Record<string, unknown>;
    if (!GM_ARCHETYPES.includes(p.archetype as GmArchetype)) fail('persona.archetype');
    if (!GM_VOICES.includes(p.voice as GmVoice)) fail('persona.voice');
    if (!STRATEGIES.includes(p.strategy as TeamStrategy)) fail('persona.strategy');
    const profile = archetypeProfile(p.archetype as GmArchetype);
    const persona: GmPersona = {
      teamId: str(p.teamId, 'persona.teamId', 64),
      name: str(p.name, 'persona.name', 40),
      archetype: p.archetype as GmArchetype,
      archetypeLabel: profile.label,
      style: profile.style,
      startingPatience: profile.patience,
      voice: p.voice as GmVoice,
      strategy: p.strategy as TeamStrategy,
    };

    if (!isObj(b.context)) fail('context');
    const c = b.context as Record<string, unknown>;
    if (!isObj(c.ai) || !isObj(c.tradeWindow)) fail('context');
    const ai = c.ai as Record<string, unknown>;
    const w = c.tradeWindow as Record<string, unknown>;
    if (!STRATEGIES.includes(ai.strategy as TeamStrategy)) fail('context.ai.strategy');
    const context: CallContext = {
      user: team(c.user, 'context.user'),
      ai: {
        ...team(c.ai, 'context.ai'),
        strategy: ai.strategy as TeamStrategy,
        needs: positions(ai.needs, 'context.ai.needs'),
        surpluses: positions(ai.surpluses, 'context.ai.surpluses'),
      },
      tradeWindow: w.open === true
        ? { open: true }
        : { open: false, reason: w.reason === undefined ? 'Trades are closed' : str(w.reason, 'context.tradeWindow.reason', 80) },
    };
    if (context.ai.id !== persona.teamId) fail('persona.teamId');

    let openingOffer: TradeOffer | null = null;
    if (b.openingOffer != null) {
      if (!isObj(b.openingOffer)) fail('openingOffer');
      const o = b.openingOffer as Record<string, unknown>;
      openingOffer = {
        counterpartTeamId: context.ai.id,
        sendPlayerIds: ids(o.sendPlayerIds, 'openingOffer.sendPlayerIds'),
        sendPickIds: ids(o.sendPickIds, 'openingOffer.sendPickIds'),
        receivePlayerIds: ids(o.receivePlayerIds, 'openingOffer.receivePlayerIds'),
        receivePickIds: ids(o.receivePickIds, 'openingOffer.receivePickIds'),
      };
    }
    const direction: CallDirection = b.direction == null || b.direction === 'outgoing' ? 'outgoing'
      : b.direction === 'incoming' ? 'incoming' : fail('direction');
    if (direction === 'incoming' && !openingOffer) fail('openingOffer');
    let sdp: string | null = null;
    if (b.sdp != null) {
      // Kept as sent, line breaks and all: it goes to OpenAI as the WebRTC offer, never into a prompt.
      if (typeof b.sdp !== 'string' || !b.sdp.startsWith('v=0') || b.sdp.length > GM_CALL_MAX_SDP_CHARS) fail('sdp');
      sdp = b.sdp as string;
    }
    return { ok: true, value: { mode, persona, context, openingOffer, direction, sdp } };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: `invalid: ${e.message}` };
    throw e;
  }
}

// ---------------------------------------------------------------------------
// The Realtime session
// ---------------------------------------------------------------------------

/**
 * The `session` object for POST /v1/realtime/client_secrets. Instructions and
 * tools are set here, at mint time, so the browser never sees or edits the
 * prompt. A typed call gets text-only output: no audio is generated or billed.
 */
export function buildRealtimeSession(req: GmCallRequest, model: string) {
  const base = {
    type: 'realtime',
    model,
    instructions: buildGmInstructions(req.persona, req.context, req.openingOffer, req.direction, req.mode),
    tools: GM_CALL_TOOLS,
    tool_choice: 'auto',
    reasoning: { effort: 'low' },
  };
  if (req.mode === 'text') return { ...base, output_modalities: ['text'] };
  return {
    ...base,
    output_modalities: ['audio'],
    audio: {
      input: {
        // The transcript feeds the off-topic strike counter and the on-screen transcript.
        transcription: { model: 'gpt-4o-transcribe', language: 'en' },
        // Waits until the caller sounds finished, not for 500 ms of silence, so the GM does
        // not cut in while they pause mid-offer ("Castellano and, uh, my fourth").
        turn_detection: { type: 'semantic_vad', eagerness: 'auto', create_response: true, interrupt_response: true },
      },
      output: { voice: req.persona.voice, speed: GM_VOICE_SPEED },
    },
  };
}

/** Whether this call runs on GPT-Live: a spoken call, the engine switched to it, and a browser new enough to send its offer. */
export function usesLiveEngine(config: GmCallConfig, req: GmCallRequest): boolean {
  return req.mode === 'voice' && config.voiceEngine === 'live' && !!req.sdp;
}

/** The body for POST /v1/live/sessions: the GPT-Live session plus the browser's WebRTC offer. */
export function buildLiveSessionRequest(req: GmCallRequest, config: GmCallConfig) {
  return {
    session: buildLiveCallSession(req, { voice: config.liveModel, backend: config.liveBackendModel }),
    transport: { type: 'webrtc', sdp: req.sdp },
  };
}

// ---------------------------------------------------------------------------
// Ending a call
// ---------------------------------------------------------------------------

export const GM_CALL_OUTCOMES = ['deal', 'no_deal', 'gm_hung_up', 'user_hung_up', 'time_limit', 'error'] as const;
export type GmCallOutcomeCode = (typeof GM_CALL_OUTCOMES)[number];

export interface GmCallEnd {
  callId: string;
  outcome: GmCallOutcomeCode;
  durationS: number;
  offers: number;
  inputTokens: number | null;
  outputTokens: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clampInt = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null;

/** Parses /api/gm-call/end's body (JSON, possibly sent by sendBeacon as text/plain). */
export function parseGmCallEnd(raw: string): GmCallEnd | null {
  let b: unknown;
  try { b = JSON.parse(raw); } catch { return null; }
  if (!isObj(b) || typeof b.callId !== 'string' || !UUID.test(b.callId)) return null;
  const outcome = GM_CALL_OUTCOMES.includes(b.outcome as GmCallOutcomeCode) ? (b.outcome as GmCallOutcomeCode) : 'error';
  return {
    callId: b.callId,
    outcome,
    durationS: clampInt(b.durationS, 3600) ?? 0,
    offers: clampInt(b.offers, 500) ?? 0,
    inputTokens: clampInt(b.inputTokens, 50_000_000),
    outputTokens: clampInt(b.outputTokens, 50_000_000),
  };
}
