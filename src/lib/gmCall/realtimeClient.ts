/**
 * Browser-side voice provider client for GM Trade Calls.
 *
 * The one place that knows about the provider (spec §4). Today that is the
 * OpenAI Realtime API over WebRTC: the server mints a short-lived client
 * secret with the session already configured (instructions, tools, voice,
 * turn detection), and this module opens the peer connection with it. A
 * second provider (Gemini Live) should be a swap of this file only.
 *
 * Shapes checked against OpenAI's docs on 2026-12-05:
 *  - SDP offer → POST https://api.openai.com/v1/realtime/calls,
 *    `Authorization: Bearer <ek_...>`, `Content-Type: application/sdp`;
 *    the answer SDP is the response body.
 *  - Events travel on a data channel named "oai-events".
 *  - Typed input: conversation.item.create (message, input_text) + response.create.
 *  - Tool result: conversation.item.create (function_call_output, call_id,
 *    output string) + response.create.
 *  - Model audio arrives as a remote media track, not as data-channel deltas.
 */

const CALLS_URL = 'https://api.openai.com/v1/realtime/calls';
const CONNECT_TIMEOUT_MS = 15_000;

/** A server event from the provider. Only `type` is guaranteed. */
export interface RealtimeServerEvent {
  type: string;
  [key: string]: unknown;
}

export interface ConnectOptions {
  /** Ephemeral client secret from our own session route. */
  key: string;
  /** Microphone stream, or null for typed-only (receive audio, send none). */
  micStream: MediaStream | null;
  onEvent: (event: RealtimeServerEvent) => void;
  /** The GM's audio. Attach it to an <audio> element to play it. */
  onRemoteStream: (stream: MediaStream) => void;
  /** Peer connection dropped or failed after connecting. */
  onDisconnect?: (state: RTCPeerConnectionState) => void;
}

export interface RealtimeConnection {
  /** Send a raw client event. */
  send(event: Record<string, unknown>): void;
  /** Typed line from the player; asks for a reply. */
  sendText(text: string): void;
  /** Answer a tool call; asks for the reply that follows it. */
  sendToolResult(callId: string, output: unknown): void;
  /** Ask the model to speak now (e.g. the pickup line). */
  requestResponse(): void;
  /** Mute or unmute the outgoing mic track. */
  setMicEnabled(enabled: boolean): void;
  close(): void;
}

export async function connect(opts: ConnectOptions): Promise<RealtimeConnection> {
  const pc = new RTCPeerConnection();
  let closed = false;

  pc.ontrack = e => {
    const [stream] = e.streams;
    if (stream) opts.onRemoteStream(stream);
  };

  if (opts.micStream) {
    for (const track of opts.micStream.getAudioTracks()) pc.addTrack(track, opts.micStream);
  } else {
    pc.addTransceiver('audio', { direction: 'recvonly' });
  }

  const dc = pc.createDataChannel('oai-events');
  dc.onmessage = e => {
    try {
      const event = JSON.parse(typeof e.data === 'string' ? e.data : '') as RealtimeServerEvent;
      if (event && typeof event.type === 'string') opts.onEvent(event);
    } catch {
      /* ignore malformed frames */
    }
  };

  const send = (event: Record<string, unknown>) => {
    if (dc.readyState === 'open') dc.send(JSON.stringify(event));
  };

  const close = () => {
    if (closed) return;
    closed = true;
    try { dc.close(); } catch { /* already closed */ }
    pc.getSenders().forEach(s => s.track?.stop());
    pc.close();
  };

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const res = await fetch(CALLS_URL, {
      method: 'POST',
      body: offer.sdp,
      headers: { Authorization: `Bearer ${opts.key}`, 'Content-Type': 'application/sdp' },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Provider refused the call (${res.status}) ${detail.slice(0, 300)}`);
    }
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });

    await new Promise<void>((resolve, reject) => {
      if (dc.readyState === 'open') return resolve();
      const timer = setTimeout(() => reject(new Error('Timed out opening the event channel')), CONNECT_TIMEOUT_MS);
      dc.onopen = () => { clearTimeout(timer); resolve(); };
      dc.onerror = () => { clearTimeout(timer); reject(new Error('Event channel failed to open')); };
    });
  } catch (err) {
    close();
    throw err;
  }

  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (!closed && (s === 'failed' || s === 'disconnected' || s === 'closed')) opts.onDisconnect?.(s);
  };

  return {
    send,
    sendText(text) {
      send({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
      });
      send({ type: 'response.create' });
    },
    sendToolResult(callId, output) {
      send({
        type: 'conversation.item.create',
        item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) },
      });
      send({ type: 'response.create' });
    },
    requestResponse() {
      send({ type: 'response.create' });
    },
    setMicEnabled(enabled) {
      opts.micStream?.getAudioTracks().forEach(t => { t.enabled = enabled; });
    },
    close,
  };
}
