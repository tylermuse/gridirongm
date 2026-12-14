/**
 * The checkout route stamps the paywall source on the Stripe session and logs
 * checkout_started server-side; a bad `from` becomes `unknown`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sessionsCreate = vi.fn(async (args: Record<string, unknown>) => ({ url: 'https://stripe.test/c/1', mode: args.mode }));
const inserted: Record<string, unknown>[] = [];

vi.mock('@bs/core/billing', () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } } }),
  PREMIUM_PRICE_ID: 'price_premium',
  LEGACY_PAID_PRICE_IDS: [],
  EPISODE_PACK: { priceId: 'price_pack', credits: 5 },
}));
vi.mock('@bs/core/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: 'a@b.c', created_at: '2026-12-01T00:00:00Z' } }, error: null }) } }),
}));
vi.mock('@bs/core/podcast', () => ({
  readCredits: async () => ({ tier: 'free' }),
  getServiceClient: () => ({
    from: () => ({ insert: async (row: Record<string, unknown>) => { inserted.push(row); return { error: null }; } }),
  }),
}));
vi.mock('@bs/core/analytics/attribution', () => ({ attributionMetadata: async () => ({ signup_app: 'bs-football' }) }));
vi.mock('@/lib/server/stripeSync', () => ({
  getOrCreateCustomerId: async () => 'cus_1',
  hasLiveSubscription: async () => false,
}));

import { POST } from '@/app/api/stripe/checkout/route';

function post(body: Record<string, unknown>) {
  return POST(new Request('http://localhost/api/stripe/checkout', { method: 'POST', body: JSON.stringify(body) }));
}

describe('checkout route paywall attribution', () => {
  beforeEach(() => { sessionsCreate.mockClear(); inserted.length = 0; });

  it('puts paywall_from on the session and the subscription, and logs checkout_started', async () => {
    const res = await post({ priceId: 'price_premium', from: 'sim3d_q1' });
    expect((await res.json()).url).toBe('https://stripe.test/c/1');
    const args = sessionsCreate.mock.calls[0][0] as { metadata: Record<string, string>; subscription_data: { metadata: Record<string, string> } };
    expect(args.metadata.paywall_from).toBe('sim3d_q1');
    expect(args.subscription_data.metadata.paywall_from).toBe('sim3d_q1');
    expect(args.subscription_data.metadata.signup_app).toBe('bs-football');
    expect(inserted).toEqual([
      { user_id: 'user-1', event: 'checkout_started', properties: { app: 'bs-football', from: 'sim3d_q1', price_id: 'price_premium' } },
    ]);
  });

  it('records a bad or missing from as unknown', async () => {
    await post({ priceId: 'price_premium', from: 'DROP TABLE;' });
    await post({ priceId: 'price_premium' });
    const froms = sessionsCreate.mock.calls.map(c => (c[0] as { metadata: Record<string, string> }).metadata.paywall_from);
    expect(froms).toEqual(['unknown', 'unknown']);
  });
});
