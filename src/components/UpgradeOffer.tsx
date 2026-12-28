'use client';

/**
 * The in-place Premium offer (see @/lib/upgradeOffer). Mounted once in
 * Providers. It has three jobs:
 *
 *  1. Show the offer over the page when a wall calls openUpgradeOffer(), with
 *     a button that goes straight to Stripe Checkout and comes back here.
 *  2. Pick the purchase back up after a signed-out player signs in
 *     (?intent=checkout&offer=<slug> on the page they were on).
 *  3. Confirm the upgrade when Stripe sends them back
 *     (?subscription=success&offer=<slug>).
 *
 * The offer fires `pricing_viewed { from, inline: true }`, the same funnel
 * step the pricing page logs, so /admin/analytics keeps ranking each wall by
 * views to paid.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { trackEvent } from '@bs/core/analytics/track';
import { pricingHref, sanitizePaywallFrom, type PaywallSource } from '@bs/core/analytics/paywall';
import { loginHref } from '@bs/core/analytics/signup';
import { PREMIUM_PRICE_ID, PODCAST_CREDITS_PER_MONTH, getScoutingAllocations } from '@bs/core/billing';
import { offerKind, useUpgradeOffer, type OfferKind } from '@/lib/upgradeOffer';

const PRICE = '$4.99/mo';
const FREE = getScoutingAllocations('free', false);
const PREMIUM = getScoutingAllocations('premium', false);
const MORE_SCOUT = PREMIUM.scoutPoints - FREE.scoutPoints;
const MORE_INTEL = PREMIUM.intelReports - FREE.intelReports;

const COPY: Record<OfferKind, { icon: string; title: string; body: string; done: string }> = {
  scout: {
    icon: '🔎',
    title: "You're out of scout points",
    body: `Premium gives you ${PREMIUM.scoutPoints} scout points every draft. Upgrade now and ${MORE_SCOUT} more are added to this draft.`,
    done: `${MORE_SCOUT} more scout points are in this draft. Keep scouting.`,
  },
  intel: {
    icon: '🕵️',
    title: "You're out of intel reports",
    body: `Premium gives you ${PREMIUM.intelReports} intel reports every offseason. Upgrade now and ${MORE_INTEL} more are added to this one.`,
    done: `${MORE_INTEL} more intel reports are ready to use.`,
  },
  audio: {
    icon: '🔊',
    title: 'Hear Marcus & Tony call your games',
    body: 'Premium turns on the live audio broadcast, the pregame show and the halftime breakdown for every game.',
    done: 'The live broadcast, pregame show and halftime breakdown are unlocked.',
  },
};

/** What else comes with Premium, minus the thing the headline already sold. */
function alsoIncluded(kind: OfferKind): string[] {
  return [
    'No ads',
    kind !== 'audio' && 'Live audio broadcast of every game',
    kind !== 'scout' && `${PREMIUM.scoutPoints} scout points every draft`,
    kind !== 'intel' && `${PREMIUM.intelReports} free-agent intel reports`,
    `${PODCAST_CREDITS_PER_MONTH.premium} Team Spotlight episodes a month`,
  ].filter((x): x is string => !!x);
}

/** Drop this component's own query params once they have been acted on. */
function stripParams(keys: string[]): void {
  const params = new URLSearchParams(window.location.search);
  for (const k of keys) params.delete(k);
  const qs = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
}

