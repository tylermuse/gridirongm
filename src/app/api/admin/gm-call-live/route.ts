import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import {
  DEFAULT_LIVE_VOICE,
  LIVE_BACKEND_MODEL,
  LIVE_EAGERNESS,
  LIVE_MODEL,
  LIVE_VOICES,
  buildLiveSession,
  type LiveEagerness,
  type LiveVoice,
} from '@/lib/gmCall/liveSpike';

/**
 * /api/admin/gm-call-live — the admin test page's GPT-Live call (admin only).
 *
 * POST { sdp, voice?, eagerness? } → starts a GPT-Live session for the spike
 * GM and returns { sdp, sessionId, model, voice, eagerness, createMs }.
 *
 * Unlike the Realtime route there is no client secret: the browser sends its
 * WebRTC offer here and this route posts it to OpenAI with the session config
 * (prompts, voice, the backend model and its set_offer tool), so the API key
 * and the prompts stay on the server. Starting a session bills 15 seconds of
 * voice time up front, credited against the call.
 */

const SESSIONS_URL = 'https://api.openai.com/v1/live/sessions';
/** A browser SDP offer for one audio track and a data channel is a few KB. */
const MAX_SDP_CHARS = 64_000;

async function requireAdmin() {
  const authClient = await createSupabaseServer();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  const credits = await readCredits(getServiceClient(), user.id, user.created_at);
  if (!credits.isAdmin) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { user };
}

export async function POST(request: Request) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'OPENAI_API_KEY is not set' }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const sdp = typeof body.sdp === 'string' ? body.sdp : '';
  if (!sdp.trim() || sdp.length > MAX_SDP_CHARS) return NextResponse.json({ error: 'An SDP offer is required' }, { status: 400 });
  const voice = (LIVE_VOICES as readonly string[]).includes(body.voice as string) ? (body.voice as LiveVoice) : DEFAULT_LIVE_VOICE;
  const eagerness = (LIVE_EAGERNESS as readonly string[]).includes(body.eagerness as string) ? (body.eagerness as LiveEagerness) : 'medium';

  const startedAt = Date.now();
  const res = await fetch(SESSIONS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      // Stable, privacy-preserving id for OpenAI abuse monitoring (hashed user id).
      'OpenAI-Safety-Identifier': createHash('sha256').update(gate.user.id).digest('hex'),
    },
    body: JSON.stringify({ session: buildLiveSession(voice, eagerness), transport: { type: 'webrtc', sdp } }),
  });
  const createMs = Date.now() - startedAt;

  const json = (await res.json().catch(() => null)) as
    | { session?: { id?: string }; transport?: { sdp?: string }; error?: { message?: string } }
    | null;
  const answer = json?.transport?.sdp;
  if (!res.ok || !answer) {
    const detail = json?.error?.message ?? `status ${res.status}`;
    console.error('[gm-call-live] session create failed:', detail);
    return NextResponse.json({ error: 'Could not start the call', detail }, { status: 502 });
  }

  return NextResponse.json({
    sdp: answer,
    sessionId: json?.session?.id ?? null,
    model: LIVE_MODEL,
    backendModel: LIVE_BACKEND_MODEL,
    voice,
    eagerness,
    createMs,
  });
}
