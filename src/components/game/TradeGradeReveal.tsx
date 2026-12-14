'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@bs/core/analytics/track';
import { Confetti } from '@/components/ui/Confetti';
import { useGameStore } from '@/lib/engine/store';
import { useTradeReveal } from '@/lib/engine/momentQueue';
import { tradeGradeColor } from '@/lib/engine/tradeGrade';
import { playSting } from '@/lib/engine/momentSounds';

/** On screen for under 2 seconds unless tapped away sooner. */
const REVEAL_MS = 1900;

/**
 * The letter grade flipping in after the user makes a trade, from wherever
 * the trade was made (trades page, draft, a GM call, an accepted proposal).
 */
export function TradeGradeReveal() {
  const reveal = useTradeReveal(s => s.reveal);
  const soundOn = useGameStore(s => s.leagueSettings?.celebrationSound !== false);
  const [reduced, setReduced] = useState(false);
  const id = reveal?.id;
  const grade = reveal?.grade;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (id == null || !grade) return;
    trackEvent('trade_grade_reveal_shown', { grade });
    const great = grade === 'A+' || grade === 'A';
    if (soundOn && great) playSting('small');
    const t = setTimeout(() => useTradeReveal.getState().clear(), REVEAL_MS);
    return () => clearTimeout(t);
    // One reveal per trade; the sound setting doesn't change under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!reveal) return null;
  const great = reveal.grade === 'A+' || reveal.grade === 'A';

  return (
    <>
      {great && !reduced && <Confetti duration={1800} />}
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-[9991] flex items-center justify-center p-4 bg-white/60 backdrop-blur-[2px]"
        onClick={() => useTradeReveal.getState().clear()}
      >
        <div key={reveal.id} className="moment-pop w-full max-w-xs rounded-2xl border border-[var(--border)] bg-white px-6 py-5 text-center shadow-2xl">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">
            Trade with the {reveal.partnerName}
          </div>
          <div style={{ perspective: '600px' }} className="mt-3 flex justify-center">
            <div className={`trade-grade-flip flex h-24 w-24 items-center justify-center rounded-2xl border-2 text-5xl font-black ${tradeGradeColor(reveal.grade)}`}>
              {reveal.grade}
            </div>
          </div>
          <p className="mt-3 text-sm font-semibold text-[var(--text)]">{reveal.line}</p>
          <p className="mt-2 text-[11px] text-[var(--text-sec)]">Tap to dismiss</p>
        </div>
      </div>
    </>
  );
}
