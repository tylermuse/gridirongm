import { NextResponse } from 'next/server';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient } from '@bs/core/podcast';
import { parseGmCallEnd } from '@/lib/gmCall/server';

/**
 * /api/gm-call/end — records how a GM call ended (spec §5.3): outcome,
 * duration, offers made and token usage, on the row /api/gm-call/session wrote.
 *
 * Safe to call twice (only a call with no end yet is updated) and from
 * navigator.sendBeacon, which posts the JSON as text with the session cookie.
 */
export async function POST(request: Request) {
  const authClient = await createSupabaseServer();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: 'sign_in' }, { status: 401 });

  const end = parseGmCallEnd(await request.text());
  if (!end) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const { data, error } = await getServiceClient()
    .from('gm_calls')
    .update({
      ended_at: new Date().toISOString(),
      outcome: end.outcome,
      duration_s: end.durationS,
      offers: end.offers,
      input_tokens: end.inputTokens,
      output_tokens: end.outputTokens,
    })
    .eq('id', end.callId)
    .eq('user_id', user.id)
    .is('ended_at', null)
    .select('id');
  if (error) {
    console.error('[gm-call] could not record call end:', error.message);
    return NextResponse.json({ error: 'not_recorded' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, recorded: (data?.length ?? 0) > 0 });
}
