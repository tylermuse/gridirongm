'use client';

/**
 * Celebration cards: the overlay that plays the moment queue.
 *
 * Mounted once in the league shell. After a sim settles it shows what the
 * user's team just did, one card at a time: a headline, a line or two of
 * detail, "Continue", and "Skip all" while more are waiting. Enter or Escape
 * continues. Confetti for a title or a clinch, unless the player asked for
 * reduced motion (lib/ui/confetti checks).
 *
 * The card is the app's modal look: white panel on the usual scrim. The team
 * colour fills the header strip only.
 */

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { trackEvent } from '@bs/core/analytics/track';
import type { BasketballTeam } from '@bs/sport-basketball';
import { Button } from '@/components/ui/Button';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { useMomentQueue } from '@/lib/moments/queue';
import type { HoopsMoment } from '@/lib/moments/types';
import { dropConfetti } from '@/lib/ui/confetti';
import { getContrastText } from '@/lib/ui/ratingColor';

/** How long a sim has to be settled before its cards play. */
const QUIET_MS = 350;

/** Cards already announced, so a re-render or a dev double-mount doesn't count one twice. */
const announced = new Set<string>();

export function MomentQueue() {
  const run = useMomentQueue(s => s.run);
  const pendingCount = useMomentQueue(s => s.pending.length);
  const liveOpen = useMomentQueue(s => s.liveOpen);
  const awaitingLiveUntil = useMomentQueue(s => s.awaitingLiveUntil);
  const loading = useLeagueStore(s => s.loading);
  const leagueId = useLeagueStore(s => s.league?.id ?? null);

  // Start a run once the sim is done and no game is being watched.
  useEffect(() => {
    if (run || !pendingCount || loading || liveOpen > 0) return;
    const wait = Math.max(QUIET_MS, awaitingLiveUntil - Date.now());
    const t = window.setTimeout(() => useMomentQueue.getState().startRun(), wait);
    return () => window.clearTimeout(t);
  }, [run, pendingCount, loading, liveOpen, awaitingLiveUntil]);

  // Cards belong to the league they came from.
  useEffect(() => () => useMomentQueue.getState().skipAll(), [leagueId]);

  if (!run || liveOpen > 0) return null;
  const card = run.cards[run.index];
  if (!card) return null;
  return <MomentCard key={card.id} card={card} position={run.index + 1} total={run.cards.length} />;
}

/** Continue: on to the next card, or close after the last. */
function dismiss(cardId: string): void {
  announced.delete(cardId);
  useMomentQueue.getState().advance();
}

function MomentCard({ card, position, total }: { card: HoopsMoment; position: number; total: number }) {
  const team = useLeagueStore(s => (s.league?.teams as BasketballTeam[] | undefined)?.find(t => t.id === card.teamId) ?? null);
  const panelRef = useRef<HTMLDivElement>(null);
  const more = total - position;

  const next = () => dismiss(card.id);
  const skipAll = () => {
    announced.delete(card.id);
    trackEvent('moment_skipped_all', { remaining: more });
    useMomentQueue.getState().skipAll();
  };

  // Once per card: count it, and celebrate the big ones.
  useEffect(() => {
    if (announced.has(card.id)) return;
    announced.add(card.id);
    trackEvent('moment_shown', { kind: card.kind });
    if (card.confetti) dropConfetti(card.kind === 'champion' ? 90 : 45);
  }, [card.id, card.kind, card.confetti]);

  // Focus "Continue", keep Tab inside the card, lock the page behind it.
  useEffect(() => {
    const last = document.activeElement as HTMLElement | null;
    const buttons = () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button') ?? []);
    buttons()[0]?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss(card.id);
        return;
      }
      const inCard = !!panelRef.current?.contains(document.activeElement);
      if (e.key === 'Enter' && !inCard) {
        // Enter on a focused button is that button's own click.
        e.preventDefault();
        dismiss(card.id);
        return;
      }
      if (e.key !== 'Tab') return;
      const list = buttons();
      if (!list.length) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : (at < 0 || at === list.length - 1 ? 0 : at + 1);
      e.preventDefault();
      list[to].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      last?.focus?.();
    };
  }, [card.id]);

  if (typeof document === 'undefined') return null;

  const strip = team?.primaryColor ?? 'var(--accent)';
  const stripText = team ? getContrastText(team.primaryColor) : '#fff';
  const titleId = `moment-${card.id}`;

  return createPortal(
    <div
      className="bs-animate-fade fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onClick={next}
      role="presentation"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
        className="bs-animate-modal w-full max-w-sm overflow-hidden rounded-2xl border shadow-2xl"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-3 px-5 py-3" style={{ backgroundColor: strip, color: stripText }}>
          {team && (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
              <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} size="sm" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-black uppercase tracking-[0.18em]">{card.label}</div>
            {team && <div className="truncate text-sm font-semibold opacity-90">{team.city} {team.name}</div>}
          </div>
          {total > 1 && <span className="shrink-0 text-xs font-semibold tabular-nums opacity-90">{position} of {total}</span>}
        </div>

        <div className="px-5 pt-5 pb-4 text-center">
          <h2 id={titleId} className="text-2xl font-black leading-tight text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
            {card.headline}
          </h2>
          <p className="mt-2 text-sm text-[var(--text-sec)]">{card.detail}</p>
          {card.lines && card.lines.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-left">
              {card.lines.map(line => (
                <li key={line} className="flex items-start gap-2 text-sm font-semibold text-[var(--text)]">
                  <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--accent)' }} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}
          {card.note && <p className="mt-2 text-sm font-semibold text-[var(--text)]">{card.note}</p>}

          <div className="mt-5 flex flex-col items-stretch gap-1">
            <Button size="lg" onClick={next} className="w-full min-h-11">Continue</Button>
            {more > 0 && (
              <button
                type="button"
                onClick={skipAll}
                className="min-h-10 rounded-lg px-3 text-sm font-semibold text-[var(--text-sec)] underline underline-offset-2 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Skip all
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