export function UpgradeOffer() {
  const router = useRouter();
  const { user, tier, loading: subLoading } = useSubscription();
  const source = useUpgradeOffer(s => s.source);
  const close = useUpgradeOffer(s => s.close);
  const busy = useUpgradeOffer(s => s.busy);
  const error = useUpgradeOffer(s => s.error);
  const confirm = useUpgradeOffer(s => s.confirm);
  const [slow, setSlow] = useState(false);

  const kind = offerKind(source);
  const isPremium = tier === 'premium';

  const startCheckout = useCallback(async (from: string) => {
    const { setBusy, setError } = useUpgradeOffer.getState();
    if (!PREMIUM_PRICE_ID) { setError('Premium is not set up yet. Please try again later.'); return; }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priceId: PREMIUM_PRICE_ID, from, returnTo: window.location.pathname }),
      });
      const data = await res.json();
      if (data.url) { window.location.href = data.url; return; }
      setError(data.error || 'Could not start checkout. Please try again.');
    } catch {
      setError('Could not start checkout. Please try again.');
    }
  }, []);

  // 1. A wall opened the offer.
  useEffect(() => {
    if (!source) return;
    trackEvent('pricing_viewed', { from: source, inline: true, canceled: false });
  }, [source]);

  // A wall without an offer of its own falls back to the pricing page.
  useEffect(() => {
    if (source && !kind) { close(); router.push(pricingHref(source)); }
  }, [source, kind, close, router]);

  // 2 + 3. Back from sign-in or from Stripe. Read once per page load, after
  // auth has settled. `subscription` / `session_id` are left for
  // SubscriptionProvider's checkout sync to read; they are cleared below.
  const returnHandled = useRef(false);
  useEffect(() => {
    if (returnHandled.current || subLoading) return;
    returnHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    const offer = params.get('offer');
    if (!offer) return;
    const from = sanitizePaywallFrom(offer);
    const offered = offerKind(from);
    if (params.get('subscription') === 'success') {
      if (offered) useUpgradeOffer.getState().setConfirm(offered);
      return;
    }
    if (params.get('upgrade') === 'canceled') {
      trackEvent('upgrade_offer_checkout_canceled', { from });
      stripParams(['upgrade', 'offer']);
      return;
    }
    if (params.get('intent') === 'checkout') {
      stripParams(['intent', 'offer']);
      // Signed in to an account that already has Premium: nothing to sell.
      if (user && !isPremium && offered) {
        useUpgradeOffer.getState().open(from as PaywallSource);
        void startCheckout(from);
      }
    }
  }, [subLoading, user, isPremium, startCheckout]);

  // The subscription can take a moment to show up after Stripe sends them back.
  useEffect(() => {
    if (!confirm || isPremium) return;
    const t = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(t);
  }, [confirm, isPremium]);

  const dismissConfirm = useCallback(() => {
    useUpgradeOffer.getState().setConfirm(null);
    stripParams(['subscription', 'offer']);
  }, []);

  const dismissOffer = useCallback(() => {
    if (source) trackEvent('upgrade_offer_dismissed', { from: source });
    close();
  }, [source, close]);

  // Bought on another tab, or the tier resolved late: no offer to show.
  useEffect(() => {
    if (source && isPremium && !subLoading) close();
  }, [source, isPremium, subLoading, close]);

  const showing = confirm ? 'confirm' : source && kind && !isPremium ? 'offer' : null;

  useEffect(() => {
    if (!showing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showing === 'confirm') dismissConfirm(); else dismissOffer();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showing, dismissConfirm, dismissOffer]);

  if (!showing) return null;

  const onUpgrade = () => {
    if (!source) return;
    trackEvent('upgrade_offer_cta', { from: source, signed_in: !!user });
    if (!user) {
      // Keep the purchase going through sign-in: they land back on this page
      // and effect 2 above sends them on to checkout.
      trackEvent('pricing_signup_required', { from: source, inline: true });
      router.push(loginHref('upgrade_offer', { next: `${window.location.pathname}?intent=checkout&offer=${source}` }));
      close();
      return;
    }
    void startCheckout(source);
  };

  const copy = COPY[confirm ?? kind!];
  const onBackdrop = showing === 'confirm' ? dismissConfirm : dismissOffer;

  return (
    <div
      className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onBackdrop}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-offer-title"
        className="relative w-full sm:max-w-md bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onBackdrop}
          aria-label="Close"
          className="absolute top-2 right-2 w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-xl leading-none text-[var(--text-sec)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          ✕
        </button>

        {showing === 'confirm' ? (
          <>
            <div className="text-3xl mb-2" aria-hidden>{isPremium ? '🎉' : '⏳'}</div>
            <h2 id="upgrade-offer-title" className="text-lg font-black pr-8">
              {isPremium ? "You're on Premium" : 'Finishing your upgrade…'}
            </h2>
            <p className="text-sm text-[var(--text-sec)] mt-1.5">
              {isPremium
                ? copy.done
                : slow
                  ? 'Your payment went through. Premium can take a minute to show up. If it has not, refresh the page.'
                  : 'Your payment went through. Turning Premium on now.'}
            </p>
            <button
              onClick={dismissConfirm}
              className="mt-5 w-full h-11 rounded-lg bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 transition-colors"
            >
              {isPremium ? 'Back to it' : 'OK'}
            </button>
          </>
        ) : (
          <>
            <div className="text-3xl mb-2" aria-hidden>{copy.icon}</div>
            <h2 id="upgrade-offer-title" className="text-lg font-black pr-8">{copy.title}</h2>
            <p className="text-sm text-[var(--text-sec)] mt-1.5">{copy.body}</p>

            <div className="mt-4 rounded-lg bg-[var(--surface-2)] p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">Also in Premium</div>
              <ul className="mt-1.5 space-y-1">
                {alsoIncluded(kind!).map(line => (
                  <li key={line} className="flex gap-2 text-sm">
                    <span className="text-green-600 font-bold" aria-hidden>✓</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{error}</p>}

            <button
              onClick={onUpgrade}
              disabled={busy}
              className="mt-4 w-full h-12 rounded-lg bg-blue-600 text-white text-base font-bold hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Opening checkout…' : user ? `Upgrade for ${PRICE}` : `Sign in and upgrade for ${PRICE}`}
            </button>
            <p className="mt-2 text-center text-xs text-[var(--text-sec)]">
              Cancel anytime. You come straight back to this page.
            </p>
            <div className="mt-3 flex items-center justify-between text-xs font-semibold">
              <button onClick={dismissOffer} className="h-9 px-2 -ml-2 text-[var(--text-sec)] hover:text-[var(--text)]">
                Not now
              </button>
              <Link
                href={pricingHref(source!)}
                onClick={() => close()}
                className="h-9 px-2 -mr-2 inline-flex items-center text-blue-600 hover:underline"
              >
                Compare plans
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default UpgradeOffer;
