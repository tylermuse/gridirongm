'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { playAdBreak, TEST_AD_SECONDS, type AdBreakOutcome, type AdBreakProvider, type AdBreakSlot } from '@/lib/ads/adBreaks';
import { pricingHref } from '@bs/core/analytics/paywall';

const SLOT_LABEL: Record<AdBreakSlot, string> = {
  q1_end: 'End of the 1st quarter',
  halftime: 'Halftime',
  q3_end: 'End of the 3rd quarter',
  two_minute_q2: 'Two-minute warning',
  two_minute_q4: 'Two-minute warning',
};

/**
 * Full-screen "We'll be right back" card for a commercial break in the 3D game. The ad starts when the player taps
 * (browsers need a tap for video with sound); `onDone` fires once it has played or failed, and the game resumes.
 * The score bug stays readable on the card so the break feels like TV, not a wall.
 */
export function AdBreakOverlay({ slot, provider, homeAbbr, awayAbbr, homeScore, awayScore, onDone, onPremiumClick }: {
  slot: AdBreakSlot;
  provider: AdBreakProvider;
  homeAbbr: string;
  awayAbbr: string;
  homeScore: number;
  awayScore: number;
  onDone: (outcome: AdBreakOutcome, msWatching: number) => void;
  onPremiumClick: () => void;
}) {
  const [phase, setPhase] = useState<'card' | 'loading' | 'playing' | 'back'>('card');
  const [testLeft, setTestLeft] = useState(TEST_AD_SECONDS);
  const startedAt = useRef(0);
  const doneRef = useRef(false);

  const finish = (o: AdBreakOutcome) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setPhase('back');
    const ms = startedAt.current ? Date.now() - startedAt.current : 0;
    setTimeout(() => onDone(o, ms), 900); // a beat of "Back to the action"
  };

  const start = () => {
    if (phase !== 'card') return;
    setPhase('loading');
    startedAt.current = Date.now();
    playAdBreak(provider, () => setPhase('playing')).then(finish);
  };

  useEffect(() => {
    if (provider !== 'test' || phase !== 'playing') return;
    const t = setInterval(() => setTestLeft(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [provider, phase]);

  // AppLixir draws its own player on top of the page; keep our card out of its way while it runs.
  if (phase === 'playing' && provider === 'applixir') return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-white/95 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Commercial break">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white shadow-xl p-6 text-center">
        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{SLOT_LABEL[slot]}</div>
        <div className="mt-2 flex items-center justify-center gap-3 text-2xl font-black tabular-nums text-gray-900">
          <span>{awayAbbr} {awayScore}</span><span className="text-gray-300">–</span><span>{homeScore} {homeAbbr}</span>
        </div>

        {phase === 'card' && (
          <>
            <div className="mt-4 text-lg font-bold text-gray-900">We&apos;ll be right back</div>
            <div className="mt-1 text-sm text-gray-600">A quick word from our sponsors keeps 3D free.</div>
            <button onClick={start} className="mt-5 w-full h-11 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-500">
              ▶ Play the break
            </button>
          </>
        )}
        {phase === 'loading' && <div className="mt-6 text-sm text-gray-600">Loading the break…</div>}
        {phase === 'playing' && provider === 'test' && (
          <div className="mt-4 rounded-lg bg-gray-100 border border-gray-200 py-10 text-sm text-gray-600">
            Test ad · back in {testLeft}s
          </div>
        )}
        {phase === 'back' && <div className="mt-6 text-lg font-bold text-gray-900">Back to the action</div>}

        {(phase === 'card' || phase === 'loading') && (
          <Link href={pricingHref('ad_break')} onClick={onPremiumClick} className="mt-4 inline-block text-xs font-semibold text-amber-700 hover:text-amber-600">
            ✨ Premium has no commercial breaks
          </Link>
        )}
      </div>
    </div>
  );
}
