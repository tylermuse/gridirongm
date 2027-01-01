'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { salaryOnBooks } from '@/lib/engine/roster';
import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore } from '@/lib/engine/store';
import type { TradeOffer } from '@/lib/engine/tradeEvaluator';
import { connect, type RealtimeConnection, type RealtimeServerEvent } from '@/lib/gmCall/realtimeClient';
import { LiveSessionError, connectLive, liveFunctionCall } from '@/lib/gmCall/liveClient';
import { LIVE_QUIET_MS, LiveTurnTracker, tidyTranscript, type LiveTurn } from '@/lib/gmCall/live';
import { buildGmPersona, leagueCoachNames, type GmPersona } from '@/lib/gmCall/persona';
import { buildCallContext, type CallContext } from '@/lib/gmCall/context';
import { SIGN_OFF_INSTRUCTIONS, type CallDirection } from '@/lib/gmCall/prompt';
import {
  confirmableOffer,
  createCallSession,
  endCallByClient,
  handleToolCall,
  noteCallerTurn,
  recordTradeResult,
  seedOffer,
  type CallSession,
} from '@/lib/gmCall/session';
import { hasSeenCallNotice, markCallNoticeSeen, markTeamHungUp } from '@/lib/gmCall/callLocal';
import { pricingHref } from '@bs/core/analytics/paywall';
import { loginHref } from '@bs/core/analytics/signup';

/**
 * GM Trade Calls: the call panel (spec §5.4). Docked to the right edge like
 * the Booth, full screen on phones.
 *
 * The model talks; the engine decides. Every offer goes through set_offer →
 * evaluateTradeOffer in this tab, and a trade only executes when the player
 * taps Confirm on the card, through the page's own executeTrade.
 *
 * Two engines sit behind one panel. A spoken call runs on GPT-Live
 * (src/lib/gmCall/live.ts); a typed call, and a spoken one when the server
 * says so, runs on the Realtime API. GPT-Live sends no turn events, so its
 * path reads "the GM has finished" off the transcript on a short timer.
 */

/** The GM of `teamId` in the current league. One place, so the offer card and the panel agree on the name. */
export function gmPersonaFor(state: ReturnType<typeof useGameStore.getState>, teamId: string): GmPersona | null {
  const team = state.teams.find(t => t.id === teamId);
  if (!team) return null;
  const ages = state.players.filter(p => p.teamId === team.id && !p.retired).map(p => p.age);
  return buildGmPersona(team, `league:${state.userTeamId}`, { rosterAges: ages, reservedNames: leagueCoachNames(state.teams) });
}

/** Hard stop per call, and when the GM starts wrapping up (spec §5.4). */
export const GM_CALL_MAX_MS = 4 * 60_000;
export const GM_CALL_WRAP_UP_MS = 3.5 * 60_000;
/** Tab hidden this long ends the call. */
const HIDDEN_HANG_UP_MS = 30_000;
/** After a sign-off starts, the call closes on its own after this long even if no goodbye arrives. */
const SIGN_OFF_GRACE_MS = 10_000;
/** GPT-Live: how often the transcript is checked for a finished turn or a finished goodbye. */
const LIVE_POLL_MS = 300;
/** GPT-Live: transcript that arrives this soon after a goodbye was asked for is still the line before it. */
const LIVE_GOODBYE_LEAD_MS = 700;

/** GPT-Live: a speaker's line stays open across the other side's words for this long. */
const LIVE_LINE_GAP_MS = 1_500;

type Engine = 'live' | 'realtime';

/**
 * GPT-Live sends no turn ids, and the caller's words are written down a beat
 * late, so the two sides' fragments interleave. Each speaker keeps one open
 * line; it closes once the other side has spoken and this one has paused.
 */
interface LiveLines { count: number; you: { n: number; at: number }; gm: { n: number; at: number } }
const newLiveLines = (): LiveLines => ({ count: 0, you: { n: 0, at: 0 }, gm: { n: 0, at: 0 } });
function liveLineKey(lines: LiveLines, who: 'you' | 'gm', now: number): string {
  const mine = lines[who];
  const theirs = lines[who === 'you' ? 'gm' : 'you'];
  if (!mine.n || !mine.at || (theirs.at > mine.at && now - mine.at > LIVE_LINE_GAP_MS)) mine.n = ++lines.count;
  mine.at = now;
  return `l${who[0]}:${mine.n}`;
}

type Mode = 'voice' | 'text';
type Status = 'ready' | 'connecting' | 'live' | 'ended' | 'error';

interface Line { key: string; who: 'you' | 'gm' | 'system'; text: string }

/** One caller turn, for the off-topic count: what they said and whether a trade tool ran for it. */
interface CallerTurn { transcript: string | null; usedTradeTool: boolean; answered: boolean; judged: boolean }

export interface GmCallPanelProps {
  counterpartTeamId: string;
  /** What the trade builder held when the call started, or the AI team's trade offer on an incoming call. */
  openingOffer: TradeOffer | null;
  /** 'incoming': the GM is calling about the trade offer their team sent. */
  direction?: CallDirection;
  tier: 'free' | 'premium';
  weekKey: string;
  /** Runs the real executeTrade. Only ever called from the Confirm tap. */
  onConfirmTrade: (offer: TradeOffer) => { success: boolean; reason?: string };
  /** The panel closed. `lastOffer` is what the engine held, so the builder can keep those terms. */
  onClose: (lastOffer: TradeOffer | null, tradeDone: boolean) => void;
}

