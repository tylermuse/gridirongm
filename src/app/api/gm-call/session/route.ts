import { NextResponse } from 'next/server';
import { createHash, randomUUID } from 'node:crypto';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import {
  GM_CALL_SECRET_TTL_S,
  accessDenial,
  buildRealtimeSession,
  capDenial,
  parseGmCallRequest,
  readGmCallConfig,
  startOfUtcDay,
} from '@/lib/gmCall/server';

/**
 * /api/gm-call/session — GM Trade Calls (spec §5.3).
 *
 * GET  → whether the signed-in player may call right now, for the Trades page
 *        button: { enabled, eligible, reason? }. Guests get reason 'sign_in'.
 * POST → starts a call. Body: { mode, persona, context, openingOffer, direction? } from
 *        the engine in src/lib/gmCall. Checks GM_CALLS, Premium (admins always
 *        pass), the per-user and all-users daily caps, then mints a 60-second
 *        OpenAI Realtime client secret with the GM's prompt and tools set at
 *        mint time, records the call in gm_calls, and returns
 *        { key, model, voice, callId, mode }.
 *
 * Nothing about the conversation is stored: no audio, no transcript.
 */

const MINT_URL = 'https://api.openai.com/v1/realtime/client_secrets';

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

  const res = await fetch(MINT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      // Stable, privacy-preserving id for OpenAI abuse monitoring (hashed user id).
      'OpenAI-Safety-Identifier': createHash('sha256').update(user.id).digest('hex'),
    },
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

  const callId = randomUUID();
  const { error: insertError } = await getServiceClient().from('gm_calls').insert({
    id: callId,
    user_id: user.id,
    mode: parsed.value.mode,
    model: config.model,
    tier: caller.tier,
    team_id: parsed.value.context.ai.id,
  });
  // The counts query just worked, so this is a transient failure: let the call
  // go ahead rather than strand a player with a minted key, and log it.
  if (insertError) console.error('[gm-call] could not record call start:', insertError.message);

  return NextResponse.json({
    key: json.value,
    model: config.model,
    voice: parsed.value.mode === 'voice' ? parsed.value.persona.voice : null,
    mode: parsed.value.mode,
    callId,
  });
}
