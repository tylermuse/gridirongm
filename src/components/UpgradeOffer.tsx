'use client';

/**
 * The in-place Premium offer (see @/lib/upgradeOffer). Mounted once in
 * Providers. It has four jobs:
 *
 *  1. Show the offer over the page when a wall calls openUpgradeOffer(), with
 *     a button that goes straight to Stripe Checkout and comes back here.
 *  2. Pick the purchase back up after a signed-out player signs in
 *     (?intent=checkout&offer=<slug> on the page they were on).
 *  3. Confirm the upgrade when Stripe sends them back
 *     (?subscription=success&offer=<slug>).
 *  4. At a title or a playoff berth, offer Premium to a signed-in free player
 *     and a free account to a guest (see @/lib/upgradeMoments).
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
import { PODCAST_CREDITS_PER_MONTH, PREMIUM_TRIAL_DAYS, getScoutingAllocations, premiumPlan, premiumPlans, type PlanInterval } from '@bs/core/billing';
import { useGameStore, flushPendingSave, whenSaveLoadSettles } from '@/lib/engine/store';
import { useMomentQueue } from '@/lib/engine/momentQueue';
import { readGuestBackupState, setGuestBackupIntent } from '@/lib/guestBackup';
import { claimHighPoint, highPointInRun, highPointOffer, seasonCompleted, type HighPoint } from '@/lib/upgradeMoments';
import { offerKind, useUpgradeOffer, type OfferKind } from '@/lib/upgradeOffer';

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
    title: "You're out of scout reports",
    body: `A scout report tells you if he will sign, his price, his medical and where his rating is heading. Premium gives you ${PREMIUM.intelReports} every offseason. Upgrade now and ${MORE_INTEL} more are added to this one.`,
    done: `${MORE_INTEL} more scout reports are ready to use.`,
  },
  audio: {
    icon: '🔊',
    title: 'Hear Marcus & Tony call your games',
    body: 'Premium turns on the live audio broadcast, the pregame show and the halftime breakdown for every game.',
    done: 'The live broadcast, pregame show and halftime breakdown are unlocked.',
  },
  champion: {
    icon: '🏆',
    title: 'Champions. Now go for two.',
    body: `Premium gives you ${PREMIUM.intelReports} scout reports in free agency and ${PREMIUM.scoutPoints} scout points for the draft, then Marcus & Tony calling every game of the title defense.`,
    done: 'Premium is on for the title defense.',
  },
  clinch: {
    icon: '🎟️',
    title: "You're in. Hear the playoff run live.",
    body: 'Premium turns on the live audio broadcast, with Marcus & Tony on every play of every playoff game.',
    done: 'The live broadcast is unlocked for the playoff run.',
  },
  season: {
    icon: '📅',
    title: 'New season. Hear every game called live.',
    body: 'Premium turns on the live audio broadcast, the pregame show and the halftime breakdown for every game this season.',
    done: 'Premium is on for the new season.',
  },
};

/** High points sell the whole plan, so their headline items are not repeated in the list. */
const HEADLINE_COVERS: Record<OfferKind, ('audio' | 'scout' | 'intel')[]> = {
  scout: ['scout'], intel: ['intel'], audio: ['audio'],
  champion: ['scout', 'intel', 'audio'], clinch: ['audio'], season: ['audio'],
};

