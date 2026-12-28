/**
 * Browser-side client for an ElevenLabs Agents call (admin test page only).
 * The same shape as ./realtimeClient.ts's connection, so the page drives all
 * three providers.
 *
 * Unlike the two OpenAI clients this is a WebSocket, not WebRTC, so the audio
 * is ours to move (ElevenLabs' docs, agent WebSocket reference, 2026-12-28):
 *  - Our route returns a signed wss:// URL and the per-call overrides. On open
 *    we send `conversation_initiation_client_data` with those overrides and
 *    wait for `conversation_initiation_metadata`, which names the audio formats.
 *  - Mic audio goes up as base64 16-bit PCM in `{ user_audio_chunk }` frames.
 *  - The GM's audio comes down as base64 PCM in `audio` events. We queue the
 *    chunks on a Web Audio clock and hand the page a MediaStream of the result,
 *    so the page plays and measures it like a WebRTC remote track.
 *  - `interruption` means the caller talked over the GM: drop what is queued,
 *    and any late chunk from before it.
 *  - `ping` must be answered with `pong`.
 *  - set_offer arrives as `client_tool_call`; the answer is `client_tool_result`.
 *    A tool call and the reply after it share one event id (seen on a test
 *    call), so "the first audio queued after the answer went back" is how the
 *    page is told when the verdict starts (`eleven.verdict_audio`).
 *
 * Events are passed to the page with an "eleven." prefix so they cannot be
 * mistaken for an OpenAI event of the same name.
 */
import type { RealtimeConnection, RealtimeServerEvent } from './realtimeClient';

const CONNECT_TIMEOUT_MS = 20_000;
/** Mic audio is sent in chunks this long. Short, so the far end hears a pause quickly. */
const MIC_CHUNK_MS = 50;
/** Head start for the first chunk of a reply, so a late second chunk does not leave a gap. */
const PLAYBACK_LEAD_S = 0.06;

export interface ElevenConnectOptions {
  /** Our session route. */
  sessionUrl: string;
  /** The page's choices for the route (voiceId, tts, speed, llm). */
  params: Record<string, unknown>;
  /** Microphone stream, or null for a typed-only call. */
  micStream: MediaStream | null;
  onEvent: (event: RealtimeServerEvent) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onDisconnect?: (state: RTCPeerConnectionState) => void;
}

export interface ElevenSessionInfo {
  conversationId: string | null;
  agentId: string | null;
  /** Time our route took to find the agent and sign the URL. */
  setupMs: number | null;
  /** Set when this call created the agent or re-saved it after a config change. */
  saved: 'created' | 'updated' | null;
}

/** "pcm_24000" → 24000. ElevenLabs can also send µ-law for phone lines, which this client does not play. */
export function pcmRate(format: unknown): number | null {
  const m = /^pcm_(\d+)$/.exec(String(format ?? ''));
  return m ? Number(m[1]) : null;
}

/** 16-bit little-endian PCM, base64 → samples in -1..1. */
export function decodePcm16(base64: string): Float32Array<ArrayBuffer> {
  const bin = atob(base64);
  const n = bin.length >> 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    out[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
  }
  return out;
}

/** Bytes → base64, in pieces so a long buffer cannot overflow the argument list. */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x2000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  return btoa(bin);
}

/**
 * With the V4 voice the text model marks sounds in its words ("[sighs]",
 * "[laughs]"): the voice performs them, and a transcript should not show them.
 */
