'use client';

import Link from 'next/link';
import { useState } from 'react';
import { POSITIONS, type Position } from '@bs/sport-football/types';
import { InjuryTag, border, card } from '@/components/league/parts';
import { autoSortDepthChart, moveInDepthChart } from '@/lib/league/depthChart';
import { classLabel, DRESSED_QUOTA, type CollegePlayer } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

/**
 * Your depth chart: one list per position. The arrows move a player up or
 * down a place; "Auto-sort" puts the best healthy players first. Every change
 * is saved as it is made.
 */
export default function DepthChartPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const [position, setPosition] = useState<Position>('QB');
  const [busy, setBusy] = useState(false);
  if (!index) return null;
  const { league, user } = index;

  const run = async (patch: ReturnType<typeof autoSortDepthChart>) => {
    if (busy || !patch.programs?.length) return;
    setBusy(true);
    try { await commit(patch); } catch { /* the shell shows the save error */ } finally { setBusy(false); }
  };
  const players = user.depthChart[position].map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p);
  const dresses = DRESSED_QUOTA[position];

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Depth chart</h1>
      <p className="mt-1 text-sm text-[var(--text-sec)]">
        The top of each list dresses for games, and the first names on it start. An injured player is skipped until he is back.
      </p>

      <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Position">
        {POSITIONS.map(pos => (
          <button key={pos} role="tab" aria-selected={pos === position} onClick={() => setPosition(pos)}
            className={`h-11 min-w-11 rounded-lg px-3 text-sm font-semibold ${pos === position ? 'text-white' : 'border bg-[var(--surface)] hover:bg-[var(--surface-2)]'}`}
            style={pos === position ? { background: 'var(--accent)' } : border}>
            {pos}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={() => void run(autoSortDepthChart(league, user.id, position))} disabled={busy}
          className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-60" style={border}>
          Auto-sort {position}
        </button>
        <button onClick={() => void run(autoSortDepthChart(league, user.id))} disabled={busy}
          className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-60" style={border}>
          Auto-sort every position
        </button>
      </div>

      <ol className={`${card} mt-4 divide-y`} style={border}>
        {players.map((p, i) => (
          <li key={p.id} className="flex items-center gap-2 px-2 py-1.5 sm:px-3" style={{ ...border, background: i < dresses ? undefined : 'var(--bg)' }}>
            <span className="w-6 shrink-0 text-center text-sm font-bold tabular-nums">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                <Link href={`/league/player/${p.id}`} className="hover:underline">{p.firstName} {p.lastName}</Link>
                <InjuryTag player={p} />
              </p>
              <p className="truncate text-xs text-[var(--text-sec)]">
                {p.subPosition ?? p.position} · {classLabel(p.classYear)} · {i < dresses ? 'Dresses' : 'Does not dress'}
              </p>
            </div>
            <span className="w-8 shrink-0 text-right text-sm font-bold tabular-nums">{p.ratings.overall}</span>
            <button onClick={() => void run(moveInDepthChart(league, user.id, position, p.id, -1))} disabled={busy || i === 0}
              aria-label={`Move ${p.firstName} ${p.lastName} up`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border bg-[var(--surface)] text-lg disabled:opacity-30" style={border}>↑</button>
            <button onClick={() => void run(moveInDepthChart(league, user.id, position, p.id, 1))} disabled={busy || i === players.length - 1}
              aria-label={`Move ${p.firstName} ${p.lastName} down`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border bg-[var(--surface)] text-lg disabled:opacity-30" style={border}>↓</button>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-[var(--text-sec)]">{dresses} of your {players.length} at {position} dress for a game.</p>
    </>
  );
}
