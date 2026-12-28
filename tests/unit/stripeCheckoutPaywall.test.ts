/**
 * The checkout route stamps the paywall source on the Stripe session and logs
 * checkout_started server-side; a bad `from` becomes `unknown`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sessionsCreate = vi.fn(async (args: Record<string, unknown>) => ({ url: 'https://stripe.test/c/1', mode: args.mode }));
const inserted: Record<string, unknown>[] = [];
const trial = { days: 0, everSubscribed: false };

vi.mock('@bs/core/billing', () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } } }),
  PREMIUM_PRICE_ID: 'price_premium',
  PREMIUM_ANNUAL_PRICE_ID: 'price_annual',
  get PREMIUM_TRIAL_DAYS() { return trial.days; },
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
  hasEverSubscribed: async () => trial.everSubscribed,
}));

import { POST } from '@/app/api/stripe/checkout/route';

function post(body: Record<string, unknown>) {
  return POST(new Request('http://localhost/api/stripe/checkout', { method: 'POST', body: JSON.stringify(body) }));
}

describe('checkout route paywall attribution', () => {
  beforeEach(() => { sessionsCreate.mockClear(); inserted.length = 0; trial.days = 0; trial.everSubscribed = false; });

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

  it('sends an in-place buyer back to the page they were on', async () => {
    await post({ priceId: 'price_premium', from: 'draft_scout_out', returnTo: '/draft' });
    const args = sessionsCreate.mock.calls[0][0] as { success_url: string; cancel_url: string };
    expect(args.success_url).toMatch(/\/draft\?subscription=success&offer=draft_scout_out&session_id=\{CHECKOUT_SESSION_ID\}$/);
    expect(args.cancel_url).toMatch(/\/draft\?upgrade=canceled&offer=draft_scout_out$/);
  });

  it('ignores a returnTo that is not a plain path on this site', async () => {
    for (const returnTo of ['//evil.test', 'https://evil.test', '/draft?x=1', '/a/../b', 42]) {
      await post({ priceId: 'price_premium', from: 'sidebar', returnTo });
    }
    for (const call of sessionsCreate.mock.calls) {
      const args = call[0] as { success_url: string; cancel_url: string };
      expect(args.success_url).toMatch(/\/settings\?subscription=success&session_id=/);
      expect(args.cancel_url).toMatch(/\/pricing\?subscription=canceled$/);
    }
  });

  it('sells the annual price, and no trial unless one is configured', async () => {
    const res = await post({ priceId: 'price_annual', from: 'sidebar' });
    expect((await res.json()).url).toBe('https://stripe.test/c/1');
    const args = sessionsCreate.mock.calls[0][0] as { line_items: { price: string }[]; subscription_data: Record<string, unknown> };
    expect(args.line_items[0].price).toBe('price_annual');
    expect(args.subscription_data).not.toHaveProperty('trial_period_days');
  });

  it('gives the trial to a first-time subscriber only', async () => {
    trial.days = 7;
    await post({ priceId: 'price_premium', from: 'sidebar' });
    trial.everSubscribed = true;
    await post({ priceId: 'price_premium', from: 'sidebar' });
    const subs = sessionsCreate.mock.calls.map(c => (c[0] as { subscription_data: Record<string, unknown> }).subscription_data);
    expect(subs[0].trial_period_days).toBe(7);
    expect(subs[1]).not.toHaveProperty('trial_period_days');
    expect(subs[1].metadata).toMatchObject({ paywall_from: 'sidebar' });
  });
});