export function stripAudioTags(text: string): string {
  return text.replace(/\s*\[[a-z][a-z ,'-]{0,30}\]\s*/gi, ' ').replace(/\s+([,.!?])/g, '$1').trim();
}

/** A finished tool call, if `ev` is one (as passed on by this client). */
export function elevenToolCall(ev: RealtimeServerEvent): { call_id: string; name: string; arguments: string; event_id: number } | null {
  if (ev.type !== 'eleven.client_tool_call') return null;
  const c = ev.client_tool_call as { tool_call_id?: string; tool_name?: string; parameters?: unknown; event_id?: number } | undefined;
  if (!c?.tool_call_id || !c.tool_name) return null;
  return { call_id: c.tool_call_id, name: c.tool_name, arguments: JSON.stringify(c.parameters ?? {}), event_id: c.event_id ?? 0 };
}

/** Runs on the audio thread: gathers mic samples into fixed-size 16-bit chunks. */
const CAPTURE_WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.buf = new Int16Array(options.processorOptions.chunk);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]));
        this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.n === this.buf.length) {
          this.port.postMessage(this.buf.buffer.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

export async function connectEleven(opts: ElevenConnectOptions): Promise<RealtimeConnection & { info: ElevenSessionInfo }> {
  const info: ElevenSessionInfo = { conversationId: null, agentId: null, setupMs: null, saved: null };
  let closed = false;
  let ws: WebSocket | null = null;
  let inCtx: AudioContext | null = null;
  let outCtx: AudioContext | null = null;
  let outRate = 24_000;
  /** When the next chunk should start, on outCtx's clock. */
  let nextAt = 0;
  const playing = new Set<AudioBufferSourceNode>();
  /** Chunks at or before this event id were cut off by the caller. */
  let interruptedThrough = 0;
  let lastStartedEventId = 0;
  /** set_offer has been answered and the reply to it has not started arriving. */
  let awaitingVerdict = false;
  let gain: GainNode | null = null;

  const send = (event: Record<string, unknown>) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
  };

  const stopPlayback = () => {
    for (const src of playing) { try { src.stop(); } catch { /* already ended */ } }
    playing.clear();
    nextAt = 0;
  };

  const shut = () => {
    stopPlayback();
    try { ws?.close(1000); } catch { /* already closed */ }
    inCtx?.close().catch(() => {});
    outCtx?.close().catch(() => {});
    inCtx = outCtx = null;
  };
  const close = () => {
    if (closed) return;
    closed = true;
    shut();
  };

  const play = (base64: string, eventId: number) => {
    if (!outCtx || !gain || eventId <= interruptedThrough) return;
    const samples = decodePcm16(base64);
    if (samples.length === 0) return;
    const buffer = outCtx.createBuffer(1, samples.length, outRate);
    buffer.copyToChannel(samples, 0);
    const src = outCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);
    const startAt = Math.max(nextAt, outCtx.currentTime + PLAYBACK_LEAD_S);
    src.start(startAt);
    nextAt = startAt + buffer.duration;
    playing.add(src);
    src.onended = () => playing.delete(src);
    // When this sound reaches the speaker, on the page's clock.
    const at = performance.now() + (startAt - outCtx.currentTime) * 1000;
    if (eventId !== lastStartedEventId) {
      lastStartedEventId = eventId;
      opts.onEvent({ type: 'eleven.audio_start', event_id: eventId, at });
    }
    if (awaitingVerdict) {
      awaitingVerdict = false;
      opts.onEvent({ type: 'eleven.verdict_audio', event_id: eventId, at });
    }
  };

  const startMic = async (rate: number) => {
    if (!opts.micStream) return;
    inCtx = new AudioContext({ sampleRate: rate });
    const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'application/javascript' }));
    try { await inCtx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    if (closed || !inCtx) return;
    const node = new AudioWorkletNode(inCtx, 'pcm-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      processorOptions: { chunk: Math.round((rate * MIC_CHUNK_MS) / 1000) },
    });
    node.port.onmessage = e => send({ user_audio_chunk: toBase64(new Uint8Array(e.data as ArrayBuffer)) });
    inCtx.createMediaStreamSource(opts.micStream).connect(node);
    // A node is only run while it leads to the output; route it there through silence.
    const mute = inCtx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(inCtx.destination);
  };

  try {
    const res = await fetch(opts.sessionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts.params),
    });
    const json = (await res.json().catch(() => ({}))) as {
      signedUrl?: string; overrides?: unknown; agentId?: string; setupMs?: number; saved?: 'created' | 'updated' | null; error?: string; detail?: string;
    };
    if (!res.ok || !json.signedUrl) throw new Error(json.detail ? `${json.error}: ${json.detail}` : json.error ?? `Session failed (${res.status})`);
    info.agentId = json.agentId ?? null;
    info.setupMs = json.setupMs ?? null;
    info.saved = json.saved ?? null;

    const socket = new WebSocket(json.signedUrl);
    ws = socket;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for ElevenLabs to answer')), CONNECT_TIMEOUT_MS);
      let started = false;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'conversation_initiation_client_data', conversation_config_override: json.overrides ?? {} }));
      };
      socket.onerror = () => { if (!started) { clearTimeout(timer); reject(new Error('Could not reach ElevenLabs')); } };
      socket.onclose = e => {
        if (!started) {
          clearTimeout(timer);
          reject(new Error(`ElevenLabs closed the call before it started${e.reason ? `: ${e.reason}` : ` (code ${e.code})`}`));
        } else if (!closed) {
          // The page hangs up on this event and shows the reason.
          opts.onEvent({ type: 'eleven.closed', code: e.code, reason: e.reason });
        }
      };
      socket.onmessage = e => {
        let msg: { type?: string; [key: string]: unknown };
        try { msg = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch { return; }
        if (!msg || typeof msg.type !== 'string') return;
        switch (msg.type) {
          case 'conversation_initiation_metadata': {
            const meta = msg.conversation_initiation_metadata_event as
              | { conversation_id?: string; agent_output_audio_format?: string; user_input_audio_format?: string }
              | undefined;
            info.conversationId = meta?.conversation_id ?? null;
            const out = pcmRate(meta?.agent_output_audio_format);
            const mic = pcmRate(meta?.user_input_audio_format);
            if (!out || !mic) {
              clearTimeout(timer);
              reject(new Error(`ElevenLabs offered an audio format this page cannot play (${String(meta?.agent_output_audio_format)})`));
              return;
            }
            outRate = out;
            // At the GM's own sample rate, so chunks join without resampling seams.
            outCtx = new AudioContext({ sampleRate: out });
            gain = outCtx.createGain();
            const dest = outCtx.createMediaStreamDestination();
            gain.connect(dest);
            opts.onRemoteStream(dest.stream);
            started = true;
            clearTimeout(timer);
            startMic(mic).then(resolve, reject);
            break;
          }
          case 'audio': {
            const a = msg.audio_event as { audio_base_64?: string; event_id?: number } | undefined;
            if (a?.audio_base_64) play(a.audio_base_64, a.event_id ?? 0);
            // Not passed on: one of these per chunk would bury the page's event log.
            return;
          }
          case 'interruption': {
            const id = (msg.interruption_event as { event_id?: number } | undefined)?.event_id ?? lastStartedEventId;
            interruptedThrough = Math.max(interruptedThrough, id);
            stopPlayback();
            break;
          }
          case 'ping': {
            const p = msg.ping_event as { event_id?: number; ping_ms?: number } | undefined;
            setTimeout(() => send({ type: 'pong', event_id: p?.event_id ?? 0 }), p?.ping_ms ?? 0);
            return;
          }
        }
        opts.onEvent({ ...msg, type: `eleven.${msg.type}` });
      };
    });
  } catch (err) {
    closed = true;
    shut();
    throw err;
  }

  return {
    info,
    send,
    sendText(text) {
      send({ type: 'user_message', text });
    },
    sendToolResult(callId, output) {
      send({ type: 'client_tool_result', tool_call_id: callId, result: JSON.stringify(output), is_error: false });
      awaitingVerdict = true;
    },
    requestResponse() {
      /* The pickup line is the agent's saved first message; nothing to send. */
    },
    setMicEnabled(enabled) {
      opts.micStream?.getAudioTracks().forEach(t => { t.enabled = enabled; });
    },
    close,
  };
}
