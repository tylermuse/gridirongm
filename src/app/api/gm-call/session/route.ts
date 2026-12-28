import { NextResponse } from 'next/server';
import { createHash, randomUUID } from 'node:crypto';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import {
  GM_CALL_SECRET_TTL_S,
  accessDenial,
  buildLiveSessionRequest,
  buildRealtimeSession,
  capDenial,
  parseGmCallRequest,
  readGmCallConfig,
  startOfUtcDay,
  usesLiveEngine,
} from '@/lib/gmCall/server';
import { liveVoiceFor } from '@/lib/gmCall/live';

/**
 * /api/gm-call/session — GM Trade Calls (spec §5.3).
 *
 * GET  → whether the signed-in player may call right now, for the Trades page
 *        button: { enabled, eligible, reason? }. Guests get reason 'sign_in'.
 * POST → starts a call. Body: { mode, persona, context, openingOffer, direction?, sdp? }
 *        from the engine in src/lib/gmCall. Checks GM_CALLS, Premium (admins
 *        always pass), the per-user and all-users daily caps, records the call
 *        in gm_calls, then:
 *        - a spoken call (with the browser's WebRTC offer in `sdp`) starts a
 *          GPT-Live session and returns { engine: 'live', sdp, model, voice, callId, mode };
 *        - a typed call, or a spoken one with GM_CALL_VOICE_ENGINE=realtime or
 *          from a browser tab loaded before GPT-Live shipped (no `sdp`), mints a
 *          60-second OpenAI Realtime client secret and returns
 *          { engine: 'realtime', key, model, voice, callId, mode }.
 *        Either way the GM's prompt and tools are set here, on the server.
 *
 * Nothing about the conversation is stored: no audio, no transcript.
 */

const MINT_URL = 'https://api.openai.com/v1/realtime/client_secrets';
const LIVE_SESSIONS_URL = 'https://api.openai.com/v1/live/sessions';

async function whoIsCalling() {
  const authClient = await createSupabaseServer();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return { user: null, tier: 'free' as const, isAdmin: false };
  const credits = await readCredits(getServiceClient(), user.id, user.created_at);
  return { user, tier: credits.tier, isAdmin: credits.isAdmin };
}

async function countToday(userId: string) {
  const service = getServiceClient();
  const since = startOfUtcDay();
  const [mine, all] = await Promise.all([
    service.from('gm_calls').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('started_at', since),
    service.from('gm_calls').select('id', { count: 'exact', head: true }).gte('started_at', since),
  ]);
  if (mine.error || all.error) return null;
  return { userToday: mine.count ?? 0, allToday: all.count ?? 0 };
}

export async function GET() {
  const config = readGmCallConfig();
  const caller = await whoIsCalling();
  const denied = accessDenial(config, { signedIn: !!caller.user, tier: caller.tier, isAdmin: caller.isAdmin });
  const enabled = config.flag === 'on' || (config.flag === 'admin' && caller.isAdmin);
  if (denied) return NextResponse.json({ enabled, eligible: false, reason: denied.code });
  const counts = await countToday(caller.user!.id);
  if (!counts) return NextResponse.json({ enabled, eligible: false, reason: 'not_ready' });
  const capped = capDenial(config, counts, caller.isAdmin);
  return NextResponse.json(capped ? { enabled, eligible: false, reason: capped.code } : { enabled, eligible: true });
}

export async function POST(request: Request) {
  const config = readGmCallConfig();
  const caller = await whoIsCalling();
  const denied = accessDenial(config, { signedIn: !!caller.user, tier: caller.tier, isAdmin: caller.isAdmin });
  if (denied) return NextResponse.json({ error: denied.code }, { status: denied.status });
  const user = caller.user!;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'not_configured' }, { status: 503 });

  const parsed = parseGmCallRequest(await request.text());
  if (!parsed.ok) return NextResponse.json({ error: 'bad_request', detail: parsed.error }, { status: 400 });

  // The caps need the gm_calls table. Until the migration is applied, no call starts.
  const counts = await countToday(user.id);
  if (!counts) return NextResponse.json({ error: 'not_ready' }, { status: 503 });
  const capped = capDenial(config, counts, caller.isAdmin);
  if (capped) return NextResponse.json({ error: capped.code }, { status: capped.status });

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    // Stable, privacy-preserving id for OpenAI abuse monitoring (hashed user id).
    'OpenAI-Safety-Identifier': createHash('sha256').update(user.id).digest('hex'),
  };
  const live = usesLiveEngine(config, parsed.value);
  const model = live ? config.liveModel : config.model;

  let connection: { engine: 'live'; sdp: string } | { engine: 'realtime'; key: string };
  if (live) {
    // No client secret on GPT-Live: this request starts the session (and its billing) and returns the WebRTC answer.
    const res = await fetch(LIVE_SESSIONS_URL, { method: 'POST', headers, body: JSON.stringify(buildLiveSessionRequest(parsed.value, config)) });
    const json = (await res.json().catch(() => null)) as { transport?: { sdp?: string }; error?: { message?: string } } | null;
    const answer = json?.transport?.sdp;
    if (!res.ok || !answer) {
      console.error('[gm-call] live session create failed:', json?.error?.message ?? `status ${res.status}`);
      return NextResponse.json({ error: 'connect_failed' }, { status: 502 });
    }
    connection = { engine: 'live', sdp: answer };
  } else {
    const res = await fetch(MINT_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: GM_CALL_SECRET_TTL_S },
        session: buildRealtimeSession(parsed.value, config.model),
      }),
    });
    const json = (await res.json().catch(() => null)) as { value?: string; error?: { message?: string } } | null;
    if (!res.ok || !json?.value) {
      console.error('[gm-call] client secret mint failed:', json?.error?.message ?? `status ${res.status}`);
      return NextResponse.json({ error: 'connect_failed' }, { status: 502 });
    }
    connection = { engine: 'realtime', key: json.value };
  }

  const callId = randomUUID();
  const { error: insertError } = await getServiceClient().from('gm_calls').insert({
    id: callId,
    user_id: user.id,
    mode: parsed.value.mode,
    model,
    tier: caller.tier,
    team_id: parsed.value.context.ai.id,
  });
  // The counts query just worked, so this is a transient failure: let the call
  // go ahead rather than strand a player with a started call, and log it.
  if (insertError) console.error('[gm-call] could not record call start:', insertError.message);

  return NextResponse.json({
    ...connection,
    model,
    voice: parsed.value.mode !== 'voice' ? null : live ? liveVoiceFor(parsed.value.persona.voice) : parsed.value.persona.voice,
    mode: parsed.value.mode,
    callId,
  });
}
