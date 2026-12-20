'use client';

import { useEffect } from 'react';
import { trackEvent } from '@bs/core/analytics/track';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { useTradeReveal } from '@/lib/store/tradeReveal';
import { formatTradePts, tradeGradeHex, type TradeGrade } from '@/lib/trade';
import { dropConfetti } from '@/lib/ui/confetti';
import { getContrastText } from '@/lib/ui/ratingColor';
import { playSound } from '@/lib/ui/sound';
import type { BasketballTeam } from '@bs/sport-basketball';

/** On screen this long unless tapped away sooner. */
export const REVEAL_MS = 2600;

/** The last reveal that was counted, so a re-run effect never counts one trade twice. */
let countedId = 0;

function isGreat(grade: TradeGrade): boolean {
  return grade === 'A+' || grade === 'A';
}

/**
 * The letter grade flipping in after the user makes a trade, from wherever the
 * trade was made (a proposal, a Trade Finder deal, an accepted or countered
 * offer, a draft-day swap). BS Football's reveal, on the Hoops tokens: a white
 * card on a light scrim, the partner's colour in the header strip only.
 */
export function TradeGradeReveal() {
  const reveal = useTradeReveal(s => s.reveal);
  const partnerTeamId = reveal?.partnerTeamId;
  const partner = useLeagueStore(s =>
    partnerTeamId ? (s.league?.teams.find(t => t.id === partnerTeamId) as BasketballTeam | undefined) : undefined,
  );
  const id = reveal?.id;
  const grade = reveal?.grade;

  useEffect(() => {
    if (id == null || !grade) return;
    if (countedId !== id) {
      countedId = id;
      trackEvent('trade_grade_shown', { grade });
      if (isGreat(grade)) {
        dropConfetti();
        playSound('chime');
      }
    }
    const clear = () => useTradeReveal.getState().clear();
    const timer = window.setTimeout(clear, REVEAL_MS);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') clear(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [id, grade]);

  if (!reveal) return null;

  const hex = tradeGradeHex(reveal.grade);
  const headerBg = partner?.primaryColor;
  const headerText = headerBg ? getContrastText(headerBg) : undefined;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 backdrop-blur-[2px]"
      style={{ background: 'color-mix(in srgb, var(--bg) 65%, transparent)' }}
      onClick={() => useTradeReveal.getState().clear()}
    >
      <div
        key={reveal.id}
        className="bs-reveal-pop w-full max-w-xs overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-center shadow-2xl"
      >
        <div
          className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--muted)] px-4 py-3 text-left text-[var(--text)]"
          style={headerBg ? { backgroundColor: headerBg, color: headerText } : undefined}
        >
          {partner && (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
              <TeamLogo abbreviation={partner.abbreviation} primaryColor={partner.primaryColor} secondaryColor={partner.secondaryColor} size="sm" />
            </span>
          )}
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">Trade complete</div>
            <div className="truncate text-sm font-bold">{reveal.partnerName || 'Deal done'}</div>
          </div>
        </div>
        <div className="px-6 py-5">
          <div style={{ perspective: '600px' }} className="flex justify-center">
            <div
              className="bs-grade-flip flex h-24 w-24 items-center justify-center rounded-2xl border-2 text-5xl font-black"
              style={{
                color: `color-mix(in srgb, ${hex} 78%, #000)`,
                background: `color-mix(in srgb, ${hex} 14%, var(--surface))`,
                borderColor: `color-mix(in srgb, ${hex} 45%, var(--surface))`,
              }}
            >
              {reveal.grade}
            </div>
          </div>
          <p className="mt-3 text-sm font-semibold text-[var(--text)]">{reveal.line}</p>
          <p className="mt-1 text-xs tabular-nums text-[var(--text-sec)]">
            You sent {formatTradePts(reveal.sendValue)} pts · You got {formatTradePts(reveal.receiveValue)} pts
          </p>
          <p className="mt-3 text-[11px] text-[var(--text-sec)]">Tap anywhere to continue</p>
        </div>
      </div>
    </div>
  );
}
