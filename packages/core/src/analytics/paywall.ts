/**
 * @bs/core/analytics/paywall — which upsell sent a player to /pricing.
 *
 * Every in-app link to /pricing carries `?from=<source>`. The pricing page
 * fires `pricing_viewed { from }` (so does the in-place offer, UpgradeOffer,
 * with `inline: true`: the same funnel step without leaving the page), passes the source to checkout, and checkout
 * stamps it on the Stripe subscription (`paywall_from`) and on the
 * `checkout_started` / `checkout_completed` rows. /admin/analytics then ranks
 * paywalls by how many views they turn into paid subscriptions.
 *
 * One slug per distinct UI placement, not per file. Marketing/blog HTML keeps
 * a plain /pricing link and shows up as `from = none`.
 *
 * No React or Next imports, so server routes can use the validator too.
 */

export type PaywallSource =
  // Shared placements (both apps)
  | 'sidebar'
  | 'ad_slot'
  | 'ad_banner'
  | 'ad_break'
  | 'home_intro'
  | 'settings'
  | 'settings_card'
  | 'premium_gate'
  | 'broadcast'
  | 'spotlight_audio'
  | 'spotlight_show'
  | 'spotlight_poster'
  | 'spotlight_callin'
  | 'draft_intel'
  | 'draft_points'
  | 'draft_scout_out'
  | 'fa_intel'
  | 'fa_last_report'
  | 'fa_points'
  | 'pregame_show'
  | 'halftime_report'
  // Football high points (UpgradeOffer after a celebration, see upgradeMoments.ts)
  | 'moment_champion'
  | 'moment_clinch'
  | 'season_complete'
  | 'gm_call'
  | 'trades_gm_call'
  // Football 3D live sim (game page), from its upsell reason
  | 'sim3d_q1'
  | 'sim3d_q3'
  | 'sim3d_half'
  | 'sim3d_teaser_end'
  | 'sim3d_cap_out'
  | 'sim3d_locked'
  | 'game_ticker'
  // Hoops
  | 'court_cam'
  | 'court_cam_locked'
  | 'booth'
  | 'show_audio';

/** Slugs the server accepts for `from`; anything else is recorded as `unknown`. */
export const PAYWALL_FROM_RE = /^[a-z0-9_]{1,40}$/;

/** `from` as the server should store it: a valid slug, or `unknown`. */
export function sanitizePaywallFrom(from: unknown): string {
  return typeof from === 'string' && PAYWALL_FROM_RE.test(from) ? from : 'unknown';
}

/** `from` as read on /pricing: a valid slug, or `none` when the link had none. */
export function paywallFromParam(raw: string | null | undefined): string {
  if (raw == null || raw === '') return 'none';
  return PAYWALL_FROM_RE.test(raw) ? raw : 'unknown';
}

/**
 * The /pricing link for a placement: `/pricing?from=<source>` plus any extra
 * query params. A dynamic suffix (an upsell reason) is normalised to a valid
 * slug so a caller can pass `sim3d_${reason}` safely.
 */
export function pricingHref(from: PaywallSource | (string & {}), extra?: Record<string, string>): string {
  const slug = from.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'unknown';
  const params = new URLSearchParams({ from: slug, ...(extra ?? {}) });
  return `/pricing?${params.toString()}`;
}

/**
 * Where checkout should send a player back to when they bought from an
 * in-place offer (UpgradeOffer) instead of the pricing page: a plain path on
 * this site, or null. No query, hash, scheme or `//`, so it can be appended to
 * the app URL without becoming a redirect somewhere else.
 */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  return /^\/(?!\/)[A-Za-z0-9_\-./~%]*$/.test(raw) && !raw.includes('..') ? raw : null;
}
