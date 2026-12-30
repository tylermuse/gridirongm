import { NextResponse } from 'next/server';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { consumePodcastCredit, getServiceClient, readCredits, refundPodcastCredit } from '@bs/core/podcast';
import { availableWriters } from '@bs/core/show/writer';
import type { ShowCredits } from '@/lib/show/episode';
import { sanitizeEpisode } from '@/lib/show/notes';
import { readPayload, streamEpisode, supabaseAdmin, writePayload } from '@/lib/show/produce';

/**
 * Team Spotlight, the weekly show with Marcus Cole and Tony Blaze.
 *
 * The limits are BS Football's and BS Hoops', from the same account
 * (@bs/core/podcast): Premium only, a monthly number of new episodes shared
 * across all three games, and an episode that has been made once replays free.
 *
 * GET  → how many episodes the viewer has left.
 * POST → the episode. From the cache: the whole thing as JSON ({ blocks }).
 *        Otherwise (one episode credit) a stream, one JSON object per line:
 *          {"type":"block","index":n,"topic":t,"audio":"<b64 mp3>","lines":[…]}
 *          {"type":"done"} | {"type":"error","message":…}
 *        A credit is given back when the episode could not be finished.
 */

// Writing and voicing run inside the streamed response.
export const maxDuration = 120;

/** Vercel preview deployments let anyone watch, so a build can be tried on a phone (as in the other two apps). */
const openPreview = (): boolean => process.env.VERCEL_ENV === 'preview';

export async function GET() {
  const none: ShowCredits = { signedIn: false, premium: false, remaining: 0, limit: 0, resetAt: null };
  try {
    const authClient = await createSupabaseServer();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) return NextResponse.json(none, { headers: { 'Cache-Control': 'no-store' } });
    const c = await readCredits(getServiceClient(), user.id, user.created_at);
    const body: ShowCredits = { signedIn: true, premium: c.tier === 'premium', remaining: c.remaining, limit: c.limit, resetAt: c.resetAt };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Spotlight Show credits error:', err);
    return NextResponse.json(none, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    if (!process.env.ELEVENLABS_API_KEY || !availableWriters().length) {
      return NextResponse.json({ error: 'The show is not set up on this site yet.' }, { status: 503 });
    }
    const episode = sanitizeEpisode(await request.json().catch(() => null));
    if (!episode) return NextResponse.json({ error: 'An episode needs a school and topics.' }, { status: 400 });

    const open = openPreview();
    const authClient = await createSupabaseServer();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user && !open) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

    const sb = supabaseAdmin();
    // Only Premium members watch, cached or not; a cached episode costs them nothing.
    if (!open && user) {
      const credits = await readCredits(getServiceClient(), user.id, user.created_at);
      if (credits.tier !== 'premium') return NextResponse.json({ error: 'Premium subscription required' }, { status: 403 });
    }
    const cached = await readPayload(sb, episode);
    if (cached) return new NextResponse(cached, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=604800' } });

    // A new episode: one credit (402 when the month's are used up).
    let charged: 'month' | 'bonus' | undefined;
    if (!open && user) {
      const consumed = await consumePodcastCredit(getServiceClient(), user.id, user.created_at);
      if (!consumed.ok) return NextResponse.json({ error: consumed.error, state: consumed.state }, { status: consumed.status });
      charged = consumed.charged;
    }

    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + '\n'));
        try {
          const payload = await streamEpisode(episode, send);
          send({ type: 'done' });
          await writePayload(sb, episode, payload);
        } catch (err) {
          console.error('Spotlight Show stream error:', err);
          // The episode was not finished and is not cached: it does not count against them.
          if (user) await refundPodcastCredit(getServiceClient(), user.id, charged);
          const quota = (err as Error & { status?: number }).status === 402;
          send({ type: 'error', message: quota ? 'The studio voices are over capacity right now. Try again later.' : err instanceof Error && err.name === 'WriterUnavailableError' ? err.message : 'The show could not be finished. Try again in a little while.' });
        } finally {
          controller.close();
        }
      },
    });
    return new NextResponse(stream, {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
    });
  } catch (err) {
    console.error('Spotlight Show API error:', err);
    return NextResponse.json({ error: 'The show could not be started.' }, { status: 500 });
  }
}
