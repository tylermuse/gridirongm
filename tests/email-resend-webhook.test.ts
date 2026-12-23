import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseUndeliverable, verifyResendSignature } from '@/lib/server/email/resendWebhook';

const key = Buffer.from('test-signing-key-for-bs-sports');
const secret = `whsec_${key.toString('base64')}`;
const body = JSON.stringify({ type: 'email.bounced', data: { email_id: 'abc' } });
const now = 1_766_000_000;

function sign(id: string, ts: number, raw: string, k: Buffer = key) {
  return `v1,${createHmac('sha256', k).update(`${id}.${ts}.${raw}`).digest('base64')}`;
}

describe('verifyResendSignature', () => {
  it('accepts a correct signature', () => {
    const headers = { id: 'msg_1', timestamp: String(now), signature: sign('msg_1', now, body) };
    expect(verifyResendSignature(secret, headers, body, now)).toBe(true);
  });

  it('accepts when any listed signature matches', () => {
    const headers = { id: 'msg_1', timestamp: String(now), signature: `v1,AAAA ${sign('msg_1', now, body)}` };
    expect(verifyResendSignature(secret, headers, body, now)).toBe(true);
  });

  it('rejects a changed body, a wrong key, an old timestamp and missing headers', () => {
    const good = { id: 'msg_1', timestamp: String(now), signature: sign('msg_1', now, body) };
    expect(verifyResendSignature(secret, good, body + ' ', now)).toBe(false);
    expect(
      verifyResendSignature(secret, { ...good, signature: sign('msg_1', now, body, Buffer.from('other')) }, body, now),
    ).toBe(false);
    expect(verifyResendSignature(secret, good, body, now + 10 * 60)).toBe(false);
    expect(verifyResendSignature(secret, { ...good, signature: null }, body, now)).toBe(false);
    expect(verifyResendSignature('', good, body, now)).toBe(false);
  });
});

describe('parseUndeliverable', () => {
  it('flags hard bounces and complaints', () => {
    expect(parseUndeliverable({ type: 'email.bounced', data: { email_id: 'e1', bounce: { type: 'Permanent' } } })).toEqual({
      emailId: 'e1',
      kind: 'bounce',
    });
    expect(parseUndeliverable({ type: 'email.bounced', data: { email_id: 'e2' } })).toEqual({ emailId: 'e2', kind: 'bounce' });
    expect(parseUndeliverable({ type: 'email.complained', data: { email_id: 'e3' } })).toEqual({
      emailId: 'e3',
      kind: 'complaint',
    });
  });

  it('ignores soft bounces, other events and malformed payloads', () => {
    expect(parseUndeliverable({ type: 'email.bounced', data: { email_id: 'e1', bounce: { type: 'Transient' } } })).toBeNull();
    expect(parseUndeliverable({ type: 'email.delivered', data: { email_id: 'e1' } })).toBeNull();
    expect(parseUndeliverable({ type: 'email.bounced', data: {} })).toBeNull();
    expect(parseUndeliverable(null)).toBeNull();
    expect(parseUndeliverable('x')).toBeNull();
  });
});
