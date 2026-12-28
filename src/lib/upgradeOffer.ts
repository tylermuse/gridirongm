/**
 * The in-place Premium offer: which wall, if any, is asking for it right now.
 *
 * A limit wall (out of scout points, out of intel reports, a Premium-only
 * broadcast) calls `openUpgradeOffer(<paywall slug>)` instead of sending the
 * player to /pricing. `UpgradeOffer` (mounted once in Providers) shows the
 * offer over the page they are on and takes them straight to checkout.
 *
 * Why: in December 2026 the limit walls sent ~425 people a month to /pricing
 * and about 1% of them paid, against ~14% from the sidebar and ad links. The
 * player wanted the thing they had just run out of and got a generic plan page.
 */
import { create } from 'zustand';
import type { PaywallSource } from '@bs/core/analytics/paywall';

/** What the player ran into, which picks the offer's headline. */
export type OfferKind = 'scout' | 'intel' | 'audio' | 'champion' | 'clinch' | 'season';

const KIND_BY_SOURCE: Partial<Record<PaywallSource, OfferKind>> = {
  draft_scout_out: 'scout',
  draft_points: 'scout',
  fa_intel: 'intel',
  fa_last_report: 'intel',
  fa_points: 'intel',
  broadcast: 'audio',
  pregame_show: 'audio',
  halftime_report: 'audio',
  moment_champion: 'champion',
  moment_clinch: 'clinch',
  season_complete: 'season',
};

/** The offer for a paywall slug, or null when that wall has no in-place offer. */
export function offerKind(source: string | null | undefined): OfferKind | null {
  return (source && KIND_BY_SOURCE[source as PaywallSource]) || null;
}

interface UpgradeOfferState {
  /** The wall whose offer is showing. */
  source: PaywallSource | null;
  /** Checkout is being opened. */
  busy: boolean;
  error: string | null;
  /** Back from a paid checkout: the "you're on Premium" confirmation for this offer. */
  confirm: OfferKind | null;
  open: (source: PaywallSource) => void;
  close: () => void;
  setBusy: (busy: boolean) => void;
  setError: (error: string | null) => void;
  setConfirm: (confirm: OfferKind | null) => void;
}

export const useUpgradeOffer = create<UpgradeOfferState>(set => ({
  source: null,
  busy: false,
  error: null,
  confirm: null,
  open: source => set({ source, busy: false, error: null }),
  close: () => set({ source: null, busy: false, error: null }),
  setBusy: busy => set({ busy }),
  setError: error => set({ error, busy: false }),
  setConfirm: confirm => set({ confirm }),
}));

export function openUpgradeOffer(source: PaywallSource): void {
  useUpgradeOffer.getState().open(source);
}
