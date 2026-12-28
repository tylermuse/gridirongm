'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { connect, type RealtimeConnection, type RealtimeServerEvent } from '@/lib/gmCall/realtimeClient';
import { connectLive, liveFunctionCall } from '@/lib/gmCall/liveClient';
import { connectEleven, elevenToolCall, stripAudioTags } from '@/lib/gmCall/elevenClient';
import {
  DEFAULT_ELEVEN_LLM,
  DEFAULT_ELEVEN_SPEED,
  DEFAULT_ELEVEN_TTS,
  DEFAULT_ELEVEN_VOICE,
  ELEVEN_LLMS,
  ELEVEN_MODEL,
  ELEVEN_SPEEDS,
  ELEVEN_TTS_MODELS,
  ELEVEN_TTS_NOTES,
  ELEVEN_USD_PER_MINUTE,
  ELEVEN_VOICES,
  elevenTakesSpeed,
  isElevenModel,
  type ElevenLlm,
  type ElevenTtsModel,
  type ElevenVoiceId,
} from '@/lib/gmCall/elevenSpike';
import { GM_VOICE_SPEED, GM_VOICE_SPEEDS } from '@/lib/gmCall/constants';
import {
  DEFAULT_LIVE_VOICE,
  LIVE_BACKEND_MODEL,
  LIVE_MODEL,
  LIVE_VOICES,
  LIVE_VOICE_NOTES,
  isLiveModel,
  type LiveEagerness,
  type LiveVoice,
} from '@/lib/gmCall/liveSpike';
import {
  GM_ASSETS,
  OPENING_OFFER,
  SPIKE_GM,
  SPIKE_MAX_CALL_MS,
  SPIKE_USER_TEAM,
  STARTING_PATIENCE,
  USER_ASSETS,
  assetLabel,
  median,
  stubSetOffer,
  type ReasoningEffort,
  type SetOfferResult,
  type SpikeOffer,
  type TurnDetectionMode,
} from '@/lib/gmCall/spike';

// ── Latency measurement ─────────────────────────────────────────────────────
// "Your last word": the last moment the mic was above speaking level before
// the provider's end-of-speech signal (input_audio_buffer.speech_stopped).
// "GM's voice": the first audible frame of the reply arriving in this tab,
// read off the remote audio track (what reaches the speakers, minus the
// output device's own few ms). Both use performance.now().
const POLL_MS = 10;
const MIC_SPEAKING_RMS = 0.015;
const REMOTE_AUDIBLE_RMS = 0.01;
/** The GM's track must be silent this long before the next sound counts as a
 *  new reply, so a pause between words in a reply still playing doesn't. */
const REMOTE_QUIET_MS = 250;
/** A turn with no reply inside this window is dropped from the stats. */
const TURN_TIMEOUT_MS = 20_000;

type CallStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error';

interface ModelOptions {
  defaultModel: string;
  flagship: string;
  mini: string;
  options: string[];
  voices: string[];
  defaultVoice: string;
}

interface TurnRecord {
  n: number;
  key: number;
  callNo: number;
  model: string;
  kind: 'voice' | 'typed';
  /** Your last word (or the moment you hit Send) → first audible GM audio. */
  perceivedMs: number | null;
  /** Provider end-of-speech signal → first audible GM audio (spec §8 metric). */
  vadMs: number | null;
  /** Your last word → provider end-of-speech signal. */
  vadWaitMs: number | null;
  /** Offer turns: your last word → the GM starts the reply that follows set_offer. */
  verdictMs: number | null;
  tool: boolean;
}

interface PendingTurn {
  key: number;
  kind: 'voice' | 'typed';
  tStart: number;
  localEnd: number | null;
  tool: boolean;
  /** The GM's track has been silent for REMOTE_QUIET_MS since tStart, so the next sound is the reply. */
  sawQuiet: boolean;
  verdictMs: number | null;
}

/** The moment a turn's clock starts: your last word, or the moment you hit Send. */
interface TurnAnchor {
  key: number;
  at: number;
}

interface Line {
  key: string;
  who: 'you' | 'gm' | 'system';
  text: string;
}

interface CallStats {
  connectMs: number | null;
  pickupMs: number | null;
  mintMs: number | null;
  inputTokens: number;
  outputTokens: number;
  responses: number;
  /** GPT-Live and ElevenLabs bill the call by time; null on a Realtime call. */
  voiceSeconds: number | null;
  /** What a minute of that time costs. */
  usdPerMinute: number | null;
}

const EMPTY_STATS: CallStats = { connectMs: null, pickupMs: null, mintMs: null, inputTokens: 0, outputTokens: 0, responses: 0, voiceSeconds: null, usdPerMinute: null };
/** GPT-Live's listed rate for active voice time. */
const LIVE_USD_PER_MINUTE = 0.05;

/** GPT-Live has no end-of-speech event, so a reply is timed off the audio alone:
 *  the GM starting to speak this soon after your last word counts as the reply to it. */
const LIVE_REPLY_WINDOW_MS = 12_000;
/** Your mic must have been quiet this long for the GM's next sound to count as a reply, not talk-over. */
const LIVE_MIN_GAP_MS = 120;