const ERROR_TEXT: Record<string, string> = {
  sign_in: 'Sign in to call a GM.',
  premium_required: 'GM calls are a Premium feature.',
  daily_limit: "You've made today's calls. Try again tomorrow.",
  phones_busy: 'The phones are busy, try again tomorrow.',
  disabled: 'GM calls are switched off right now.',
  not_available: 'GM calls are not open yet.',
  not_ready: 'GM calls are not set up yet. Try again later.',
  not_configured: 'GM calls are not set up yet. Try again later.',
};

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

/** The response contained tool calls, so another response follows once their results are in. */
function responseHadToolCalls(ev: RealtimeServerEvent): boolean {
  const out = (ev.response as { output?: { type?: string }[] } | undefined)?.output;
  return Array.isArray(out) && out.some(o => o?.type === 'function_call');
}

export function GmCallPanel({ counterpartTeamId, openingOffer, direction = 'outgoing', tier, weekKey, onConfirmTrade, onClose }: GmCallPanelProps) {
  const incoming = direction === 'incoming' && !!openingOffer;
  const teams = useGameStore(s => s.teams);
  const userTeamId = useGameStore(s => s.userTeamId);

  // The GM and the packet are fixed for the call, built from the league as it stood when the panel opened.
  const { persona, ctx } = useMemo(() => {
    const state = useGameStore.getState();
    return { persona: gmPersonaFor(state, counterpartTeamId), ctx: buildCallContext(state, counterpartTeamId) };
  }, [counterpartTeamId]);

  const [status, setStatus] = useState<Status>('ready');
  const [mode, setMode] = useState<Mode>('voice');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [session, setSessionState] = useState<CallSession | null>(null);
  const [typed, setTyped] = useState('');
  const [muted, setMuted] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [showNotice] = useState(() => !hasSeenCallNotice());
  const [tradeNote, setTradeNote] = useState<string | null>(null);

  const sessionRef = useRef<CallSession | null>(null);
  const connRef = useRef<RealtimeConnection | null>(null);
  const micRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const callIdRef = useRef<string | null>(null);
  const modeRef = useRef<Mode>('voice');
  const startedAtRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handledCallIdsRef = useRef(new Set<string>());
  const pendingToolOutputsRef = useRef(0);
  const closingRef = useRef(false);
  const awaitingAudioStopRef = useRef(false);
  const finishedRef = useRef(false);
  const turnRef = useRef<CallerTurn | null>(null);
  const speechStoppedAtRef = useRef<number | null>(null);
  const latenciesRef = useRef<number[]>([]);
  const usageRef = useRef({ input: 0, output: 0 });
  const typedNoRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // GPT-Live only.
  const engineRef = useRef<Engine>('realtime');
  const liveTurnsRef = useRef(new LiveTurnTracker());
  const liveLineRef = useRef(newLiveLines());
  const livePollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const liveGmSpokeAtRef = useRef(0);
  /** The front office (backend model) is mid-pass, or a tool result is on its way back to it. */
  const liveToolSentRef = useRef(false);
  const liveBusyRef = useRef(false);
  /** Set when the call is ending: when, and whether one more line from the GM is still expected. */
  const liveClosingRef = useRef<{ at: number; needsLine: boolean; sawLine: boolean } | null>(null);
  const voiceSecondsRef = useRef<number | null>(null);

  const setSession = useCallback((s: CallSession) => {
    sessionRef.current = s;
    setSessionState(s);
  }, []);

  const track = useCallback((event: string, props: Record<string, unknown> = {}) => {
    trackEvent(event, { mode: modeRef.current, engine: engineRef.current, tier, call_id: callIdRef.current, team_id: counterpartTeamId, direction, ...props });
  }, [tier, counterpartTeamId, direction]);

  const upsertLine = useCallback((key: string, who: Line['who'], text: string, how: 'set' | 'append' = 'set') => {
    setLines(prev => {
      const i = prev.findIndex(l => l.key === key);
      if (i === -1) return [...prev, { key, who, text }];
      const next = [...prev];
      next[i] = { ...next[i], text: how === 'append' ? next[i].text + text : text };
      return next;
    });
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const teardown = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    if (clockRef.current) clearInterval(clockRef.current);
    clockRef.current = null;
    if (livePollRef.current) clearInterval(livePollRef.current);
    livePollRef.current = null;
    connRef.current?.close();
    connRef.current = null;
    micRef.current?.getTracks().forEach(t => t.stop());
    micRef.current = null;
    if (audioElRef.current) audioElRef.current.srcObject = null;
  }, []);

  /** Ends the call once: closes the connection, records it on the server and in analytics. */
  const finish = useCallback((why: 'user' | 'time_limit' | 'error' | 'gm') => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    teardown();
    let s = sessionRef.current;
    if (s && !s.outcome) s = endCallByClient(s, why === 'gm' ? 'user' : why);
    if (s) setSession(s);
    const outcome = s?.outcome ?? 'error';
    const durationS = startedAtRef.current ? Math.round((performance.now() - startedAtRef.current) / 1000) : 0;
    const offers = s?.offersMade ?? 0;
    if (callIdRef.current) {
      const body = JSON.stringify({
        callId: callIdRef.current, outcome, durationS, offers,
        inputTokens: usageRef.current.input, outputTokens: usageRef.current.output,
      });
      const sent = typeof navigator !== 'undefined' && navigator.sendBeacon?.('/api/gm-call/end', body);
      if (!sent) fetch('/api/gm-call/end', { method: 'POST', body, keepalive: true }).catch(() => {});
      track('gm_call_end', { outcome, duration_s: durationS, offers, latency_ms_p50: median(latenciesRef.current), voice_s: voiceSecondsRef.current });
    }
    if (outcome === 'gm_hung_up') markTeamHungUp(counterpartTeamId, weekKey);
    setStatus('ended');
  }, [teardown, setSession, track, counterpartTeamId, weekKey]);

  /** Gives the GM a line to say right now, outside the caller's turn. */
  const tellGm = useCallback((instructions: string, noTools = false) => {
    const conn = connRef.current;
    if (!conn) return;
    if (engineRef.current === 'live') {
      // GPT-Live: trusted instructions added mid-call. It speaks when told to speak now.
      conn.send({ type: 'session.instructions.append', delegation_id: null, content: `Say this now, without waiting for the caller. ${instructions}` });
      return;
    }
    conn.send({
      type: 'conversation.item.create',
      item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: instructions }] },
    });
    conn.send({ type: 'response.create', ...(noTools ? { response: { tool_choice: 'none' } } : {}) });
  }, []);

  /** Asks the GM for one last line, then closes after it (or after a grace period). */
  const signOff = useCallback((instructions: string) => {
    closingRef.current = true;
    if (!connRef.current) { finish('gm'); return; }
    liveClosingRef.current = { at: performance.now(), needsLine: true, sawLine: false };
    tellGm(instructions, true);
    timersRef.current.push(setTimeout(() => finish('gm'), SIGN_OFF_GRACE_MS));
  }, [finish, tellGm]);

  // A caller turn is judged for the off-topic count once both its transcript
  // and the GM's final reply are in (they arrive in either order).
  const maybeJudgeTurn = useCallback(() => {
    const t = turnRef.current;
    const s = sessionRef.current;
    if (!t || t.judged || !t.answered || t.transcript == null || !s || !ctx) return;
    t.judged = true;
    const { session: next, action } = noteCallerTurn(s, { transcript: t.transcript, usedTradeTool: t.usedTradeTool }, ctx);
    setSession(next);
    if (action === 'hang_up' && !closingRef.current) signOff(SIGN_OFF_INSTRUCTIONS.off_topic);
  }, [ctx, setSession, signOff]);

  const startCallerTurn = useCallback((transcript: string | null) => {
    turnRef.current = { transcript, usedTradeTool: false, answered: false, judged: false };
  }, []);

  /** GPT-Live: one finished caller turn, read off the transcript, goes to the off-topic count. */
  const judgeLiveTurn = useCallback((turn: LiveTurn) => {
    const s = sessionRef.current;
    if (!s || !ctx) return;
    const { session: next, action } = noteCallerTurn(s, turn, ctx);
    setSession(next);
    if (action === 'hang_up' && !closingRef.current) signOff(SIGN_OFF_INSTRUCTIONS.off_topic);
  }, [ctx, setSession, signOff]);

  /** GPT-Live: runs on a timer, because nothing tells us a turn or a goodbye has finished. */
  const pollLive = useCallback(() => {
    const now = performance.now();
    const turn = liveTurnsRef.current.poll(now);
    if (turn) judgeLiveTurn(turn);
    const c = liveClosingRef.current;
    if (!c || liveBusyRef.current) return;
    const quietFor = now - Math.max(liveGmSpokeAtRef.current, c.at);
    // Asked for a goodbye: wait for it to be said and to finish. Otherwise the goodbye came first; just let the line go quiet.
    if (c.needsLine ? c.sawLine && quietFor >= LIVE_QUIET_MS : quietFor >= LIVE_QUIET_MS + LIVE_GOODBYE_LEAD_MS) finish('gm');
  }, [judgeLiveTurn, finish]);

  const runTool = useCallback((ev: RealtimeServerEvent) => {
    const callId = String(ev.call_id ?? '');
    const name = String(ev.name ?? '');
    const conn = connRef.current;
    const s = sessionRef.current;
    if (!callId || !conn || !s || !ctx || handledCallIdsRef.current.has(callId)) return;
    handledCallIdsRef.current.add(callId);
    const live = engineRef.current === 'live';
    if (turnRef.current && name !== 'end_call') turnRef.current.usedTradeTool = true;
    if (live && name !== 'end_call') liveTurnsRef.current.onTradeTool();

    const result = handleToolCall(s, name, ev.arguments, useGameStore.getState(), ctx);
    let next = result.session;
    const output = result.output;
    if (live && name === 'set_offer' && output.verdict === 'accept') {
      // GPT-Live's voice cannot call a tool and a second trip to the front office is slow,
      // so the engine puts an accepted offer up for confirmation itself.
      const shown = handleToolCall(next, 'request_confirmation', {}, useGameStore.getState(), ctx);
      if (shown.output.result === 'shown') {
        next = shown.session;
        output.confirmation = "The trade is now on the caller's screen. Tell them to confirm it there.";
        track('gm_call_confirm_shown', { offer_number: next.offersMade });
      }
    }
    setSession(next);
    if (live) {
      // The result goes back to the front office, which then reports to the voice.
      liveToolSentRef.current = true;
      liveBusyRef.current = true;
      liveTurnsRef.current.setBusy(true);
      conn.sendToolResult(callId, output);
    } else {
      conn.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
      pendingToolOutputsRef.current += 1;
    }

    if (name === 'set_offer' && typeof output.verdict === 'string') {
      track('gm_call_offer', { verdict: output.verdict, offer_number: next.offersMade });
      setTradeNote(null);
    }
    if (name === 'request_confirmation' && output.result === 'shown') track('gm_call_confirm_shown', { offer_number: next.offersMade });
    // The GM ended it (end_call, or set_offer ran out of patience): the reply to this result is the goodbye.
    if (next.outcome && !s.outcome) {
      closingRef.current = true;
      if (live) {
        // end_call comes after the goodbye; running out of patience comes before it.
        liveClosingRef.current = { at: performance.now(), needsLine: name !== 'end_call', sawLine: false };
        timersRef.current.push(setTimeout(() => finish('gm'), SIGN_OFF_GRACE_MS + 2000));
      }
    }
  }, [ctx, setSession, track, finish]);

  const handleEvent = useCallback((ev: RealtimeServerEvent) => {
    const now = performance.now();
    switch (ev.type) {
      case 'input_audio_buffer.speech_started':
        speechStoppedAtRef.current = null;
        break;
      case 'input_audio_buffer.speech_stopped':
        speechStoppedAtRef.current = now;
        startCallerTurn(null);
        if (ev.item_id) upsertLine(`u:${String(ev.item_id)}`, 'you', '…');
        break;
      case 'conversation.item.input_audio_transcription.completed': {
        const text = String(ev.transcript ?? '').trim();
        upsertLine(`u:${String(ev.item_id)}`, 'you', text || '(inaudible)');
        if (turnRef.current && turnRef.current.transcript == null) {
          turnRef.current.transcript = text;
          maybeJudgeTurn();
        }
        break;
      }
      case 'output_audio_buffer.started':
        if (speechStoppedAtRef.current != null) {
          latenciesRef.current.push(Math.round(now - speechStoppedAtRef.current));
          speechStoppedAtRef.current = null;
        }
        break;
      case 'output_audio_buffer.stopped':
        if (awaitingAudioStopRef.current) finish('gm');
        break;
      case 'response.output_audio_transcript.delta':
      case 'response.output_text.delta':
        upsertLine(`g:${String(ev.item_id)}`, 'gm', String(ev.delta ?? ''), 'append');
        break;
      case 'response.output_audio_transcript.done':
        upsertLine(`g:${String(ev.item_id)}`, 'gm', String(ev.transcript ?? ''));
        break;
      case 'response.output_text.done':
        upsertLine(`g:${String(ev.item_id)}`, 'gm', String(ev.text ?? ''));
        break;
      case 'response.function_call_arguments.done':
        runTool(ev);
        break;
      case 'response.done': {
        const usage = (ev.response as { usage?: { input_tokens?: number; output_tokens?: number } } | undefined)?.usage;
        usageRef.current.input += usage?.input_tokens ?? 0;
        usageRef.current.output += usage?.output_tokens ?? 0;
        if (responseHadToolCalls(ev)) {
          // Tool results are in; ask for the reply that uses them.
          if (pendingToolOutputsRef.current > 0) {
            pendingToolOutputsRef.current = 0;
            connRef.current?.send({ type: 'response.create', ...(closingRef.current ? { response: { tool_choice: 'none' } } : {}) });
          }
          break;
        }
        if (turnRef.current) {
          turnRef.current.answered = true;
          maybeJudgeTurn();
        }
        if (closingRef.current) {
          // Text: the goodbye is on screen. Voice: wait for it to finish playing.
          if (modeRef.current === 'text') finish('gm');
          else {
            awaitingAudioStopRef.current = true;
            timersRef.current.push(setTimeout(() => finish('gm'), 6000));
          }
        }
        break;
      }
      // ── GPT-Live ──
      case 'session.input_transcript.delta': {
        const text = String(ev.delta ?? '');
        upsertLine(liveLineKey(liveLineRef.current, 'you', now), 'you', text, 'append');
        const done = liveTurnsRef.current.onCaller(text);
        if (done) judgeLiveTurn(done);
        break;
      }
      case 'session.output_transcript.delta': {
        const text = String(ev.delta ?? '');
        upsertLine(liveLineKey(liveLineRef.current, 'gm', now), 'gm', text, 'append');
        liveGmSpokeAtRef.current = now;
        liveTurnsRef.current.onGm(text, now);
        const c = liveClosingRef.current;
        if (c && now - c.at > LIVE_GOODBYE_LEAD_MS) c.sawLine = true;
        break;
      }
      case 'response.event': {
        // The front office (backend model): its tool calls, and its passes starting and finishing.
        const call = liveFunctionCall(ev);
        if (call) runTool({ type: ev.type, ...call });
        const inner = ev.event as { type?: string; response?: { usage?: { input_tokens?: number; output_tokens?: number } } } | undefined;
        if (inner?.type === 'response.created') {
          liveToolSentRef.current = false;
          liveBusyRef.current = true;
          liveTurnsRef.current.setBusy(true);
        } else if (inner?.type === 'response.completed') {
          usageRef.current.input += inner.response?.usage?.input_tokens ?? 0;
          usageRef.current.output += inner.response?.usage?.output_tokens ?? 0;
          // A pass that called a tool is followed by another once the result is in.
          liveBusyRef.current = liveToolSentRef.current;
          liveTurnsRef.current.setBusy(liveToolSentRef.current);
        }
        break;
      }
      case 'session.usage.updated': {
        const seconds = (ev.usage as { seconds?: number } | undefined)?.seconds;
        if (typeof seconds === 'number') voiceSecondsRef.current = seconds;
        break;
      }
      case 'session.closed':
        // OpenAI ended the session. Our own hang-up has already finished the call by the time this arrives.
        finish(closingRef.current ? 'gm' : 'error');
        break;
      case 'error': {
        const msg = (ev.error as { message?: string } | undefined)?.message ?? 'Unknown error';
        console.warn('[gm-call] provider error:', msg);
        break;
      }
    }
  }, [finish, maybeJudgeTurn, runTool, startCallerTurn, upsertLine, judgeLiveTurn]);

  const pollLiveRef = useRef(pollLive);
  pollLiveRef.current = pollLive;

  const startCall = useCallback(async (wanted: Mode) => {
    if (!persona || !ctx || status === 'connecting' || status === 'live') return;
    markCallNoticeSeen();
    setError(null);
    setErrorCode(null);
    setStatus('connecting');
    setLines([]);
    setTradeNote(null);
    finishedRef.current = false;
    closingRef.current = false;
    awaitingAudioStopRef.current = false;
    handledCallIdsRef.current = new Set();
    pendingToolOutputsRef.current = 0;
    latenciesRef.current = [];
    usageRef.current = { input: 0, output: 0 };
    turnRef.current = null;
    callIdRef.current = null;
    engineRef.current = 'realtime';
    liveTurnsRef.current = new LiveTurnTracker();
    liveLineRef.current = newLiveLines();
    liveGmSpokeAtRef.current = 0;
    liveToolSentRef.current = false;
    liveBusyRef.current = false;
    liveClosingRef.current = null;
    voiceSecondsRef.current = null;
    const fresh = createCallSession(persona, counterpartTeamId);
    setSession(incoming && openingOffer ? seedOffer(fresh, openingOffer, useGameStore.getState()) : fresh);

    let callMode: Mode = wanted;
    let mic: MediaStream | null = null;
    if (wanted === 'voice') {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch {
        callMode = 'text';
        modeRef.current = 'text';
        track('gm_call_mic_denied');
        upsertLine('sys:mic', 'system', 'No microphone, so this call is typed.');
      }
    }
    modeRef.current = callMode;
    setMode(callMode);
    micRef.current = mic;

    try {
      const packet = { mode: callMode, persona, context: ctx, openingOffer, direction: incoming ? 'incoming' : 'outgoing' };
      const refuse = (code: string) => {
        if (code === 'daily_limit' || code === 'phones_busy') track('gm_call_cap_hit', { reason: code });
        else track('gm_call_connect_failed', { reason: code });
        teardown();
        setErrorCode(code);
        setError(ERROR_TEXT[code] ?? "Couldn't reach the GM. Try again in a moment.");
        setStatus('error');
      };
      const onRemoteStream = (stream: MediaStream) => {
        if (audioElRef.current) {
          audioElRef.current.srcObject = stream;
          audioElRef.current.play().catch(() => {});
        }
      };
      const onDisconnect = () => finish('error');

      let conn: RealtimeConnection | null = null;
      // Set when the server has already answered with a Realtime key, so it is not asked twice.
      let session: { key?: string; callId?: string; error?: string } | null = null;
      if (callMode === 'voice' && mic) {
        // A spoken call offers its WebRTC connection up front, so the server can start it on GPT-Live.
        try {
          engineRef.current = 'live';
          conn = await connectLive({
            sessionUrl: '/api/gm-call/session',
            params: packet,
            micStream: mic,
            onSession: r => { callIdRef.current = typeof r.callId === 'string' ? r.callId : null; },
            onEvent: handleEvent,
            onRemoteStream,
            onDisconnect,
          });
        } catch (err) {
          if (!(err instanceof LiveSessionError)) throw err;
          // The server chose the Realtime API for this call (a key, no SDP answer), or refused the call.
          engineRef.current = 'realtime';
          session = err.response as { key?: string; callId?: string; error?: string };
          if (!session.key || !session.callId) { refuse(session.error ?? 'connect_failed'); return; }
          // connectLive stopped the mic tracks it was given when it gave up; open the mic again.
          mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
          micRef.current = mic;
        }
      }
      if (!conn) {
        if (!session) {
          const res = await fetch('/api/gm-call/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet) });
          session = await res.json().catch(() => ({})) as { key?: string; callId?: string; error?: string };
          if (!res.ok || !session.key || !session.callId) { refuse(session.error ?? 'connect_failed'); return; }
        }
        callIdRef.current = session.callId!;
        conn = await connect({ key: session.key!, micStream: mic, onEvent: handleEvent, onRemoteStream, onDisconnect });
      }
      connRef.current = conn;
      if (engineRef.current === 'live') livePollRef.current = setInterval(() => pollLiveRef.current(), LIVE_POLL_MS);
      startedAtRef.current = performance.now();
      setElapsedMs(0);
      setStatus('live');
      track('gm_call_start');

      clockRef.current = setInterval(() => setElapsedMs(performance.now() - startedAtRef.current), 500);
      timersRef.current.push(setTimeout(() => {
        const s = sessionRef.current;
        if (s && !s.outcome && !closingRef.current) {
          setSession(endCallByClient(s, 'time_limit'));
          signOff(SIGN_OFF_INSTRUCTIONS.time_limit);
        }
      }, GM_CALL_WRAP_UP_MS));
      timersRef.current.push(setTimeout(() => finish('time_limit'), GM_CALL_MAX_MS));

      // The GM picks up.
      conn.requestResponse();
    } catch {
      track('gm_call_connect_failed', { reason: 'webrtc' });
      if (callIdRef.current) finish('error');
      teardown();
      setError("Couldn't reach the GM. Try again in a moment.");
      setStatus('error');
    }
  }, [persona, ctx, status, counterpartTeamId, openingOffer, incoming, setSession, track, upsertLine, teardown, handleEvent, finish, signOff]);

  // Leaving the page or hiding the tab for 30 seconds ends the call. Bound
  // once through refs, so a prop change mid-call can't run the cleanup.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    const finish = (why: 'user') => finishRef.current(why);
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenTimer = setTimeout(() => { if (connRef.current) finish('user'); }, HIDDEN_HANG_UP_MS);
      } else if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };
    const onPageHide = () => { if (connRef.current) finish('user'); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      if (hiddenTimer) clearTimeout(hiddenTimer);
      if (connRef.current) finish('user');
    };
  }, []);

  const sendTyped = useCallback(() => {
    const text = typed.trim();
    const conn = connRef.current;
    if (!text || !conn || closingRef.current) return;
    upsertLine(`t:${++typedNoRef.current}`, 'you', text);
    if (engineRef.current === 'live') {
      liveLineRef.current.you.at = 0; // what the caller says next is a new line, after the typed one
      const done = liveTurnsRef.current.onCaller(`${text} `);
      if (done) judgeLiveTurn(done);
    } else {
      startCallerTurn(text);
    }
    speechStoppedAtRef.current = null;
    conn.sendText(text);
    setTyped('');
  }, [typed, upsertLine, startCallerTurn, judgeLiveTurn]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    connRef.current?.setMicEnabled(!next);
    setMuted(next);
  }, [muted]);

  const confirmTrade = useCallback(() => {
    const s = sessionRef.current;
    const offer = s ? confirmableOffer(s) : null;
    if (!s || !offer) return;
    const result = onConfirmTrade(offer);
    setSession(recordTradeResult(s, result.success));
    const conn = connRef.current;
    if (result.success) {
      track('gm_call_trade_done', { offers: s.offersMade });
      setTradeNote('Trade complete.');
      if (conn) signOff('The trade just went through. Thank the caller in one short line and say goodbye. Do not call any tools.');
      else finish('user');
    } else {
      setTradeNote(result.reason ?? 'The league office blocked this trade.');
      tellGm(`The league office blocked the trade: ${result.reason ?? 'it is not allowed'}. Tell the caller in one line and keep negotiating.`);
    }
  }, [onConfirmTrade, setSession, track, signOff, finish, tellGm]);

  const dismissConfirm = useCallback(() => {
    const s = sessionRef.current;
    if (s) setSession({ ...s, confirmShown: false });
  }, [setSession]);

  const close = useCallback(() => {
    if (connRef.current) finish('user');
    const s = sessionRef.current;
    onClose(s?.currentOffer ?? null, !!s?.tradeDone);
  }, [finish, onClose]);

  const hangUp = useCallback(() => finish('user'), [finish]);

  if (!persona || !ctx) return null;

  const live = status === 'live';
  const userTeam = teams.find(t => t.id === userTeamId);
  const offer = session?.currentOffer ?? null;
  const confirmOffer = session ? confirmableOffer(session) : null;

  return (
    <div
      role="dialog"
      aria-label={`Call with ${persona.name}`}
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--surface)] text-[var(--text)] md:left-auto md:w-[480px] md:border-l md:border-[var(--border)] md:shadow-[-8px_0_24px_rgba(18,26,43,0.08)]"
    >
      <audio ref={audioElRef} autoPlay className="hidden" />

      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[var(--border)]">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-sec)]">
            {live ? (mode === 'voice' ? 'On the phone with' : 'Messaging') : incoming ? 'Incoming call' : 'Call the GM'}
          </div>
          <div className="text-lg font-bold leading-tight truncate">{persona.name}</div>
          <div className="text-xs text-[var(--text-sec)] truncate">
            GM, {ctx.ai.name} · {persona.archetypeLabel}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {live && <span className="font-mono text-sm tabular-nums text-[var(--text-sec)]">{fmtClock(elapsedMs)}</span>}
          <button
            onClick={close}
            className="min-h-11 min-w-11 rounded-lg text-[var(--text-sec)] hover:bg-[var(--bg-hover)] text-xl leading-none"
            aria-label="Close call panel"
          >
            ×
          </button>
        </div>
      </div>

      {/* Patience + terms */}
      {session && (
        <div className="px-4 py-3 border-b border-[var(--border)] space-y-2 bg-[var(--bg)]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-sec)] uppercase tracking-wide">Patience</span>
            <span className="flex gap-1" aria-label={`Patience ${session.patience} of ${persona.startingPatience}`}>
              {Array.from({ length: persona.startingPatience }, (_, i) => (
                <span key={i} className={`h-2 w-5 rounded-full ${i < session.patience ? (session.patience <= 1 ? 'bg-amber-500' : 'bg-green-500') : 'bg-[var(--border)]'}`} />
              ))}
            </span>
          </div>
          <TermsCard ctx={ctx} offer={offer} verdict={session.lastVerdict} />
        </div>
      )}

      {/* Confirm card */}
      {confirmOffer && (
        <ConfirmCard ctx={ctx} offer={confirmOffer} userCapRoom={ctx.user.capRoom} sheds={userTeam ? salaryOnBooks(userTeam, useGameStore.getState().players, confirmOffer.sendPlayerIds) : 0} userTeamName={userTeam?.abbreviation ?? 'You'} onConfirm={confirmTrade} onDismiss={dismissConfirm} />
      )}

      {/* Body */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
        {status === 'ready' && (
          <div className="space-y-4 py-2">
            {incoming ? (
              <p className="text-sm">
                {persona.name} is calling about the trade offer the {ctx.ai.name} sent you. Hear the pitch, push back, or ask for more. The trade engine judges every change, and nothing happens until you tap Confirm.
              </p>
            ) : (
              <p className="text-sm">
                Pitch a trade to {persona.name} and negotiate it out loud. The trade engine judges every offer, and nothing happens until you tap Confirm.
              </p>
            )}
            {openingOffer && !incoming && <p className="text-xs text-[var(--text-sec)]">The deal in your trade builder goes on the table as your opening offer.</p>}
            {showNotice && (
              <p className="text-xs text-[var(--text-sec)] bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3">
                This conversation is processed by an AI voice provider and is not recorded by BS Football. The GM is a fictional character.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button onClick={() => startCall('voice')} className={`min-h-11 px-5 rounded-lg text-white text-sm font-bold ${incoming ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                {incoming ? 'Answer' : 'Call'}
              </button>
              <button onClick={() => startCall('text')} className="min-h-11 px-5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold hover:bg-[var(--bg-hover)]">
                {incoming ? 'Answer by text' : 'Type instead'}
              </button>
            </div>
            <p className="text-[11px] text-[var(--text-sec)]">Calls last up to 4 minutes.</p>
          </div>
        )}
        {status === 'connecting' && <p className="text-sm text-[var(--text-sec)]">Dialing…</p>}
        {lines.map(l => (
          <div key={l.key} className={l.who === 'you' ? 'flex justify-end' : l.who === 'gm' ? 'flex justify-start' : 'text-center'}>
            {l.who === 'system' ? (
              <span className="text-[11px] text-[var(--text-sec)]">{l.text}</span>
            ) : (
              <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${l.who === 'you' ? 'bg-blue-600 text-white' : 'bg-[var(--bg)] border border-[var(--border)]'}`}>
                {tidyTranscript(l.text)}
              </span>
            )}
          </div>
        ))}
        {tradeNote && <p className="text-center text-xs font-semibold text-[var(--text-sec)]">{tradeNote}</p>}
        {status === 'ended' && (
          <div className="text-center space-y-2 pt-2">
            <p className="text-sm font-semibold">{endLine(session, persona)}</p>
            <button onClick={close} className="min-h-11 px-5 rounded-lg border border-[var(--border)] text-sm font-semibold hover:bg-[var(--bg-hover)]">
              {incoming ? 'Back to the offer' : 'Back to the trade builder'}
            </button>
          </div>
        )}
        {status === 'error' && (
          <div className="space-y-3 py-2">
            <p className="text-sm text-red-600">{error}</p>
            {errorCode === 'premium_required' ? (
              <Link href={pricingHref('gm_call')} onClick={() => track('gm_call_upsell_click', { from: 'error' })} className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold hover:bg-blue-700">
                See Premium
              </Link>
            ) : errorCode === 'sign_in' ? (
              <Link href={loginHref('gm_call')} className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold hover:bg-blue-700">Sign in</Link>
            ) : errorCode !== 'daily_limit' && errorCode !== 'phones_busy' ? (
              <button onClick={() => setStatus('ready')} className="min-h-11 px-4 rounded-lg border border-[var(--border)] text-sm font-semibold hover:bg-[var(--bg-hover)]">Try again</button>
            ) : null}
          </div>
        )}
      </div>

      {/* Controls */}
      {live && (
        <div className="border-t border-[var(--border)] p-3 space-y-2">
          <form
            onSubmit={e => { e.preventDefault(); sendTyped(); }}
            className="flex gap-2"
          >
            <input
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder={mode === 'voice' ? 'Or type to the GM…' : 'Type your offer…'}
              maxLength={500}
              className="flex-1 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
            />
            <button type="submit" disabled={!typed.trim()} className="min-h-11 px-4 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">
              Send
            </button>
          </form>
          <div className="flex gap-2">
            {mode === 'voice' && (
              <button onClick={toggleMute} className="flex-1 min-h-11 rounded-lg border border-[var(--border)] text-sm font-semibold hover:bg-[var(--bg-hover)]">
                {muted ? 'Unmute' : 'Mute'}
              </button>
            )}
            <button onClick={hangUp} className="flex-1 min-h-11 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700">
              Hang up
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function endLine(session: CallSession | null, persona: GmPersona): string {
  switch (session?.outcome) {
    case 'deal': return 'Deal done.';
    case 'gm_hung_up': return `${persona.name} hung up. They won't take your calls again this week.`;
    case 'time_limit': return 'Out of time on this call.';
    case 'error': return 'The call dropped.';
    default: return 'Call ended.';
  }
}

function describe(ctx: CallContext, offer: TradeOffer) {
  const name = (side: 'user' | 'ai', id: string) => {
    const p = ctx[side].players.find(x => x.id === id);
    return p ? `${p.position} ${p.name}` : id;
  };
  const pick = (side: 'user' | 'ai', id: string) => ctx[side].picks.find(x => x.id === id)?.label ?? id;
  return {
    send: [...offer.sendPlayerIds.map(id => name('user', id)), ...offer.sendPickIds.map(id => pick('user', id))],
    get: [...offer.receivePlayerIds.map(id => name('ai', id)), ...offer.receivePickIds.map(id => pick('ai', id))],
  };
}

const VERDICT_LABEL: Record<string, { text: string; cls: string }> = {
  accept: { text: 'Works for them', cls: 'bg-green-50 text-green-700 border-green-200' },
  close: { text: 'Close', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  far: { text: 'Well short', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  insulting: { text: 'Lowball', cls: 'bg-red-50 text-red-700 border-red-200' },
  blocked: { text: "Can't happen", cls: 'bg-gray-100 text-gray-700 border-gray-200' },
};

function TermsCard({ ctx, offer, verdict }: { ctx: CallContext; offer: TradeOffer | null; verdict: string | null }) {
  if (!offer) return <p className="text-xs text-[var(--text-sec)]">No offer on the table yet.</p>;
  const { send, get } = describe(ctx, offer);
  const v = verdict ? VERDICT_LABEL[verdict] : null;
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
      <div className="flex items-center justify-between mb-2">
        <span className="font-semibold uppercase tracking-wide text-[var(--text-sec)]">On the table</span>
        {v && <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${v.cls}`}>{v.text}</span>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-[var(--text-sec)] mb-1">You send</div>
          {send.length ? send.map(s => <div key={s} className="font-medium">{s}</div>) : <div className="text-[var(--text-sec)]">Nothing</div>}
        </div>
        <div>
          <div className="text-[var(--text-sec)] mb-1">You get</div>
          {get.length ? get.map(s => <div key={s} className="font-medium">{s}</div>) : <div className="text-[var(--text-sec)]">Nothing</div>}
        </div>
      </div>
    </div>
  );
}

function ConfirmCard({ ctx, offer, userCapRoom, sheds, userTeamName, onConfirm, onDismiss }: {
  ctx: CallContext; offer: TradeOffer; userCapRoom: number; sheds: number; userTeamName: string; onConfirm: () => void; onDismiss: () => void;
}) {
  const { send, get } = describe(ctx, offer);
  const incoming = offer.receivePlayerIds.reduce((sum, id) => sum + (ctx.ai.players.find(p => p.id === id)?.salary ?? 0), 0);
  const capAfter = Math.round((userCapRoom + sheds - incoming) * 10) / 10;
  return (
    <div className="mx-4 my-3 rounded-xl border-2 border-green-500 bg-green-50 p-4 text-sm space-y-2">
      <div className="font-bold text-green-800">{"They'll do it. Confirm the trade?"}</div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div><div className="text-green-800/70">{userTeamName} sends</div>{send.map(s => <div key={s} className="font-medium">{s}</div>)}</div>
        <div><div className="text-green-800/70">{userTeamName} gets</div>{get.map(s => <div key={s} className="font-medium">{s}</div>)}</div>
      </div>
      <div className={`text-xs ${capAfter < 0 ? 'text-red-600 font-semibold' : 'text-green-800/80'}`}>
        Cap space after: ${capAfter}M
      </div>
      <div className="flex gap-2 pt-1">
        <button onClick={onConfirm} className="flex-1 min-h-11 rounded-lg bg-green-600 text-white font-bold hover:bg-green-700">Confirm trade</button>
        <button onClick={onDismiss} className="min-h-11 px-4 rounded-lg border border-green-300 bg-white text-green-800 font-semibold hover:bg-green-100">Not yet</button>
      </div>
    </div>
  );
}
