import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Resend delivers webhooks through Svix. Each request carries three headers:
 *   svix-id, svix-timestamp (unix seconds), svix-signature ("v1,<base64> v1,<base64> ...")
 * The signature is HMAC-SHA256 over `${id}.${timestamp}.${rawBody}`, keyed with
 * the base64 part of the endpoint secret (the text after "whsec_").
 */

const TOLERANCE_S = 5 * 60;

export type SvixHeaders = { id: string | null; timestamp: string | null; signature: string | null };

export function verifyResendSignature(
  secret: string,
  headers: SvixHeaders,
  rawBody: string,
  nowS: number = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowS - ts) > TOLERANCE_S) return false;

  let key: Buffer;
  try {
    key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  } catch {
    return false;
  }
  if (key.length === 0) return false;

  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest();

  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',', 2);
    if (version !== 'v1' || !value) return false;
    let given: Buffer;
    try {
      given = Buffer.from(value, 'base64');
    } catch {
      return false;
    }
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export type Undeliverable = { emailId: string; kind: 'bounce' | 'complaint' };

/**
 * Picks out the events that mean "stop mailing this address": a hard bounce or
 * a spam complaint. A soft (transient) bounce, such as a full mailbox, is ignored.
 */
export function parseUndeliverable(payload: unknown): Undeliverable | null {
  if (!payload || typeof payload !== 'object') return null;
  const { type, data } = payload as { type?: unknown; data?: unknown };
  if (!data || typeof data !== 'object') return null;
  const emailId = (data as { email_id?: unknown }).email_id;
  if (typeof emailId !== 'string' || !emailId) return null;

  if (type === 'email.complained') return { emailId, kind: 'complaint' };
  if (type !== 'email.bounced') return null;

  const bounceType = (data as { bounce?: { type?: unknown } }).bounce?.type;
  if (typeof bounceType === 'string' && /transient/i.test(bounceType)) return null;
  return { emailId, kind: 'bounce' };
}
