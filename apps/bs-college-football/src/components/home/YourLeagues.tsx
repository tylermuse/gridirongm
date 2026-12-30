'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ProgramBadge } from '@/components/home/ProgramPicker';
import { markReturning } from '@/components/home/returning';
import { programById } from '@/lib/data/programs';
import { listLeagues } from '@/lib/league/db';
import { openLeague, removeLeague } from '@/lib/league/session';
import type { LeagueMeta } from '@/lib/league/types';
import { useLeagueStore } from '@/lib/store/leagueStore';

/** Where a league stands, in a few words. */
function stage(l: LeagueMeta): string {
  if (l.phase === 'regular') return `Week ${l.week}`;
  if (l.phase === 'preseason') return 'Preseason';
  if (l.phase === 'postseason') return 'Postseason';
  return 'Offseason';
}

const plain = 'rounded-lg border border-[var(--border)] px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--surface-2)] disabled:opacity-60';

/**
 * The leagues saved in this browser, most recently played first: open one, or
 * delete one after a confirm. The first is the one to carry on with, drawn as BS
 * Football's "Continue League" card. Shows nothing when there are none.
 */
export function YourLeagues() {
  const router = useRouter();
  const [leagues, setLeagues] = useState<LeagueMeta[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    listLeagues()
      .then(list => { setLeagues(list); markReturning('device', list.length > 0); })
      .catch(() => setLeagues([]));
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
    <section className="mb-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black tracking-tight">Your leagues</h1>
        <a href="#pick" className={plain}>New League</a>
      </div>
      <ul className="space-y-2">
        {leagues.map((l, i) => {
          const program = programById(l.userProgramId);
          const first = i === 0;
          return (
            <li key={l.id} className={first ? 'rounded-xl border-2 border-blue-500 bg-blue-500/5 p-4' : 'rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3'}>
              <div className="flex flex-wrap items-center gap-3">
                {program && <ProgramBadge program={program} size={first ? 48 : 40} />}
                <div className="min-w-0 flex-1 basis-40">
                  {first && <p className="text-xs font-bold text-blue-600">Continue League</p>}
                  <p className={`truncate ${first ? 'text-lg font-black' : 'font-bold'}`}>{l.name}</p>
                  <p className="text-xs text-[var(--text-sec)]">
                    {l.season} season · {stage(l)} · last played {new Date(l.updatedAt).toLocaleDateString()}
                  </p>
                </div>
                {confirming === l.id ? null : (
                  <div className="flex w-full gap-2 sm:w-auto">
                    <button
                      onClick={() => open(l.id)}
                      className={`flex-1 rounded-lg bg-blue-600 font-bold text-white transition-colors hover:bg-blue-700 sm:flex-none ${first ? 'px-6 py-3 text-base' : 'px-4 py-2.5 text-sm'}`}
                    >
                      Open
                    </button>
                    <button onClick={() => setConfirming(l.id)} className={`${plain} text-[var(--text-sec)]`}>Delete</button>
                  </div>
                )}
              </div>
              {confirming === l.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <p className="min-w-0 flex-1 basis-56">Delete this league for good? It cannot be brought back.</p>
                  <button onClick={() => void remove(l.id)} disabled={busy} className="rounded-lg px-4 py-2.5 font-semibold text-white disabled:opacity-60" style={{ background: 'var(--red)' }}>Delete league</button>
                  <button onClick={() => setConfirming(null)} disabled={busy} className={plain}>Keep it</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
