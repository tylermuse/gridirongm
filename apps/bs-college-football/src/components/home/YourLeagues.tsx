'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { listLeagues } from '@/lib/league/db';
import { openLeague, removeLeague } from '@/lib/league/session';
import type { LeagueMeta } from '@/lib/league/types';
import { useLeagueStore } from '@/lib/store/leagueStore';

/** The leagues saved in this browser: open one, or delete one after a confirm. Shows nothing when there are none. */
export function YourLeagues() {
  const router = useRouter();
  const [leagues, setLeagues] = useState<LeagueMeta[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    listLeagues().then(setLeagues).catch(() => setLeagues([]));
  }, []);
  useEffect(() => {
    refresh();
    // A league started from the picker below shows up here too.
    window.addEventListener('bs-college-program-pick', refresh);
    return () => window.removeEventListener('bs-college-program-pick', refresh);
  }, [refresh]);

  if (!leagues?.length) return null;

  const open = (id: string) => {
    openLeague(id);
    useLeagueStore.getState().reset();
    router.push('/league');
  };
  const remove = async (id: string) => {
    setBusy(true);
    try {
      await removeLeague(id);
      useLeagueStore.getState().reset();
    } finally {
      setBusy(false);
      setConfirming(null);
      refresh();
    }
  };

  return (
    <section className="mb-8">
      <h2 className="mb-2 text-lg font-extrabold">Your leagues</h2>
      <ul className="space-y-2">
        {leagues.map(l => (
          <li key={l.id} className="rounded-xl border bg-[var(--surface)] p-3" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{l.name}</p>
                <p className="text-xs text-[var(--text-sec)]">
                  {l.season} season · {l.week === 0 ? 'Preseason' : `Week ${l.week}`} · last played {new Date(l.updatedAt).toLocaleDateString()}
                </p>
              </div>
              {confirming === l.id ? null : (
                <>
                  <button onClick={() => open(l.id)} className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: 'var(--accent)' }}>Open</button>
                  <button onClick={() => setConfirming(l.id)} className="rounded-lg border px-3 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Delete</button>
                </>
              )}
            </div>
            {confirming === l.id && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <p className="min-w-0 flex-1">Delete this league for good? It cannot be brought back.</p>
                <button onClick={() => void remove(l.id)} disabled={busy} className="rounded-lg px-4 py-2.5 font-semibold text-white disabled:opacity-60" style={{ background: 'var(--red)' }}>Delete league</button>
                <button onClick={() => setConfirming(null)} disabled={busy} className="rounded-lg border px-3 py-2.5 font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Keep it</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
