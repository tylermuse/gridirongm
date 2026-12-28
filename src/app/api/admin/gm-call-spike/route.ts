import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import { GM_VOICE_SPEED, GM_VOICE_SPEEDS } from '@/lib/gmCall/constants';
import {
  DEFAULT_VOICE,
  REALTIME_FLAGSHIP_MODEL,
  REALTIME_MINI_MODEL,
  REALTIME_VOICES,
  REASONING_EFFORTS,
  SET_OFFER_TOOL,
  TURN_DETECTION_MODES,
  buildSpikeInstructions,
  type ReasoningEffort,
  type RealtimeVoice,
  type TurnDetectionMode,
} from '@/lib/gmCall/spike';

/**
 * /api/admin/gm-call-spike — GM Trade Calls step 0 (admin only).
 *
 * GET  → which models the spike page can switch between.
 * POST → mints a short-lived OpenAI Realtime client secret with the spike
 *        GM's instructions, the stubbed set_offer tool, voice and turn
 *        detection set at mint time, so the browser only ever holds an
 *        ephemeral key and never sees or edits the prompt.
 *
 * GM_CALL_REALTIME_MODEL sets the default model (falls back to the flagship).
 * The page may switch to the other entry in the allowlist; any other model id
 * from the client is refused.
 */

const MINT_URL = 'https://api.openai.com/v1/realtime/client_secrets';
/** The secret only has to live until the browser posts its SDP offer. */
const SECRET_TTL_S = 60;

function modelOptions() {
  const envModel = process.env.GM_CALL_REALTIME_MODEL?.trim();
  const options = [...new Set([envModel, REALTIME_FLAGSHIP_MODEL, REALTIME_MINI_MODEL].filter(Boolean) as string[])];
  return { defaultModel: envModel || REALTIME_FLAGSHIP_MODEL, flagship: REALTIME_FLAGSHIP_MODEL, mini: REALTIME_MINI_MODEL, options };
}

async function requireAdmin() {
  const authClient = await createSupabaseServer();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  const credits = await readCredits(getServiceClient(), user.id, user.created_at);
  if (!credits.isAdmin) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { user };
}

export async function GET() {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;
  return NextResponse.json({ ...modelOptions(), voices: REALTIME_VOICES, defaultVoice: DEFAULT_VOICE });
}

function turnDetection(mode: TurnDetectionMode) {
  return mode === 'semantic_vad'
    ? { type: 'semantic_vad', eagerness: 'auto', create_response: true, interrupt_response: true }
    : { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 500, create_response: true, interrupt_response: true };
}

export async function POST(request: Request) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'OPENAI_API_KEY is not set' }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { defaultModel, options } = modelOptions();
  const model = typeof body.model === 'string' && body.model ? body.model : defaultModel;
  if (!options.includes(model)) return NextResponse.json({ error: `Model not allowed: ${model}` }, { status: 400 });

  const voice = (REALTIME_VOICES as readonly string[]).includes(body.voice as string) ? (body.voice as RealtimeVoice) : DEFAULT_VOICE;
  const vad = (TURN_DETECTION_MODES as readonly string[]).includes(body.turnDetection as string)
    ? (body.turnDetection as TurnDetectionMode)
    : 'server_vad';
  const effort = (REASONING_EFFORTS as readonly string[]).includes(body.reasoning as string)
    ? (body.reasoning as ReasoningEffort)
    : 'low';

  const speed = (GM_VOICE_SPEEDS as readonly number[]).includes(body.speed as number) ? (body.speed as number) : GM_VOICE_SPEED;

  const session = {
    type: 'realtime',
    model,
    instructions: buildSpikeInstructions(),
    tools: [SET_OFFER_TOOL],
    tool_choice: 'auto',
    output_modalities: ['audio'],
    reasoning: { effort },
    audio: {
      input: {
        transcription: { model: 'gpt-4o-transcribe', language: 'en' },
        turn_detection: turnDetection(vad),
      },
      output: { voice, speed },
    },
  };

  const startedAt = Date.now();
  const res = await fetch(MINT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      // Stable, privacy-preserving id for OpenAI abuse monitoring (docs: hashed user id, ≤128 chars).
      'OpenAI-Safety-Identifier': createHash('sha256').update(gate.user.id).digest('hex'),
    },
    body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: SECRET_TTL_S }, session }),
  });
  const mintMs = Date.now() - startedAt;

  const json = (await res.json().catch(() => null)) as { value?: string; expires_at?: number; error?: { message?: string } } | null;
  if (!res.ok || !json?.value) {
    const detail = json?.error?.message ?? `status ${res.status}`;
    console.error('[gm-call-spike] client secret mint failed:', detail);
    return NextResponse.json({ error: 'Could not start the call', detail }, { status: 502 });
  }

  return NextResponse.json({ key: json.value, expiresAt: json.expires_at ?? null, model, voice, speed, turnDetection: vad, reasoning: effort, mintMs });
}
