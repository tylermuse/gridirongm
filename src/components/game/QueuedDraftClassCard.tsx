'use client';

import Link from 'next/link';
import { useGameStore } from '@/lib/engine/store';

/**
 * "Your 2027 draft class (queued)" on the roster page: the prospects a
 * finished /mock-draft lined up for the user's picks (LeagueState.queuedDraftClass).
 * Shown until that draft's season rolls over. The queue is a default, not a
 * lock: the user can draft anyone by hand, or clear it here.
 */
export function QueuedDraftClassCard() {
  const queue = useGameStore((s) => s.queuedDraftClass);
  const season = useGameStore((s) => s.season);
  const players = useGameStore((s) => s.players);
  const teams = useGameStore((s) => s.teams);
  const userTeamId = useGameStore((s) => s.userTeamId);
  const setQueue = useGameStore((s) => s.setQueuedDraftClass);

  if (!queue || queue.playerIds.length === 0 || season >= queue.draftYear) return null;
  const byId = new Map(players.map((p) => [p.id, p]));
  const abbrevById = new Map(teams.map((t) => [t.id, t.abbreviation]));

  return (
    <section className="mb-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <div>
          <h3 className="text-sm font-bold text-[var(--text)]">Your {queue.draftYear} draft class (queued)</h3>
          <p className="text-xs text-[var(--text-sec)]">
            From your mock draft. When the {queue.draftYear} draft makes a pick for you, it takes the first of these still on the board. You can always pick by hand.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Clear your queued draft class? Your picks will be made the usual way.')) setQueue(null);
          }}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--text-sec)] hover:text-[var(--text)]"
        >
          Clear
        </button>
      </div>
      <ol className="divide-y divide-[var(--border)] text-sm">
        {queue.playerIds.map((id, i) => {
          const p = byId.get(id);
          if (!p) return null;
          const takenBy = p.teamId && p.teamId !== userTeamId ? abbrevById.get(p.teamId) : null;
          const ours = p.teamId === userTeamId;
          return (
            <li key={id} className="flex items-center gap-3 px-4 py-2">
              <span className="w-5 shrink-0 text-xs font-semibold tabular-nums text-[var(--text-sec)]">{i + 1}</span>
              <Link href={`/player/${p.id}`} className="min-w-0 flex-1 truncate font-semibold text-[var(--text)] hover:underline">
                {p.firstName} {p.lastName}
              </Link>
              <span className="shrink-0 text-xs text-[var(--text-sec)]">
                {p.position}
                {p.college ? ` · ${p.college}` : ''}
              </span>
              {ours && <span className="shrink-0 rounded-full bg-green-500/15 px-2 py-0.5 text-[10px] font-bold text-green-700">Drafted</span>}
              {takenBy && <span className="shrink-0 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-sec)]">Taken by {takenBy}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