function rms(analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

function fmtMs(ms: number | null): string {
  return ms == null ? '–' : `${ms.toLocaleString()} ms`;
}

function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const VERDICT_STYLE: Record<string, string> = {
  accept: 'bg-green-50 text-green-700 border-green-200',
  close: 'bg-amber-50 text-amber-700 border-amber-200',
  far: 'bg-orange-50 text-orange-700 border-orange-200',
  insulting: 'bg-red-50 text-red-700 border-red-200',
  blocked: 'bg-gray-100 text-gray-700 border-gray-200',
};

export function GmCallSpike() {
  const [opts, setOpts] = useState<ModelOptions | null>(null);
  const [optsError, setOptsError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [voice, setVoice] = useState('');
  const [turnDetection, setTurnDetection] = useState<TurnDetectionMode>('semantic_vad');
  const [reasoning, setReasoning] = useState<ReasoningEffort>('low');
  const [speed, setSpeed] = useState<number>(GM_VOICE_SPEED);
  const [liveVoice, setLiveVoice] = useState<LiveVoice>(DEFAULT_LIVE_VOICE);
  const [eagerness, setEagerness] = useState<LiveEagerness>('medium');
  const [elVoice, setElVoice] = useState<ElevenVoiceId>(DEFAULT_ELEVEN_VOICE);
  const [elTts, setElTts] = useState<ElevenTtsModel>(DEFAULT_ELEVEN_TTS);
  const [elSpeed, setElSpeed] = useState<number>(DEFAULT_ELEVEN_SPEED);
  const [elLlm, setElLlm] = useState<ElevenLlm>(DEFAULT_ELEVEN_LLM);

  const [status, setStatus] = useState<CallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micMode, setMicMode] = useState<'voice' | 'typed'>('voice');
  const [muted, setMuted] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState('');
  const [turns, setTurns] = useState<TurnRecord[]>([]);
  const [stats, setStats] = useState<CallStats>(EMPTY_STATS);
  const [offer, setOffer] = useState<SpikeOffer>(OPENING_OFFER);
  const [lastResult, setLastResult] = useState<SetOfferResult | null>(null);
  const [patience, setPatience] = useState(STARTING_PATIENCE);
  const [eventLog, setEventLog] = useState<string[]>([]);

  const connRef = useRef<RealtimeConnection | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const remoteAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const limitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastVoiceAtRef = useRef(0);
  /** When the GM's track last went silent; null while audible. */
  const remoteQuietSinceRef = useRef<number | null>(0);
  const pendingRef = useRef<PendingTurn | null>(null);
  const pickupStartRef = useRef<number | null>(null);
  const callStartRef = useRef(0);
  const callNoRef = useRef(0);
  const turnNoRef = useRef(0);
  const modelRef = useRef('');
  const patienceRef = useRef(STARTING_PATIENCE);
  const handledCallsRef = useRef(new Set<string>());
  const typedNoRef = useRef(0);
  const rmsBufRef = useRef(new Float32Array(512));
  const turnKeyRef = useRef(0);
  const anchorRef = useRef<TurnAnchor | null>(null);
  /** set_offer answered; waiting for the reply that carries the verdict to start playing. */
  const verdictWaitRef = useRef<(TurnAnchor & { toolResponseId: string }) | null>(null);
  const liveLineRef = useRef<{ who: 'you' | 'gm' | null; n: number }>({ who: null, n: 0 });
  /** The backend's pass after set_offer's result has completed. */
  const liveResultSentRef = useRef(false);
  const hangUpRef = useRef<(why?: string) => void>(() => {});
  // GPT-Live timing, read off the audio (see LIVE_REPLY_WINDOW_MS).
  const liveRef = useRef(false);
  const remoteWasAudibleRef = useRef(false);
  /** You have spoken since the GM last started a reply. */
  const liveSpokeRef = useRef(false);
  /** set_offer was called by this backend response; the verdict is the GM's first words after a later one completes. */
  const liveVerdictRef = useRef<{ toolResponseId: string } | null>(null);
  /** The backend response in flight (from its nested response.created). */
  const liveResponseIdRef = useRef('');
  // ElevenLabs: replies are timed off the audio like GPT-Live (liveRef is set for both).
  const elevenRef = useRef(false);
  const elevenLineRef = useRef({ n: 0, gmKey: '' });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/gm-call-spike')
      .then(async res => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setOptsError(json.error ?? `Failed to load (${res.status})`);
          return;
        }
        setOpts(json as ModelOptions);
        setModel((json as ModelOptions).defaultModel);
        setVoice((json as ModelOptions).defaultVoice);
      })
      .catch(() => { if (!cancelled) setOptsError('Failed to reach the spike API'); });
    return () => { cancelled = true; };
  }, []);

  const logEvent = useCallback((ev: RealtimeServerEvent) => {
    // Streaming deltas would flood the log; everything else is kept.
    if (ev.type.endsWith('.delta')) return;
    const t = ((performance.now() - callStartRef.current) / 1000).toFixed(2);
    const rid = typeof ev.response_id === 'string' ? `  ${ev.response_id.slice(-6)}` : '';
    // GPT-Live wraps the backend model's events: show the inner type.
    const inner = ev.type === 'response.event' ? (ev.event as { type?: string } | undefined)?.type ?? '' : '';
    if (inner.endsWith('.delta')) return;
    setEventLog(prev => [`${t}s  ${ev.type}${inner ? ` › ${inner}` : ''}${rid}`, ...prev].slice(0, 300));
  }, []);

  const upsertLine = useCallback((key: string, who: Line['who'], text: string, mode: 'set' | 'append' = 'set') => {
    setLines(prev => {
      const i = prev.findIndex(l => l.key === key);
      if (i === -1) return [...prev, { key, who, text }];
      const next = [...prev];
      next[i] = { ...next[i], text: mode === 'append' ? next[i].text + text : text };
      return next;
    });
  }, []);

  const teardown = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (clockRef.current) clearInterval(clockRef.current);
    if (limitRef.current) clearTimeout(limitRef.current);
    pollRef.current = clockRef.current = limitRef.current = null;
    connRef.current?.close();
    connRef.current = null;
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    micAnalyserRef.current = remoteAnalyserRef.current = null;
    if (audioElRef.current) audioElRef.current.srcObject = null;
    pendingRef.current = null;
    anchorRef.current = verdictWaitRef.current = null;
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', teardown);
    return () => {
      window.removeEventListener('pagehide', teardown);
      teardown();
    };
  }, [teardown]);

  const hangUp = useCallback((why?: string) => {
    teardown();
    setStatus('ended');
    if (why) upsertLine(`sys:end:${callNoRef.current}`, 'system', why);
  }, [teardown, upsertLine]);
  useEffect(() => { hangUpRef.current = hangUp; }, [hangUp]);

  const finishTurn = useCallback((p: PendingTurn, now: number) => {
    const n = ++turnNoRef.current;
    const rec: TurnRecord = {
      n,
      key: p.key,
      callNo: callNoRef.current,
      model: modelRef.current,
      kind: p.kind,
      perceivedMs: p.kind === 'typed' ? Math.round(now - p.tStart) : p.localEnd != null ? Math.round(now - p.localEnd) : null,
      vadMs: p.kind === 'voice' ? Math.round(now - p.tStart) : null,
      vadWaitMs: p.kind === 'voice' && p.localEnd != null ? Math.round(p.tStart - p.localEnd) : null,
      verdictMs: p.verdictMs,
      tool: p.tool,
    };
    setTurns(prev => [...prev, rec]);
  }, []);

  const poll = useCallback(() => {
    const now = performance.now();
    const ctxBuf = rmsBufRef.current;
    if (micAnalyserRef.current && rms(micAnalyserRef.current, ctxBuf) > MIC_SPEAKING_RMS) lastVoiceAtRef.current = now;
    const remote = remoteAnalyserRef.current ? rms(remoteAnalyserRef.current, ctxBuf) : 0;
    const audible = remote >= REMOTE_AUDIBLE_RMS;
    if (audible) remoteQuietSinceRef.current = null;
    else if (remoteQuietSinceRef.current == null) remoteQuietSinceRef.current = now;

    if (pickupStartRef.current != null && audible) {
      const pickupMs = Math.round(now - pickupStartRef.current);
      pickupStartRef.current = null;
      setStats(s => ({ ...s, pickupMs }));
    }

    if (liveRef.current) {
      const micActive = now - lastVoiceAtRef.current < POLL_MS * 2;
      if (micActive && !audible) liveSpokeRef.current = true;
      const onset = audible && !remoteWasAudibleRef.current;
      remoteWasAudibleRef.current = audible;
      const gap = now - lastVoiceAtRef.current;
      if (onset && liveSpokeRef.current && gap >= LIVE_MIN_GAP_MS && gap <= LIVE_REPLY_WINDOW_MS) {
        liveSpokeRef.current = false;
        const key = ++turnKeyRef.current;
        anchorRef.current = { key, at: lastVoiceAtRef.current };
        const n = ++turnNoRef.current;
        setTurns(prev => [...prev, {
          n, key, callNo: callNoRef.current, model: modelRef.current, kind: 'voice',
          perceivedMs: Math.round(gap), vadMs: null, vadWaitMs: null, verdictMs: null, tool: false,
        }]);
      }
      return;
    }

    const p = pendingRef.current;
    if (!p) return;
    if (now - p.tStart > TURN_TIMEOUT_MS) {
      pendingRef.current = null;
      return;
    }
    const quietSince = remoteQuietSinceRef.current;
    if (!p.sawQuiet) {
      if (quietSince != null && now - quietSince >= REMOTE_QUIET_MS) p.sawQuiet = true;
    } else if (audible) {
      pendingRef.current = null;
      finishTurn(p, now);
    }
  }, [finishTurn]);

  const handleToolCall = useCallback((ev: RealtimeServerEvent) => {
    const callId = String(ev.call_id ?? '');
    if (!callId || handledCallsRef.current.has(callId)) return;
    handledCallsRef.current.add(callId);
    const anchor = anchorRef.current;
    if (pendingRef.current) pendingRef.current.tool = true;
    // ElevenLabs can call the tool before the turn has a row: it is marked when the verdict plays.
    else if (anchor && !elevenRef.current) setTurns(prev => prev.map(t => (t.key === anchor.key ? { ...t, tool: true } : t)));
    if (anchor && !liveRef.current) verdictWaitRef.current = { ...anchor, toolResponseId: String(ev.response_id ?? '') };
    if (liveRef.current) {
      liveVerdictRef.current = { toolResponseId: liveResponseIdRef.current };
      liveResultSentRef.current = false;
    }

    if (ev.name !== 'set_offer') {
      connRef.current?.sendToolResult(callId, { error: `Unknown tool ${String(ev.name)}` });
      return;
    }
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(String(ev.arguments ?? '{}')); } catch { /* treated as empty */ }
    const outcome = stubSetOffer(args, patienceRef.current);
    patienceRef.current = outcome.patience;
    setPatience(outcome.patience);
    if (outcome.offer) setOffer(outcome.offer);
    setLastResult(outcome.result);
    connRef.current?.sendToolResult(callId, outcome.result);
  }, []);

  const handleEvent = useCallback((ev: RealtimeServerEvent) => {
    logEvent(ev);
    const now = performance.now();
    switch (ev.type) {
      case 'input_audio_buffer.speech_started':
        // Speaking again before a reply landed: that pause was mid-sentence
        // (or a barge-in that cut the reply off).
        pendingRef.current = null;
        verdictWaitRef.current = null;
        break;
      case 'input_audio_buffer.speech_stopped': {
        const last = lastVoiceAtRef.current;
        const localEnd = last > 0 && now - last < 5000 ? last : null;
        const key = ++turnKeyRef.current;
        anchorRef.current = { key, at: localEnd ?? now };
        pendingRef.current = {
          key,
          kind: 'voice',
          tStart: now,
          localEnd,
          tool: false,
          sawQuiet: false,
          verdictMs: null,
        };
        if (ev.item_id) upsertLine(`u:${String(ev.item_id)}`, 'you', '…');
        break;
      }
      case 'conversation.item.input_audio_transcription.completed':
        upsertLine(`u:${String(ev.item_id)}`, 'you', String(ev.transcript ?? '').trim() || '(inaudible)');
        break;
      case 'response.output_audio_transcript.delta':
        upsertLine(`g:${String(ev.item_id)}`, 'gm', String(ev.delta ?? ''), 'append');
        break;
      case 'response.output_audio_transcript.done':
        upsertLine(`g:${String(ev.item_id)}`, 'gm', String(ev.transcript ?? ''));
        break;
      case 'response.function_call_arguments.done':
        handleToolCall(ev);
        break;
      // ── GPT-Live ──
      case 'session.input_transcript.delta':
        // No turn ids on Live: a line runs until the other side speaks.
        if (liveLineRef.current.who !== 'you') liveLineRef.current = { who: 'you', n: liveLineRef.current.n + 1 };
        upsertLine(`lu:${callNoRef.current}:${liveLineRef.current.n}`, 'you', String(ev.delta ?? ''), 'append');
        break;
      case 'session.output_transcript.delta': {
        if (liveLineRef.current.who !== 'gm') liveLineRef.current = { who: 'gm', n: liveLineRef.current.n + 1 };
        upsertLine(`lg:${callNoRef.current}:${liveLineRef.current.n}`, 'gm', String(ev.delta ?? ''), 'append');
        // The GM's first words after the front office answered: the verdict.
        // Timed off the transcript, which can trail the audio a little: read it as approximate.
        if (liveVerdictRef.current && liveResultSentRef.current) {
          liveVerdictRef.current = null;
          liveResultSentRef.current = false;
          const key = turnKeyRef.current;
          const gap = now - lastVoiceAtRef.current;
          const ms = lastVoiceAtRef.current > 0 && gap < 30_000 ? Math.round(gap) : null;
          setTurns(prev => prev.map(t => (t.key === key ? { ...t, tool: true, verdictMs: ms } : t)));
        }
        break;
      }
      case 'response.event': {
        const call = liveFunctionCall(ev);
        if (call) handleToolCall({ type: 'response.event', ...call });
        const inner = ev.event as { type?: string; response?: { id?: string; usage?: { input_tokens?: number; output_tokens?: number } } } | undefined;
        if (inner?.type === 'response.created') liveResponseIdRef.current = inner.response?.id ?? '';
        if (inner?.type === 'response.completed') {
          // The pass after the one that called set_offer carries the verdict to the voice model.
          const w = liveVerdictRef.current;
          if (w && inner.response?.id !== w.toolResponseId) liveResultSentRef.current = true;
          const usage = inner.response?.usage;
          setStats(s => ({
            ...s,
            responses: s.responses + 1,
            inputTokens: s.inputTokens + (usage?.input_tokens ?? 0),
            outputTokens: s.outputTokens + (usage?.output_tokens ?? 0),
          }));
        }
        break;
      }
      case 'session.usage.updated': {
        const seconds = (ev.usage as { seconds?: number } | undefined)?.seconds;
        if (typeof seconds === 'number') setStats(s => ({ ...s, voiceSeconds: seconds }));
        break;
      }
      case 'session.closed':
        if (connRef.current) hangUpRef.current('The session closed.');
        break;
      // ── ElevenLabs ──
      case 'eleven.user_transcript': {
        const text = String((ev.user_transcription_event as { user_transcript?: string } | undefined)?.user_transcript ?? '').trim();
        if (text) upsertLine(`eu:${callNoRef.current}:${++elevenLineRef.current.n}`, 'you', text);
        break;
      }
      case 'eleven.agent_response': {
        const text = stripAudioTags(String((ev.agent_response_event as { agent_response?: string } | undefined)?.agent_response ?? ''));
        if (!text) break;
        const key = `eg:${callNoRef.current}:${++elevenLineRef.current.n}`;
        elevenLineRef.current.gmKey = key;
        upsertLine(key, 'gm', text);
        break;
      }
      case 'eleven.agent_response_correction': {
        // You talked over the GM: this is the part of the line that was actually said.
        const said = stripAudioTags(String((ev.agent_response_correction_event as { corrected_agent_response?: string } | undefined)?.corrected_agent_response ?? ''));
        if (said && elevenLineRef.current.gmKey) upsertLine(elevenLineRef.current.gmKey, 'gm', `${said} …`);
        break;
      }
      case 'eleven.client_tool_call': {
        const call = elevenToolCall(ev);
        if (!call) break;
        handleToolCall({ type: ev.type, call_id: call.call_id, name: call.name, arguments: call.arguments });
        break;
      }
      case 'eleven.closed':
        // ElevenLabs ended the call. Its reason is the useful part (a refused voice or model, the time limit, no credits).
        if (connRef.current) hangUpRef.current(`ElevenLabs ended the call${ev.reason ? `: ${String(ev.reason)}` : ` (code ${String(ev.code)})`}.`);
        break;
      case 'eleven.verdict_audio': {
        // The first audio queued after set_offer was answered: the GM giving the verdict.
        const at = Number(ev.at);
        const gap = at - lastVoiceAtRef.current;
        const ms = lastVoiceAtRef.current > 0 && gap > 0 && gap < 30_000 ? Math.round(gap) : null;
        // Applied once the audio is out, so the turn's row (made when the GM is first heard) exists.
        setTimeout(() => {
          const key = turnKeyRef.current;
          setTurns(prev => prev.map(t => (t.key === key ? { ...t, tool: true, verdictMs: ms } : t)));
        }, Math.max(0, at - performance.now()) + 250);
        break;
      }
      case 'output_audio_buffer.started': {
        // The server starts playing a response. The first one after a
        // set_offer result is the GM giving the verdict.
        const w = verdictWaitRef.current;
        if (w && ev.response_id !== w.toolResponseId) {
          verdictWaitRef.current = null;
          const ms = Math.round(now - w.at);
          const p = pendingRef.current;
          if (p && p.key === w.key) p.verdictMs = ms;
          else setTurns(prev => prev.map(t => (t.key === w.key ? { ...t, verdictMs: ms } : t)));
        }
        break;
      }
      case 'response.done': {
        const usage = (ev.response as { usage?: { input_tokens?: number; output_tokens?: number } } | undefined)?.usage;
        setStats(s => ({
          ...s,
          responses: s.responses + 1,
          inputTokens: s.inputTokens + (usage?.input_tokens ?? 0),
          outputTokens: s.outputTokens + (usage?.output_tokens ?? 0),
        }));
        break;
      }
      case 'error': {
        const msg = (ev.error as { message?: string } | undefined)?.message ?? 'Unknown provider error';
        upsertLine(`sys:err:${now}`, 'system', `Provider error: ${msg}`);
        break;
      }
    }
  }, [handleToolCall, logEvent, upsertLine]);

  const startCall = useCallback(async () => {
    if (status === 'connecting' || status === 'live') return;
    setError(null);
    setStatus('connecting');
    setLines([]);
    setEventLog([]);
    setStats(EMPTY_STATS);
    setOffer(OPENING_OFFER);
    setLastResult(null);
    setPatience(STARTING_PATIENCE);
    setMuted(false);
    setElapsedMs(0);
    patienceRef.current = STARTING_PATIENCE;
    handledCallsRef.current = new Set();
    pendingRef.current = null;
    anchorRef.current = verdictWaitRef.current = null;
    pickupStartRef.current = null;
    remoteQuietSinceRef.current = 0;
    lastVoiceAtRef.current = 0;
    callNoRef.current += 1;
    modelRef.current = model;
    const useLive = isLiveModel(model);
    const useEleven = isElevenModel(model);
    liveRef.current = useLive || useEleven;
    elevenRef.current = useEleven;
    elevenLineRef.current = { n: 0, gmKey: '' };
    remoteWasAudibleRef.current = false;
    liveSpokeRef.current = false;
    liveVerdictRef.current = null;
    liveResultSentRef.current = false;
    liveResponseIdRef.current = '';
    liveLineRef.current = { who: null, n: 0 };
    callStartRef.current = performance.now();

    // AudioContext inside the click so it starts running.
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;

    let mic: MediaStream | null = null;
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(mic).connect(an);
      micAnalyserRef.current = an;
      setMicMode('voice');
    } catch {
      setMicMode('typed');
    }
    micStreamRef.current = mic;

    try {
      const onRemoteStream = (stream: MediaStream) => {
        if (audioElRef.current) {
          audioElRef.current.srcObject = stream;
          audioElRef.current.play().catch(() => {});
        }
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        remoteAnalyserRef.current = an;
      };
      const onDisconnect = (s: RTCPeerConnectionState) => hangUp(`Connection ${s}.`);

      let conn: RealtimeConnection;
      if (useLive) {
        if (!mic) throw new Error('GPT-Live needs a microphone. Allow mic access and call again.');
        // The pickup clock starts before the session does: GPT-Live greets on its own.
        pickupStartRef.current = performance.now();
        const liveConn = await connectLive({
          sessionUrl: '/api/admin/gm-call-live',
          params: { voice: liveVoice, eagerness },
          micStream: mic,
          onEvent: handleEvent,
          onRemoteStream,
          onDisconnect,
        });
        setStats(s => ({ ...s, mintMs: liveConn.info.createMs, voiceSeconds: 0, usdPerMinute: LIVE_USD_PER_MINUTE }));
        conn = liveConn;
      } else if (useEleven) {
        // The pickup line is the agent's saved first message: it plays as soon as the call opens.
        pickupStartRef.current = performance.now();
        const elConn = await connectEleven({
          sessionUrl: '/api/admin/gm-call-eleven',
          params: { voiceId: elVoice, tts: elTts, speed: elSpeed, llm: elLlm },
          micStream: mic,
          onEvent: handleEvent,
          onRemoteStream,
          onDisconnect,
        });
        setStats(s => ({ ...s, mintMs: elConn.info.setupMs, voiceSeconds: 0, usdPerMinute: ELEVEN_USD_PER_MINUTE }));
        if (elConn.info.saved) {
          upsertLine(`sys:setup:${callNoRef.current}`, 'system', elConn.info.saved === 'created' ? 'Set the GM up on ElevenLabs (first call).' : 'Updated the GM on ElevenLabs to the current prompt.');
        }
        conn = elConn;
      } else {
        const res = await fetch('/api/admin/gm-call-spike', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, voice, turnDetection, reasoning, speed }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.key) throw new Error(json.detail ? `${json.error}: ${json.detail}` : json.error ?? `Session failed (${res.status})`);
        setStats(s => ({ ...s, mintMs: json.mintMs ?? null }));
        conn = await connect({ key: json.key, micStream: mic, onEvent: handleEvent, onRemoteStream, onDisconnect });
      }
      connRef.current = conn;
      const connectMs = Math.round(performance.now() - callStartRef.current);
      setStats(s => ({ ...s, connectMs }));
      setStatus('live');

      pollRef.current = setInterval(poll, POLL_MS);
      const connectedAt = performance.now();
      clockRef.current = setInterval(() => {
        setElapsedMs(performance.now() - callStartRef.current);
        // ElevenLabs sends no usage: the call is billed for as long as it is open.
        if (useEleven) {
          const seconds = Math.round((performance.now() - connectedAt) / 1000);
          setStats(s => (s.voiceSeconds === seconds ? s : { ...s, voiceSeconds: seconds }));
        }
      }, 250);
      limitRef.current = setTimeout(() => hangUp('Spike time limit reached (5 minutes).'), SPIKE_MAX_CALL_MS);

      // The GM picks up. (GPT-Live and ElevenLabs greet on their own.)
      if (!useLive && !useEleven) {
        pickupStartRef.current = performance.now();
        conn.requestResponse();
      }
    } catch (err) {
      teardown();
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Call failed');
    }
  }, [status, model, voice, turnDetection, reasoning, speed, liveVoice, eagerness, elVoice, elTts, elSpeed, elLlm, handleEvent, poll, hangUp, teardown, upsertLine]);

  const sendTyped = useCallback(() => {
    const text = typed.trim();
    const conn = connRef.current;
    if (!text || !conn) return;
    const k = ++typedNoRef.current;
    upsertLine(`t:${callNoRef.current}:${k}`, 'you', text);
    const now = performance.now();
    const key = ++turnKeyRef.current;
    anchorRef.current = { key, at: now };
    verdictWaitRef.current = null;
    if (!liveRef.current) pendingRef.current = {
      key,
      kind: 'typed',
      tStart: now,
      localEnd: null,
      tool: false,
      sawQuiet: false,
      verdictMs: null,
    };
    if (liveRef.current) {
      // Timed by ear only: typed turns on GPT-Live still get a transcript line and a verdict time.
      const n = ++turnNoRef.current;
      setTurns(prev => [...prev, { n, key, callNo: callNoRef.current, model: modelRef.current, kind: 'typed', perceivedMs: null, vadMs: null, vadWaitMs: null, verdictMs: null, tool: false }]);
    }
    conn.sendText(text);
    setTyped('');
  }, [typed, upsertLine]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    connRef.current?.setMicEnabled(!next);
    setMuted(next);
  }, [muted]);

  const live = status === 'live';
  const busy = status === 'connecting' || live;

  // Medians, per model.
  const models = [...new Set(turns.map(t => t.model))];
  const summary = models.map(m => {
    const voiceTurns = turns.filter(t => t.model === m && t.kind === 'voice');
    const typedTurns = turns.filter(t => t.model === m && t.kind === 'typed');
    return {
      model: m,
      voiceTurns: voiceTurns.length,
      perceived: median(voiceTurns.map(t => t.perceivedMs).filter((x): x is number => x != null)),
      vad: median(voiceTurns.map(t => t.vadMs).filter((x): x is number => x != null)),
      vadWait: median(voiceTurns.map(t => t.vadWaitMs).filter((x): x is number => x != null)),
      verdict: median(voiceTurns.map(t => t.verdictMs).filter((x): x is number => x != null)),
      verdictTurns: voiceTurns.filter(t => t.verdictMs != null).length,
      typed: median(typedTurns.map(t => t.perceivedMs).filter((x): x is number => x != null)),
      typedTurns: typedTurns.length,
    };
  });
  const allPerceived = median(turns.filter(t => t.kind === 'voice').map(t => t.perceivedMs).filter((x): x is number => x != null));

  const modelLabel = (m: string) =>
    m === opts?.flagship ? `Flagship · ${m}` : m === opts?.mini ? `Mini · ${m}` : isLiveModel(m) ? `GPT-Live · ${m}` : isElevenModel(m) ? 'ElevenLabs · their voices, a text model behind' : m;
  const modelChoices = opts ? [...opts.options, LIVE_MODEL, ELEVEN_MODEL] : [];
  const liveSelected = isLiveModel(model);
  const elevenSelected = isElevenModel(model);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="bg-[var(--surface)] border-b border-[var(--border)] sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-sm text-[var(--text-sec)] hover:text-[var(--text)]">&larr; Back to game</Link>
            <h1 className="text-lg font-bold">GM Call spike</h1>
          </div>
          <span className="text-xs font-semibold px-2 py-1 rounded bg-blue-50 text-blue-700">Admin only</span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6 min-w-0">
          {/* Call card */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-[var(--text-sec)]">Calling</div>
                <div className="text-xl font-bold">{SPIKE_GM.name}</div>
                <div className="text-sm text-[var(--text-sec)]">
                  GM, {SPIKE_GM.team} · {SPIKE_GM.archetype} · fictional
                </div>
              </div>
              <div className="flex items-center gap-3">
                <StatusPill status={status} micMode={micMode} />
                {live && <span className="font-mono text-sm tabular-nums">{fmtClock(elapsedMs)}</span>}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <fieldset disabled={busy} className="space-y-2">
                <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Model</legend>
                {modelChoices.map(m => (
                  <label key={m} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input type="radio" name="model" value={m} checked={model === m} onChange={() => setModel(m)} />
                    <span>{modelLabel(m)}</span>
                    {m === opts?.defaultModel && <span className="text-xs text-[var(--text-sec)]">(default)</span>}
                  </label>
                ))}
                {opts && <p className="text-xs text-[var(--text-sec)]">The default comes from GM_CALL_REALTIME_MODEL and is what players get.</p>}
                {liveSelected && (
                  <p className="text-xs text-[var(--text-sec)]">
                    GPT-Live listens while it talks and has its own voices. A second model ({LIVE_BACKEND_MODEL}) judges the offer behind it, so the verdict may take longer. Voice only: allow the mic.
                  </p>
                )}
                {elevenSelected && (
                  <p className="text-xs text-[var(--text-sec)]">
                    ElevenLabs is a chain: it writes down what you say, a text model plays the GM and judges the offer, and an ElevenLabs voice reads the reply. Calls bill the shared ElevenLabs account.
                  </p>
                )}
                {!opts && !optsError && <div className="text-sm text-[var(--text-sec)]">Loading…</div>}
                {optsError && <div className="text-sm text-red-600">{optsError}</div>}
              </fieldset>
              <fieldset disabled={busy} className="grid grid-cols-2 gap-3 content-start">
                {elevenSelected ? (
                  <>
                    <label className="text-sm col-span-2">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Voice</span>
                      <select value={elVoice} onChange={e => setElVoice(e.target.value as ElevenVoiceId)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                        {ELEVEN_VOICES.map(v => <option key={v.id} value={v.id}>{v.name} ({v.note})</option>)}
                      </select>
                    </label>
                    <label className="text-sm col-span-2">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Voice engine</span>
                      <select value={elTts} onChange={e => setElTts(e.target.value as ElevenTtsModel)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                        {ELEVEN_TTS_MODELS.map(m => <option key={m} value={m}>{ELEVEN_TTS_NOTES[m]}</option>)}
                      </select>
                    </label>
                    <label className="text-sm">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Speaking speed</span>
                      <select value={elSpeed} disabled={!elevenTakesSpeed(elTts)} onChange={e => setElSpeed(Number(e.target.value))} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 disabled:opacity-50">
                        {elevenTakesSpeed(elTts)
                          ? ELEVEN_SPEEDS.map(v => <option key={v} value={v}>{v.toFixed(1)}x</option>)
                          : <option value={elSpeed}>Flash only</option>}
                      </select>
                    </label>
                    <label className="text-sm">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Text model</span>
                      <select value={elLlm} onChange={e => setElLlm(e.target.value as ElevenLlm)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                        {ELEVEN_LLMS.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </label>
                  </>
                ) : liveSelected ? (
                  <>
                    <label className="text-sm col-span-2">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Voice</span>
                      <select value={liveVoice} onChange={e => setLiveVoice(e.target.value as LiveVoice)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                        {LIVE_VOICES.map(v => <option key={v} value={v}>{v} ({LIVE_VOICE_NOTES[v]})</option>)}
                      </select>
                    </label>
                    <label className="text-sm col-span-2">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">How fast it jumps in</span>
                      <select value={eagerness} onChange={e => setEagerness(e.target.value as LiveEagerness)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                        <option value="low">Patient (low)</option>
                        <option value="medium">Normal (medium, default)</option>
                        <option value="high">Quick (high)</option>
                      </select>
                    </label>
                  </>
                ) : (
                  <>
                <label className="text-sm">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Voice</span>
                  <select value={voice} onChange={e => setVoice(e.target.value)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                    {opts?.voices.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Reasoning</span>
                  <select value={reasoning} onChange={e => setReasoning(e.target.value as ReasoningEffort)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                    <option value="low">low (default)</option>
                    <option value="minimal">minimal</option>
                  </select>
                </label>
                <label className="text-sm col-span-2">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">Speaking speed</span>
                  <select value={speed} onChange={e => setSpeed(Number(e.target.value))} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                    {GM_VOICE_SPEEDS.map(v => <option key={v} value={v}>{v.toFixed(1)}x{v === GM_VOICE_SPEED ? ' (what players get)' : v === 1 ? ' (the old speed)' : ''}</option>)}
                  </select>
                </label>
                <label className="text-sm col-span-2">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)] mb-1">End of turn</span>
                  <select value={turnDetection} onChange={e => setTurnDetection(e.target.value as TurnDetectionMode)} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                    <option value="server_vad">Silence, 500 ms (server VAD)</option>
                    <option value="semantic_vad">Sounds finished (semantic VAD, what players get)</option>
                  </select>
                </label>
                  </>
                )}
              </fieldset>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              {!busy ? (
                <button
                  onClick={startCall}
                  disabled={!opts || !model}
                  className="px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-500 text-white font-semibold disabled:opacity-40"
                >
                  Call {SPIKE_GM.name.split(' ')[0]}
                </button>
              ) : (
                <button
                  onClick={() => hangUp('You hung up.')}
                  className="px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold"
                >
                  Hang up
                </button>
              )}
              {live && micMode === 'voice' && (
                <button
                  onClick={toggleMute}
                  className="px-4 py-2.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--border)] font-semibold text-sm"
                >
                  {muted ? 'Unmute' : 'Mute'}
                </button>
              )}
            </div>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            {status === 'connecting' && (
              <p className="mt-3 text-sm text-[var(--text-sec)]">
                This conversation is processed by an AI voice provider (OpenAI) and is not recorded by BS Football.
              </p>
            )}
            <audio ref={audioElRef} autoPlay className="hidden" />
          </section>

          {/* Transcript */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-sec)]">Transcript</h2>
            <div className="mt-3 space-y-2 max-h-[360px] overflow-y-auto text-sm">
              {lines.length === 0 && <p className="text-[var(--text-sec)]">Start a call. Say who you want and what you will give, by name.</p>}
              {lines.map(l => (
                <div key={l.key} className={l.who === 'system' ? 'text-xs text-[var(--text-sec)] italic' : ''}>
                  {l.who !== 'system' && (
                    <span className={`font-semibold ${l.who === 'gm' ? 'text-blue-700' : 'text-[var(--text)]'}`}>
                      {l.who === 'gm' ? SPIKE_GM.name.split(' ')[0] : 'You'}:{' '}
                    </span>
                  )}
                  {l.text}
                </div>
              ))}
            </div>
            <form
              className="mt-4 flex gap-2"
              onSubmit={e => { e.preventDefault(); sendTyped(); }}
            >
              <input
                value={typed}
                onChange={e => setTyped(e.target.value)}
                disabled={!live}
                placeholder={live ? 'Or type to the GM…' : 'Typing works once the call is live'}
                className="flex-1 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm disabled:opacity-50"
              />
              <button type="submit" disabled={!live || !typed.trim()} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold disabled:opacity-40">
                Send
              </button>
            </form>
          </section>

          {/* The table */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-sec)]">What&apos;s on the table</h2>
            <p className="mt-1 text-sm text-[var(--text-sec)]">
              Opening offer: {OPENING_OFFER.send.map(assetLabel).join(' + ')} for {OPENING_OFFER.receive.map(assetLabel).join(' + ')}. The verdict is a canned stub, not the trade engine.
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 text-sm">
              <AssetList title={`You can give (${SPIKE_USER_TEAM})`} assets={USER_ASSETS} />
              <AssetList title={`You can ask for (${SPIKE_GM.team})`} assets={GM_ASSETS} />
            </div>
          </section>
        </div>

        <div className="space-y-6 min-w-0">
          {/* Latency */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-sec)]">Reply speed</h2>
            <div className="mt-2">
              <div className="text-3xl font-bold tabular-nums" data-median-perceived-ms={allPerceived ?? ''}>{fmtMs(allPerceived)}</div>
              <div className="text-xs text-[var(--text-sec)]">Median, your last word → GM&apos;s first sound (voice turns, all calls)</div>
            </div>

            {summary.length > 0 && (
              <div className="mt-4 space-y-3">
                {summary.map(s => (
                  <div key={s.model} className="rounded-lg bg-[var(--surface-2)] p-3 text-sm">
                    <div className="font-semibold">{modelLabel(s.model)}</div>
                    <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
                      <dt className="text-[var(--text-sec)]">Last word → GM sound ({s.voiceTurns})</dt><dd className="tabular-nums font-semibold">{fmtMs(s.perceived)}</dd>
                      <dt className="text-[var(--text-sec)]">End-of-speech signal → GM sound</dt><dd className="tabular-nums">{fmtMs(s.vad)}</dd>
                      <dt className="text-[var(--text-sec)]">Last word → end-of-speech signal</dt><dd className="tabular-nums">{fmtMs(s.vadWait)}</dd>
                      <dt className="text-[var(--text-sec)]">Last word → GM gives verdict ({s.verdictTurns})</dt><dd className="tabular-nums">{fmtMs(s.verdict)}</dd>
                      <dt className="text-[var(--text-sec)]">Typed send → GM sound ({s.typedTurns})</dt><dd className="tabular-nums">{fmtMs(s.typed)}</dd>
                    </dl>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-[var(--text-sec)]">
              <div>Key mint: <span className="text-[var(--text)] tabular-nums whitespace-nowrap">{fmtMs(stats.mintMs)}</span></div>
              <div>Click → connected: <span className="text-[var(--text)] tabular-nums whitespace-nowrap">{fmtMs(stats.connectMs)}</span></div>
              <div>Pickup line: <span className="text-[var(--text)] tabular-nums whitespace-nowrap">{fmtMs(stats.pickupMs)}</span></div>
              <div>Tokens in/out: <span className="text-[var(--text)] tabular-nums whitespace-nowrap">{stats.inputTokens.toLocaleString()} / {stats.outputTokens.toLocaleString()}</span></div>
              {stats.voiceSeconds != null && (
                <div className="col-span-2">
                  {stats.usdPerMinute === ELEVEN_USD_PER_MINUTE ? 'Call time' : 'Voice time billed'}: <span className="text-[var(--text)] tabular-nums whitespace-nowrap">{stats.voiceSeconds}s</span>
                  {' '}(about ${(stats.voiceSeconds / 60 * (stats.usdPerMinute ?? 0)).toFixed(2)} at ${(stats.usdPerMinute ?? 0).toFixed(2)} a minute; {stats.usdPerMinute === ELEVEN_USD_PER_MINUTE
                    ? 'ElevenLabs reports no usage to the page, so the text model, billed on top, is not counted'
                    : 'the tokens above are the backend model, billed on top'})
                </div>
              )}
            </div>

            <div className="mt-4 max-h-[300px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-[var(--text-sec)] text-left">
                  <tr>
                    <th className="py-1 pr-2 font-medium">#</th>
                    <th className="py-1 pr-2 font-medium">Model</th>
                    <th className="py-1 pr-2 font-medium">Turn</th>
                    <th className="py-1 pr-2 font-medium text-right">Last word → GM</th>
                    <th className="py-1 pr-2 font-medium text-right">Signal → GM</th>
                    <th className="py-1 font-medium text-right">→ Verdict</th>
                  </tr>
                </thead>
                <tbody>
                  {turns.length === 0 && (
                    <tr><td colSpan={6} className="py-2 text-[var(--text-sec)]">Each reply is timed here.</td></tr>
                  )}
                  {[...turns].reverse().map(t => (
                    <tr
                      key={t.n}
                      className="border-t border-[var(--border)]"
                      data-turn-kind={t.kind}
                      data-turn-model={t.model}
                      data-perceived-ms={t.perceivedMs ?? ''}
                      data-vad-ms={t.vadMs ?? ''}
                      data-verdict-ms={t.verdictMs ?? ''}
                      data-tool={t.tool ? '1' : '0'}
                    >
                      <td className="py-1 pr-2 tabular-nums">{t.n}</td>
                      <td className="py-1 pr-2">{t.model === opts?.mini ? 'mini' : t.model === opts?.flagship ? 'flagship' : t.model}</td>
                      <td className="py-1 pr-2">{t.kind}{t.tool ? ' + offer' : ''}</td>
                      <td className="py-1 pr-2 text-right tabular-nums font-semibold whitespace-nowrap">{fmtMs(t.perceivedMs)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{fmtMs(t.vadMs)}</td>
                      <td className="py-1 text-right tabular-nums whitespace-nowrap">{fmtMs(t.verdictMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-[var(--text-sec)] leading-relaxed">
              &ldquo;Last word&rdquo; is the last moment your mic was above speaking level before the provider&apos;s end-of-speech signal. &ldquo;GM sound&rdquo; is the first audible frame of the reply arriving in this tab. &ldquo;+ offer&rdquo; turns called set_offer; &ldquo;Verdict&rdquo; is when the server starts playing the reply that follows it, often after a short filler line. GPT-Live and ElevenLabs send no end-of-speech signal, so their times are read off the audio (and, for GPT-Live, the transcript) and are approximate.
            </p>
          </section>

          {/* Terms */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-sec)]">Terms the GM heard</h2>
              {lastResult && (
                <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${VERDICT_STYLE[lastResult.verdict] ?? ''}`}>
                  {lastResult.verdict}
                </span>
              )}
            </div>
            <div className="mt-3 text-sm space-y-2">
              <div><span className="text-[var(--text-sec)]">You give:</span> {offer.send.length ? offer.send.map(assetLabel).join(', ') : 'nothing'}</div>
              <div><span className="text-[var(--text-sec)]">You get:</span> {offer.receive.length ? offer.receive.map(assetLabel).join(', ') : 'nothing'}</div>
              <div className="text-xs text-[var(--text-sec)]">
                {lastResult ? lastResult.plain_reason : 'Opening offer. Nothing judged yet.'} · Patience {patience}/{STARTING_PATIENCE}
              </div>
            </div>
          </section>

          <details className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 text-xs">
            <summary className="cursor-pointer font-semibold text-[var(--text-sec)] uppercase tracking-wide">Event log</summary>
            <pre className="mt-3 max-h-[240px] overflow-y-auto whitespace-pre-wrap font-mono text-[var(--text-sec)]">{eventLog.join('\n')}</pre>
          </details>
        </div>
      </main>
    </div>
  );
}

function StatusPill({ status, micMode }: { status: CallStatus; micMode: 'voice' | 'typed' }) {
  const map: Record<CallStatus, { label: string; cls: string }> = {
    idle: { label: 'Not connected', cls: 'bg-[var(--surface-2)] text-[var(--text-sec)]' },
    connecting: { label: 'Dialing…', cls: 'bg-amber-50 text-amber-700' },
    live: { label: micMode === 'voice' ? 'On the call' : 'On the call · typed only (no mic)', cls: 'bg-green-50 text-green-700' },
    ended: { label: 'Call ended', cls: 'bg-[var(--surface-2)] text-[var(--text-sec)]' },
    error: { label: 'Call failed', cls: 'bg-red-50 text-red-700' },
  };
  const { label, cls } = map[status];
  return <span className={`text-xs font-semibold px-2 py-1 rounded ${cls}`}>{label}</span>;
}

function AssetList({ title, assets }: { title: string; assets: { id: string; label: string; detail: string }[] }) {
  return (
    <div>
      <div className="font-semibold">{title}</div>
      <ul className="mt-1 space-y-0.5 text-[var(--text-sec)]">
        {assets.map(a => (
          <li key={a.id}>
            <span className="text-[var(--text)]">{a.label}</span>{a.detail ? `, ${a.detail}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
