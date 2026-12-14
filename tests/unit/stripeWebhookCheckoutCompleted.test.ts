/**
 * The Stripe webhook logs one checkout_completed per session, with the paywall
 * the player came from, even when Stripe delivers the event twice; and a
 * failing analytics write never fails the webhook.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Row = { user_id: string | null; event: string; properties: Record<string, unknown> };
const rows: Row[] = [];
let failInsert = false;

function fakeService() {
  return {
    from: () => {
      const filters: [string, unknown][] = [];
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => { filters.push([col, v]); return q; },
        limit: async () => ({
          data: rows.filter(r => filters.every(([c, v]) =>
            c === 'event' ? r.event === v : c === 'properties->>session_id' ? r.properties.session_id === v : true)),
          error: null,
        }),
        insert: async (row: Row) => {
          if (failInsert) throw new Error('db down');
          rows.push(row);
          return { error: null };
        },
      };
      return q;
    },
  };
}

const { upsertSubscription } = vi.hoisted(() => ({ upsertSubscription: vi.fn(async () => {}) }));
let event: unknown;

vi.mock('@bs/core/billing', () => ({
  getStripe: () => ({
    webhooks: { constructEvent: () => event },
    subscriptions: { retrieve: async (id: string) => ({ id }) },
  }),
}));
vi.mock('@bs/core/podcast', () => ({ grantEpisodePack: async () => {} }));
vi.mock('@/lib/server/stripeSync', () => ({
  getServiceClient: () => fakeService(),
  resolveUserId: async () => 'user-1',
  saveCustomerId: async () => {},
  upsertSubscription,
}));

import { POST } from '@/app/api/stripe/webhook/route';

function deliver() {
  return POST(new Request('http://localhost/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': 'sig' },
    body: '{}',
  }));
}

function completed(sessionId: string, paywallFrom?: string) {
  return {
    id: `evt_${sessionId}`,
    type: 'checkout.session.completed',
    data: { object: {
      id: sessionId, mode: 'subscription', subscription: 'sub_1', customer: 'cus_1',
      metadata: { supabase_user_id: 'user-1', ...(paywallFrom ? { paywall_from: paywallFrom } : {}) },
    } },
  };
}

describe('webhook checkout_completed', () => {
  beforeEach(() => { rows.length = 0; failInsert = false; upsertSubscription.mockClear(); });

  it('two deliveries of the same session log one checkout_completed', async () => {
    event = completed('cs_1', 'sidebar');
    expect((await deliver()).status).toBe(200);
    expect((await deliver()).status).toBe(200);
    const done = rows.filter(r => r.event === 'checkout_completed');
    expect(done).toEqual([
      { user_id: 'user-1', event: 'checkout_completed', properties: { app: 'bs-football', from: 'sidebar', session_id: 'cs_1' } },
    ]);
    expect(upsertSubscription).toHaveBeenCalledTimes(2);
  });

  it('a session with no source is logged as unknown', async () => {
    event = completed('cs_2');
    await deliver();
    expect(rows[0].properties.from).toBe('unknown');
  });

  it('a failing analytics write does not fail the webhook', async () => {
    failInsert = true;
    event = completed('cs_3', 'ad_slot');
    expect((await deliver()).status).toBe(200);
    expect(upsertSubscription).toHaveBeenCalledTimes(1);
  });
});
