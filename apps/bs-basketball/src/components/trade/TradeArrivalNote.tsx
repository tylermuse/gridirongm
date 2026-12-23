'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PlayerName } from '@/components/modals/PlayerModalProvider';
import { OvrChip } from '@/components/roster/RosterCells';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { describeArrivals, getPendingArrivals, type ArrivalView } from '@/lib/trade';

type League = NonNullable<ReturnType<typeof useLeagueStore.getState>['league']>;

/**
 * One-time dashboard note for the players who just arrived by trade: name,
 * position, rating and where each one fits. The queue on the league is read
 * once when the dashboard opens and dropped straight away, so the note shows
 * for this visit only. A trade that brought back only draft picks queues
 * nobody, and the note does not appear.
 */
export function TradeArrivalNote({ league }: { league: League }) {
  const clearPendingArrivals = useLeagueStore(s => s.clearPendingArrivals);
  // Held here so the note outlives the queue being cleared underneath it.
  const [arrivals, setArrivals] = useState<ArrivalView[]>(() => describeArrivals(league));
  const queued = getPendingArrivals(league).length > 0;

  useEffect(() => {
    if (queued) void clearPendingArrivals();
  }, [queued, clearPendingArrivals]);

  if (arrivals.length === 0) return null;

  return (
    <section
      role="status"
      aria-label="New arrivals"
      className="mb-5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--muted)] pl-4 pr-1">
        <h2 className="text-sm font-bold">
          {arrivals.length === 1 ? 'New arrival' : 'New arrivals'}
          <span className="ml-1.5 font-normal text-[var(--text-sec)]">from your trade</span>
        </h2>
        <button
          type="button"
          onClick={() => setArrivals([])}
          aria-label="Dismiss"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-sec)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
        >
          ✕
        </button>
      </div>
      <ul className="divide-y divide-[var(--border)]">
        {arrivals.map(a => (
          <li key={a.playerId} className="flex items-center gap-3 px-4 py-2.5">
            {a.fromAbbreviation && (
              <TeamLogo abbreviation={a.fromAbbreviation} primaryColor={a.fromPrimaryColor} secondaryColor={a.fromSecondaryColor} size="sm" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <PlayerName playerId={a.playerId} firstName={a.firstName} lastName={a.lastName} className="text-sm font-bold" />
                <span className="text-xs font-semibold text-[var(--text-sec)]">{a.position}</span>
                <OvrChip value={a.overall} />
              </div>
              <p className="text-xs text-[var(--text-sec)]">
                {a.fromTeamName ? `From the ${a.fromTeamName}. ` : ''}{a.line}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 border-t border-[var(--border)] px-4">
        <Link href="/roster" className="inline-flex min-h-10 items-center text-sm font-semibold text-[var(--accent)] hover:underline">
          Roster &amp; Lineup →
        </Link>
        <span className="py-2 text-xs text-[var(--text-sec)]">New players start at the end of your bench.</span>
      </div>
    </section>
  );
}
