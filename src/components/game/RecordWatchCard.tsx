'use client';

import { useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useGameStore } from '@/lib/engine/store';
import { chaseLine, recordChases, topChases, type RecordChase } from '@/lib/engine/recordWatch';

const STATUS_LABEL: Record<RecordChase['status'], string> = {
  'next-game': 'Could fall next game',
  'in-reach': 'In reach',
  broken: 'Broken this season',
};

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 1 }));

/**
 * Record Watch on the GM hub: the user's players who are closing in on a
 * record or a round career number, and the marks already broken this season.
 * Renders nothing when there is no chase.
 */
export function RecordWatchCard({ onPlayerClick }: { onPlayerClick: (playerId: string) => void }) {
  const season = useGameStore(s => s.season);
  const phase = useGameStore(s => s.phase);
  const userTeamId = useGameStore(s => s.userTeamId);
  const players = useGameStore(s => s.players);
  const schedule = useGameStore(s => s.schedule);
  const isSpectator = useGameStore(s => s.isSpectator);

  const chases = useMemo(
    () => topChases(recordChases({ season, phase, userTeamId, players, schedule, isSpectator }), 3),
    [season, phase, userTeamId, players, schedule, isSpectator],
  );

  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current || chases.length === 0) return;
    tracked.current = true;
    trackEvent('record_watch_shown', { count: chases.length, top_scope: chases[0].scope, top_status: chases[0].status });
  }, [chases]);

  if (chases.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record Watch</CardTitle>
        <Link href="/history" className="text-xs font-semibold text-[var(--accent)] hover:underline">History &amp; records</Link>
      </CardHeader>
      <ul className="space-y-3">
        {chases.map(c => {
          const broken = c.status === 'broken';
          const pct = broken ? 100 : Math.max(4, Math.min(100, (c.current / Math.max(c.target, 1)) * 100));
          return (
            <li key={`${c.playerId}|${c.category}|${c.scope}|${c.target}`}>
              <div className="flex items-baseline justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onPlayerClick(c.playerId)}
                  className="truncate text-sm font-bold text-[var(--text)] hover:text-blue-600"
                >
                  {c.playerName}
                </button>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    broken ? 'bg-green-100 text-green-700' : c.status === 'next-game' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  {STATUS_LABEL[c.status]}
                </span>
              </div>
              <div className="mt-0.5 text-sm text-[var(--text)]">{chaseLine(c)}</div>
              <div
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={c.target}
                aria-valuenow={Math.min(c.current, c.target)}
                aria-label={`${c.playerName}: ${fmt(c.current)} of ${fmt(c.target)}`}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${pct}%`, background: broken ? '#16a34a' : 'var(--team-primary, #2563eb)' }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[11px] tabular-nums text-[var(--text-sec)]">
                <span>{fmt(c.current)} of {fmt(c.target)}</span>
                {!broken && (
                  <span>{c.gamesLeft} {c.gamesLeft === 1 ? 'game' : 'games'} left · needs {fmt(Math.round(c.needPerGame * 10) / 10)} a game</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
