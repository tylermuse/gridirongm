import { NextResponse } from 'next/server';
import { parseUndeliverable, verifyResendSignature } from '@/lib/server/email/resendWebhook';
import { markUndeliverable } from '@/lib/server/emailPrefs';

/**
 * POST /api/email/resend-webhook
 *
 * Resend calls this for email events. On a hard bounce or a spam complaint for
 * one of our marketing emails, the player is opted out of marketing email
 * (opt_out_source 'bounce' or 'complaint'), so no later drip goes to an address
 * that can't or won't take it. Every audience query already skips opted-out players.
 *
 * Needs RESEND_WEBHOOK_SECRET (the endpoint's signing secret from Resend).
 * Events for emails we didn't log (Supabase Auth emails, for example) are ignored.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: 'not configured' }, { status: 503 });

  const rawBody = await request.text();
  const valid = verifyResendSignature(
    secret,
    {
      id: request.headers.get('svix-id'),
      timestamp: request.headers.get('svix-timestamp'),
      signature: request.headers.get('svix-signature'),
    },
    rawBody,
  );
  if (!valid) return NextResponse.json({ ok: false }, { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const event = parseUndeliverable(payload);
  if (!event) return NextResponse.json({ ok: true, ignored: true });

  const result = await markUndeliverable(event.emailId, event.kind);
  // 5xx makes Resend retry later; an email we never logged is not an error.
  if (result === 'unavailable') return NextResponse.json({ ok: false }, { status: 503 });
  return NextResponse.json({ ok: true, result });
}
