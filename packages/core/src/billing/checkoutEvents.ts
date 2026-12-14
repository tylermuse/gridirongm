/**
 * @bs/core/billing/checkoutEvents — server-side checkout rows in analytics_events.
 *
 * The client can't be trusted to log a checkout: the page navigates to Stripe
 * (and back) right after the click, which drops queued events. So the checkout
 * route logs `checkout_started` and the Stripe webhook logs
 * `checkout_completed`, each with the paywall the player came from
 * (`from`, see ../analytics/paywall.ts). /admin/analytics ranks paywalls by
 * these rows (admin_paywall_sources).
 *
 * Both are best effort: a failure here is logged and swallowed, so it can
 * never block a checkout or make the webhook return 500 (the Sep 24 outage
 * was a throwing webhook).
 */

import type { SupabaseClient } from '@supabase/supabase-js';

/** The slice of a Supabase client these helpers use, so tests can pass a fake. Passed as a
 *  getter so a missing service key throws inside the try, not in the route. */
type Service = Pick<SupabaseClient, 'from'>;

export async function logCheckoutStarted(
  getService: () => Service,
  row: { app: string; userId: string; from: string; priceId: string },
): Promise<void> {
  try {
    const { error } = await getService().from('analytics_events').insert({
      user_id: row.userId,
      event: 'checkout_started',
      properties: { app: row.app, from: row.from, price_id: row.priceId },
    });
    if (error) console.error('[checkout events] checkout_started insert failed:', error.message);
  } catch (err) {
    console.error('[checkout events] checkout_started failed:', err);
  }
}

/**
 * Log a completed subscription checkout once per Stripe session. Stripe
 * retries webhooks, so a row for this session_id already there means skip.
 */
export async function logCheckoutCompleted(
  getService: () => Service,
  row: { app: string; userId: string; from: string; sessionId: string },
): Promise<'inserted' | 'duplicate' | 'failed'> {
  try {
    const service = getService();
    const existing = await service
      .from('analytics_events')
      .select('id')
      .eq('event', 'checkout_completed')
      .eq('properties->>session_id', row.sessionId)
      .limit(1);
    if (existing.error) {
      console.error('[checkout events] checkout_completed lookup failed:', existing.error.message);
      return 'failed';
    }
    if ((existing.data ?? []).length > 0) return 'duplicate';
    const { error } = await service.from('analytics_events').insert({
      user_id: row.userId,
      event: 'checkout_completed',
      properties: { app: row.app, from: row.from, session_id: row.sessionId },
    });
    if (error) {
      console.error('[checkout events] checkout_completed insert failed:', error.message);
      return 'failed';
    }
    return 'inserted';
  } catch (err) {
    console.error('[checkout events] checkout_completed failed:', err);
    return 'failed';
  }
}
