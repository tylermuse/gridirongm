'use client';

import Link from 'next/link';
import { pricingHref } from '@bs/core/analytics/paywall';
import { loginHref } from '@bs/core/analytics/signup';

/** A GM ringing about a trade offer. Everyone sees it; answering is Premium (see CallUpgradePrompt). */
export function IncomingCallStrip({ gmName, teamAbbr, about, ringing, onAnswer }: {
  gmName: string;
  teamAbbr: string;
  /** Finishes "Name, ABC GM, ...". */
  about: string;
  /** Pulse the phone. One per screen is enough. */
  ringing?: boolean;
  onAnswer: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-600 text-white" aria-hidden>
          {ringing && <span className="absolute inset-0 rounded-full bg-green-500 opacity-60 animate-ping motion-reduce:hidden" />}
          <svg viewBox="0 0 24 24" className="relative h-4 w-4 fill-current"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold leading-tight text-green-800">Incoming call</div>
          <div className="text-xs text-green-800/80">{gmName}, {teamAbbr} GM, {about}</div>
        </div>
      </div>
      <button
        onClick={onAnswer}
        className="min-h-11 shrink-0 rounded-lg bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700"
      >
        Answer
      </button>
    </div>
  );
}

/** Shown when a player without Premium taps Answer or Call the GM. */
export function CallUpgradePrompt({ title = 'Upgrade to take the call', from, signedOut, onUpgradeClick }: {
  title?: string;
  /** Where the upgrade came from, for /pricing attribution. */
  from: string;
  /** Signed out: they may already have Premium, so offer sign-in as well. */
  signedOut?: boolean;
  onUpgradeClick?: () => void;
}) {
  return (
    <div role="status" className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-left">
      <div className="text-xs text-blue-800">
        <div className="text-sm font-bold">{title}</div>
        With Premium you talk to the GM out loud and haggle for a better deal.
        {signedOut && <> Already have it? <Link href={loginHref('incoming_call')} className="font-semibold underline">Sign in</Link></>}
      </div>
      <Link
        href={pricingHref(from)}
        onClick={onUpgradeClick}
        className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
      >
        See Premium
      </Link>
    </div>
  );
}
