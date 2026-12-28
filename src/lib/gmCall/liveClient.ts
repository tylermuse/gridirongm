/**
 * Browser-side client for a GPT-Live call: the players' spoken call
 * (GmCallPanel) and the admin test page. The same shape as
 * ./realtimeClient.ts's connection, so one panel drives both.
 *
 * Differences from the Realtime client, from OpenAI's docs on 2026-12-28:
 *  - The SDP offer goes to our own route, which posts it to
 *    POST /v1/live/sessions with the session config and returns the answer.
 *  - The HTTP request starts the session: wait for `session.started` on the
 *    "oai-events" data channel and never send `session.start`.
 *  - The voice model talks on its own; there is no response.create for voice.
 *  - A tool call arrives inside a `response.event` envelope, as a finished
 *    `function_call` item in a nested `response.output_item.done`. The result
 *    goes back as `response.item.create` + `response.create`.
 *  - Hanging up is `session.close`; the session reports `session.closed`.
 */
import type { RealtimeConnection, RealtimeServerEvent } from './realtimeClient';

const CONNECT_TIMEOUT_MS = 20_000;
const ICE_GATHER_TIMEOUT_MS = 3_000;
/** How long close() keeps the connection open for the final usage event. */
const CLOSE_GRACE_MS = 1_500;

export interface LiveConnectOptions {
  /** Our session route. */
  sessionUrl: string;
  /** Extra fields for the route (the admin page's voice and eagerness, or the players' call packet). */
  params: Record<string, unknown>;
  /** Called with the route's answer as soon as it accepts the call, before the session has started. */
  onSession?: (response: Record<string, unknown>) => void;
  /** GPT-Live needs an input audio track: a typed-only call is not offered. */
  micStream: MediaStream;
  onEvent: (event: RealtimeServerEvent) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onDisconnect?: (state: RTCPeerConnectionState) => void;
}

export interface LiveSessionInfo {
  sessionId: string | null;
  createMs: number | null;
}

/** The route did not start a GPT-Live session. `response` is its JSON: an `error` code, or a Realtime `key` to use instead. */
export class LiveSessionError extends Error {
  constructor(message: string, public status: number, public response: Record<string, unknown>) {
    super(message);
    this.name = 'LiveSessionError';
  }
}

/** A finished function call from the backend model, if `ev` carries one. */
export function liveFunctionCall(ev: RealtimeServerEvent): { call_id: string; name: string; arguments: string } | null {
  if (ev.type !== 'response.event') return null;
  const inner = ev.event as { type?: string; item?: { type?: string; call_id?: string; name?: string; arguments?: string } } | undefined;
  if (inner?.type !== 'response.output_item.done' || inner.item?.type !== 'function_call') return null;
  const { call_id, name, arguments: args } = inner.item;
  if (!call_id || !name) return null;
  return { call_id, name, arguments: args ?? '{}' };
}

function gatherIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    // A stalled candidate should not hold the call up: send what was gathered.
    const timer = setTimeout(done, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

export async function connectLive(opts: LiveConnectOptions): Promise<RealtimeConnection & { info: LiveSessionInfo }> {
  const pc = new RTCPeerConnection();
  let closed = false;

  pc.ontrack = e => {
    const [stream] = e.streams;
    if (stream) opts.onRemoteStream(stream);
  };
  for (const track of opts.micStream.getAudioTracks()) pc.addTrack(track, opts.micStream);

  const dc = pc.createDataChannel('oai-events');
  let started: (() => void) | null = null;
  let failed: ((err: Error) => void) | null = null;
  dc.onmessage = e => {
    try {
      const event = JSON.parse(typeof e.data === 'string' ? e.data : '') as RealtimeServerEvent;
      if (!event || typeof event.type !== 'string') return;
      if (event.type === 'session.started') started?.();
      opts.onEvent(event);
    } catch {
      /* ignore malformed frames */
    }
  };

  const send = (event: Record<string, unknown>) => {
    if (dc.readyState === 'open') dc.send(JSON.stringify(event));
  };

  const shut = () => {
    try { dc.close(); } catch { /* already closed */ }
    pc.getSenders().forEach(s => s.track?.stop());
    pc.close();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    // Ask for a graceful close so the session stops billing and reports its
    // final usage, then drop the connection whether or not it answered.
    send({ type: 'session.close' });
    setTimeout(shut, CLOSE_GRACE_MS);
  };

  const info: LiveSessionInfo = { sessionId: null, createMs: null };
  try {
    const startedPromise = new Promise<void>((resolve, reject) => { started = resolve; failed = reject; });
    await pc.setLocalDescription(await pc.createOffer());
    await gatherIce(pc);

    const res = await fetch(opts.sessionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...opts.params, sdp: pc.localDescription?.sdp ?? '' }),
    });
    const json = (await res.json().catch(() => ({}))) as { sdp?: string; sessionId?: string | null; createMs?: number; error?: string; detail?: string };
    if (!res.ok || !json.sdp) {
      throw new LiveSessionError(json.detail ? `${json.error}: ${json.detail}` : json.error ?? `Session failed (${res.status})`, res.status, json);
    }
    opts.onSession?.(json);
    info.sessionId = json.sessionId ?? null;
    info.createMs = json.createMs ?? null;
    await pc.setRemoteDescription({ type: 'answer', sdp: json.sdp });

    const timer = setTimeout(() => failed?.(new Error('Timed out waiting for the session to start')), CONNECT_TIMEOUT_MS);
    try { await startedPromise; } finally { clearTimeout(timer); }
  } catch (err) {
    closed = true;
    shut();
    throw err;
  }

  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (!closed && (s === 'failed' || s === 'disconnected' || s === 'closed')) opts.onDisconnect?.(s);
  };

  return {
    info,
    send,
    sendText(text) {
      // Typed input goes in as silent context; the voice model then answers aloud (docs: "Reply to a typed message aloud").
      send({ type: 'session.thinking.append', delegation_id: null, content: `The caller typed ${JSON.stringify(text)}. Reply aloud now.` });
    },
    sendToolResult(callId, output) {
      send({ type: 'response.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
      send({ type: 'response.create' });
    },
    requestResponse() {
      /* The greeting is a developer message in the session config; nothing to send. */
    },
    setMicEnabled(enabled) {
      opts.micStream.getAudioTracks().forEach(t => { t.enabled = enabled; });
    },
    close,
  };
}