/** What else comes with Premium, minus the thing the headline already sold. */
function alsoIncluded(kind: OfferKind): string[] {
  const covered = HEADLINE_COVERS[kind];
  return [
    'No ads',
    !covered.includes('audio') && 'Live audio broadcast of every game',
    !covered.includes('scout') && `${PREMIUM.scoutPoints} scout points every draft`,
    !covered.includes('intel') && `${PREMIUM.intelReports} free-agent scout reports`,
    'AI commentary on every game',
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
  const plans = premiumPlans();
  const [interval, setIntervalChoice] = useState<PlanInterval>('monthly');
  const plan = premiumPlan(interval);

  /** The high point whose free account offer is showing (guests only). */
  const [accountOffer, setAccountOffer] = useState<HighPoint | null>(null);

  const kind = offerKind(source);
  const isPremium = tier === 'premium';

  const startCheckout = useCallback(async (from: string, priceId: string) => {
    const { setBusy, setError } = useUpgradeOffer.getState();
    if (!priceId) { setError('Premium is not set up yet. Please try again later.'); return; }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priceId, from, returnTo: window.location.pathname }),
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
      const chosen = premiumPlan(params.get('plan'));
      stripParams(['intent', 'offer', 'plan']);
      // Signed in to an account that already has Premium: nothing to sell.
      if (user && !isPremium && offered) {
        useUpgradeOffer.getState().open(from as PaywallSource);
        void startCheckout(from, chosen.priceId);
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

  // High points: a title or a playoff berth (once its celebration has played)
  // and a finished season. Free players only; claimHighPoint keeps it rare, and
  // highPointOffer picks Premium or, for a guest, a free account.
  const freeRef = useRef(false);
  const signedInRef = useRef(false);
  useEffect(() => { freeRef.current = !subLoading && !isPremium; signedInRef.current = !!user; }, [subLoading, isPremium, user]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offer = (source: HighPoint, season: number, tries = 0) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const queue = useMomentQueue.getState();
        // Let a celebration that is still playing finish first.
        if (queue.run || queue.pending.length) { if (tries < 40) offer(source, season, tries + 1); return; }
        if (!freeRef.current || useUpgradeOffer.getState().source) return;
        const show = highPointOffer(source, signedInRef.current, readGuestBackupState());
        if (!show || !claimHighPoint(source, season)) return;
        if (show === 'premium') { useUpgradeOffer.getState().open(source); return; }
        trackEvent('guest_offer_shown', { from: source });
        setAccountOffer(source);
      }, 1200);
    };
    const unsubMoments = useMomentQueue.subscribe((next, prev) => {
      if (!prev.run || next.run) return;
      const high = highPointInRun(prev.run.cards);
      if (high) offer(high.source, high.season);
    });
    let unsubSeason = () => {};
    let gone = false;
    void whenSaveLoadSettles().then(() => {
      if (gone) return;
      unsubSeason = useGameStore.subscribe((next, prev) => {
        if (next.season !== prev.season && seasonCompleted(prev, next)) offer('season_complete', prev.season);
      });
    });
    return () => { gone = true; clearTimeout(timer); unsubMoments(); unsubSeason(); };
  }, []);

  // Bought on another tab, or the tier resolved late: no offer to show.
  useEffect(() => {
    if (source && isPremium && !subLoading) close();
  }, [source, isPremium, subLoading, close]);

  const dismissAccount = useCallback(() => {
    if (accountOffer) trackEvent('guest_offer_dismissed', { from: accountOffer });
    // Not counted as a "Not now" to the backup prompt: a playoff berth comes
    // just before the season-end ask, and would silence it for a week.
    setAccountOffer(null);
  }, [accountOffer]);

  const showing = confirm ? 'confirm' : source && kind && !isPremium ? 'offer' : accountOffer && !user ? 'account' : null;
  const onDismiss = showing === 'confirm' ? dismissConfirm : showing === 'account' ? dismissAccount : dismissOffer;

  useEffect(() => {
    if (!showing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showing, onDismiss]);

  if (!showing) return null;

  // A device that has had an account before signs in; a new guest makes one.
  const hasAccount = !user && readGuestBackupState().everSignedIn;

  const onCreateAccount = () => {
    if (!accountOffer) return;
    trackEvent('guest_offer_clicked', { from: accountOffer });
    // Same hand-off as the guest backup prompt: signing up backs this league up.
    setGuestBackupIntent();
    flushPendingSave();
    router.push(loginHref(accountOffer === 'moment_champion' ? 'guest_champion' : 'guest_clinch', {
      mode: 'signup', reason: 'backup', next: window.location.pathname,
    }));
    setAccountOffer(null);
  };

  const onUpgrade = () => {
    if (!source) return;
    trackEvent('upgrade_offer_cta', { from: source, signed_in: !!user, plan: plan.interval });
    if (!user) {
      // Keep the purchase going through sign-in: they land back on this page
      // and effect 2 above sends them on to checkout.
      trackEvent('pricing_signup_required', { from: source, inline: true });
      router.push(loginHref('upgrade_offer', { mode: hasAccount ? undefined : 'signup', next: `${window.location.pathname}?intent=checkout&offer=${source}&plan=${plan.interval}` }));
      close();
      return;
    }
    void startCheckout(source, plan.priceId);
  };

  const copy = COPY[confirm ?? kind ?? 'season'];
  const signVerb = hasAccount ? 'Sign in' : 'Sign up';

  return (
    <div
      className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-offer-title"
        className="relative w-full sm:max-w-md bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onDismiss}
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
        ) : showing === 'account' ? (
          <>
            <div className="text-3xl mb-2" aria-hidden>{COPY[offerKind(accountOffer) ?? 'champion'].icon}</div>
            <h2 id="upgrade-offer-title" className="text-lg font-black pr-8">Keep this dynasty.</h2>
            <p className="text-sm text-[var(--text-sec)] mt-1.5">
              Save it free and play on any device. Right now it is only saved in this browser.
            </p>
            <button
              onClick={onCreateAccount}
              className="mt-5 w-full h-12 rounded-lg bg-blue-600 text-white text-base font-bold hover:bg-blue-700 transition-colors"
            >
              Sign Up Free
            </button>
            <button
              onClick={dismissAccount}
              className="mt-2 w-full h-10 text-xs font-semibold text-[var(--text-sec)] hover:text-[var(--text)]"
            >
              Not now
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

            {plans.length > 1 && (
              <div role="radiogroup" aria-label="Billing" className="mt-4 grid grid-cols-2 gap-2">
                {plans.map(p => {
                  const on = p.interval === plan.interval;
                  return (
                    <button
                      key={p.interval}
                      role="radio"
                      aria-checked={on}
                      onClick={() => { setIntervalChoice(p.interval); trackEvent('upgrade_offer_plan_picked', { from: source, plan: p.interval }); }}
                      className={`relative rounded-lg border-2 px-3 py-2 text-left transition-colors ${on ? 'border-blue-600 bg-blue-600/10' : 'border-[var(--border)] hover:border-blue-300'}`}
                    >
                      <div className="text-xs font-bold text-[var(--text-sec)]">{p.interval === 'annual' ? 'Yearly' : 'Monthly'}</div>
                      <div className="text-sm font-black">{p.label}</div>
                      {p.savePercent > 0 && (
                        <span className="absolute -top-2 right-2 rounded-full bg-green-600 px-1.5 py-0.5 text-[10px] font-bold text-white">Save {p.savePercent}%</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{error}</p>}

            <button
              onClick={onUpgrade}
              disabled={busy}
              className="mt-4 w-full h-12 rounded-lg bg-blue-600 text-white text-base font-bold hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {busy
                ? 'Opening checkout…'
                : PREMIUM_TRIAL_DAYS > 0
                  ? `${user ? 'Start' : `${signVerb} and start`} ${PREMIUM_TRIAL_DAYS} days free`
                  : `${user ? 'Upgrade' : `${signVerb} and upgrade`} for ${plan.label}`}
            </button>
            <p className="mt-2 text-center text-xs text-[var(--text-sec)]">
              {PREMIUM_TRIAL_DAYS > 0
                ? `New subscribers get ${PREMIUM_TRIAL_DAYS} days free, then ${plan.label}. Cancel anytime.`
                : 'Cancel anytime. You come straight back to this page.'}
            </p>
            <div className="mt-3 flex items-center justify-between text-xs font-semibold">
              <button onClick={dismissOffer} className="h-9 px-2 -ml-2 text-[var(--text-sec)] hover:text-[var(--text)]">
                Not now
              </button>
              <Link
                href={pricingHref(source!, { plan: plan.interval })}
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
