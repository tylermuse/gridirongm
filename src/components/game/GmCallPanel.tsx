'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore } from '@/lib/engine/store';
import type { TradeOffer } from '@/lib/engine/tradeEvaluator';
import { connect, type RealtimeConnection, type RealtimeServerEvent } from '@/lib/gmCall/realtimeClient';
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

  const setSession = useCallback((s: CallSession) => {
    sessionRef.current = s;
    setSessionState(s);
  }, []);

  const track = useCallback((event: string, props: Record<string, unknown> = {}) => {
    trackEvent(event, { mode: modeRef.current, tier, call_id: callIdRef.current, team_id: counterpartTeamId, direction, ...props });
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
      track('gm_call_end', { outcome, duration_s: durationS, offers, latency_ms_p50: median(latenciesRef.current) });
    }
    if (outcome === 'gm_hung_up') markTeamHungUp(counterpartTeamId, weekKey);
    setStatus('ended');
  }, [teardown, setSession, track, counterpartTeamId, weekKey]);

  /** Asks the GM for one last line, then closes after it (or after a grace period). */
  const signOff = useCallback((instructions: string) => {
    const conn = connRef.current;
    closingRef.current = true;
    if (!conn) { finish('gm'); return; }
    conn.send({
      type: 'conversation.item.create',
      item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: instructions }] },
    });
    conn.send({ type: 'response.create', response: { tool_choice: 'none' } });
    timersRef.current.push(setTimeout(() => finish('gm'), SIGN_OFF_GRACE_MS));
  }, [finish]);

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

  const runTool = useCallback((ev: RealtimeServerEvent) => {
    const callId = String(ev.call_id ?? '');
    const name = String(ev.name ?? '');
    const conn = connRef.current;
    const s = sessionRef.current;
    if (!callId || !conn || !s || !ctx || handledCallIdsRef.current.has(callId)) return;
    handledCallIdsRef.current.add(callId);
    if (turnRef.current && name !== 'end_call') turnRef.current.usedTradeTool = true;

    const { session: next, output } = handleToolCall(s, name, ev.arguments, useGameStore.getState(), ctx);
    setSession(next);
    conn.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    pendingToolOutputsRef.current += 1;

    if (name === 'set_offer' && typeof output.verdict === 'string') {
      track('gm_call_offer', { verdict: output.verdict, offer_number: next.offersMade });
      setTradeNote(null);
    }
    if (name === 'request_confirmation' && output.result === 'shown') track('gm_call_confirm_shown', { offer_number: next.offersMade });
    // The GM ended it (end_call, or set_offer ran out of patience): the reply to this result is the goodbye.
    if (next.outcome && !s.outcome) closingRef.current = true;
  }, [ctx, setSession, track]);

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
      case 'error': {
        const msg = (ev.error as { message?: string } | undefined)?.message ?? 'Unknown error';
        console.warn('[gm-call] provider error:', msg);
        break;
      }
    }
  }, [finish, maybeJudgeTurn, runTool, startCallerTurn, upsertLine]);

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
      const res = await fetch('/api/gm-call/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: callMode, persona, context: ctx, openingOffer, direction: incoming ? 'incoming' : 'outgoing' }),
      });
      const json = await res.json().catch(() => ({})) as { key?: string; callId?: string; error?: string };
      if (!res.ok || !json.key || !json.callId) {
        const code = json.error ?? 'connect_failed';
        if (code === 'daily_limit' || code === 'phones_busy') track('gm_call_cap_hit', { reason: code });
        else track('gm_call_connect_failed', { reason: code });
        teardown();
        setErrorCode(code);
        setError(ERROR_TEXT[code] ?? "Couldn't reach the GM. Try again in a moment.");
        setStatus('error');
        return;
      }
      callIdRef.current = json.callId;

      const conn = await connect({
        key: json.key,
        micStream: mic,
        onEvent: handleEvent,
        onRemoteStream: stream => {
          if (audioElRef.current) {
            audioElRef.current.srcObject = stream;
            audioElRef.current.play().catch(() => {});
          }
        },
        onDisconnect: () => finish('error'),
      });
      connRef.current = conn;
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
    startCallerTurn(text);
    speechStoppedAtRef.current = null;
    conn.sendText(text);
    setTyped('');
  }, [typed, upsertLine, startCallerTurn]);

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
      conn?.send({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: `The league office blocked the trade: ${result.reason ?? 'it is not allowed'}. Tell the caller in one line and keep negotiating.` }] },
      });
      conn?.send({ type: 'response.create' });
    }
  }, [onConfirmTrade, setSession, track, signOff, finish]);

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
        <ConfirmCard ctx={ctx} offer={confirmOffer} userCapRoom={ctx.user.capRoom} userTeamName={userTeam?.abbreviation ?? 'You'} onConfirm={confirmTrade} onDismiss={dismissConfirm} />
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
                {l.text}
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

function ConfirmCard({ ctx, offer, userCapRoom, userTeamName, onConfirm, onDismiss }: {
  ctx: CallContext; offer: TradeOffer; userCapRoom: number; userTeamName: string; onConfirm: () => void; onDismiss: () => void;
}) {
  const { send, get } = describe(ctx, offer);
  const salary = (side: 'user' | 'ai', ids: string[]) => ids.reduce((sum, id) => sum + (ctx[side].players.find(p => p.id === id)?.salary ?? 0), 0);
  const capAfter = Math.round((userCapRoom + salary('user', offer.sendPlayerIds) - salary('ai', offer.receivePlayerIds)) * 10) / 10;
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
