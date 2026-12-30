'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getLastSyncedAt, isCloudSyncAllowed, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import {
  compareCopies, flushLeaguePushes, pullLeagueIndex, pushLeague, pushUnsyncedLeagues, removeCloudLeague, restoreLeague,
  type CloudLeagueEntry, type CopyStatus,
} from '@/lib/league/cloud';
import { listLeagues, loadLeague } from '@/lib/league/db';
import { programById } from '@/lib/data/programs';
import { openLeague } from '@/lib/league/session';
import type { LeagueMeta } from '@/lib/league/types';
import { useLeagueStore } from '@/lib/store/leagueStore';

const STATUS_TEXT: Record<CopyStatus, string> = {
  'account-only': 'Not on this device',
  'account-newer': 'Played more recently on another device',
  'device-newer': 'This device has newer progress',
  same: 'Up to date on this device',
};
const button = 'rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60';
const plain = `${button} border hover:bg-[var(--surface-2)]`;
const border = { borderColor: 'var(--border)' };

/**
 * Cloud saves on the home page, for a signed-in player: the on/off switch for
 * this device and the leagues on their account, each with what can be done
 * about it. Signed out, it is one line saying what signing in gets you.
 */
export function CloudLeagues() {
  const router = useRouter();
  const { user, loading } = useSubscription();
  const [on, setOn] = useState(true);
  const [cloud, setCloud] = useState<CloudLeagueEntry[] | null>(null);
  const [local, setLocal] = useState<LeagueMeta[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ kind: 'replace' | 'remove'; id: string } | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLocal(await listLeagues().catch(() => []));
    setCloud(user ? await pullLeagueIndex() : null);
    setLastSynced(getLastSyncedAt());
  }, [user]);

  useEffect(() => {
    const id = window.setTimeout(() => { setOn(isCloudSyncAllowed()); void refresh(); }, 0);
    const onChange = () => void refresh();
    // Upload what is waiting when the tab is hidden or closed, rather than losing the last few seconds.
    const onHide = () => { if (document.visibilityState === 'hidden') void flushLeaguePushes(); };
    window.addEventListener('bs-college-program-pick', onChange);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('bs-college-program-pick', onChange);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [refresh]);

  // Once per sign-in on this page: put leagues the account is missing or behind on up there, so a league
  // made before signing in (or never played since) is not left on this device alone.
  const syncedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!user || syncedFor.current === user.id) return;
    syncedFor.current = user.id;
    void pushUnsyncedLeagues().then(uploaded => { if (uploaded) void refresh(); });
  }, [user, refresh]);

  if (loading) return null;
  if (!user) {
    return (
      <p className="mb-8 rounded-xl border bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-sec)]" style={border}>
        Your leagues are saved in this browser only. Sign in to keep a copy on your account and carry on from another device.
      </p>
    );
  }

  const syncAll = async () => {
    setBusy('sync'); setMessage(null);
    let ok = 0, failed = 0;
    for (const meta of await listLeagues()) {
      const league = await loadLeague(meta.id);
      if (!league) continue;
      if ((await pushLeague(league)).ok) ok++; else failed++;
    }
    setMessage(failed ? `Saved ${ok} to your account; ${failed} could not be saved. Check your connection and try again.` : `Saved ${ok} league${ok === 1 ? '' : 's'} to your account.`);
    setBusy(null);
    await refresh();
  };
  const toggle = async () => {
    const next = !on;
    setOn(next);
    setCloudSyncEnabled(next);
    if (next) await syncAll();
  };
  const restore = async (entry: CloudLeagueEntry) => {
    setBusy(entry.id); setMessage(null); setConfirming(null);
    const league = await restoreLeague(entry.id);
    setBusy(null);
    if (!league) { setMessage(`"${entry.name}" could not be downloaded. Check your connection and try again.`); return; }
    openLeague(entry.id);
    useLeagueStore.getState().reset();
    router.push('/league');
  };
  const remove = async (entry: CloudLeagueEntry) => {
    setBusy(entry.id); setConfirming(null);
    const ok = await removeCloudLeague(entry.id);
    setBusy(null);
    setMessage(ok ? `"${entry.name}" was removed from your account.` : 'That could not be removed. Check your connection and try again.');
    await refresh();
  };

  return (
    <section className="mb-8 rounded-xl border bg-[var(--surface)] p-4" style={border}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Cloud saves</h2>
          <p className="mt-0.5 text-sm text-[var(--text-sec)]">
            {on
              ? 'Your leagues are copied to your account a few seconds after each change, so you can carry on from another device.'
              : 'Off on this device. Your leagues stay in this browser only.'}
          </p>
          {on && <p className="mt-1 text-xs text-[var(--text-sec)]">{busy === 'sync' ? 'Saving…' : `Last saved to your account: ${lastSynced ? new Date(lastSynced).toLocaleString() : 'not yet'}`}</p>}
        </div>
        <button onClick={() => void toggle()} disabled={!!busy} role="switch" aria-checked={on} aria-label={on ? 'Turn off cloud saves' : 'Turn on cloud saves'}
          className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border disabled:opacity-60" style={{ ...border, background: on ? 'var(--accent)' : 'var(--surface-2)' }}>
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      {on && local.length > 0 && (
        <button onClick={() => void syncAll()} disabled={!!busy} className="mt-2 text-xs font-semibold underline disabled:opacity-40">Save all leagues to my account now</button>
      )}
      {message && <p className="mt-2 text-sm">{message}</p>}

      {cloud && cloud.length > 0 && (
        <ul className="mt-3 space-y-2">
          {cloud.map(entry => {
            const status = compareCopies(local.find(l => l.id === entry.id)?.updatedAt, entry.updatedAt);
            const asking = confirming?.id === entry.id ? confirming.kind : null;
            return (
              <li key={entry.id} className="rounded-lg border p-3" style={border}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{entry.name || programById(entry.userProgramId)?.school}</p>
                    <p className="text-xs text-[var(--text-sec)]">
                      {entry.season} season · {entry.week === 0 ? 'Preseason' : `Week ${entry.week}`} · {STATUS_TEXT[status]}
                    </p>
                  </div>
                  {!asking && (
                    <>
                      {status === 'account-only' && <button onClick={() => void restore(entry)} disabled={!!busy} className={`${button} text-white`} style={{ background: 'var(--accent)' }}>{busy === entry.id ? 'Downloading…' : 'Download'}</button>}
                      {status === 'account-newer' && <button onClick={() => void restore(entry)} disabled={!!busy} className={`${button} text-white`} style={{ background: 'var(--accent)' }}>{busy === entry.id ? 'Downloading…' : 'Use newer copy'}</button>}
                      {status === 'device-newer' && <button onClick={() => setConfirming({ kind: 'replace', id: entry.id })} disabled={!!busy} className={plain} style={border}>Use account copy</button>}
                      <button onClick={() => setConfirming({ kind: 'remove', id: entry.id })} disabled={!!busy} className={plain} style={border}>Remove</button>
                    </>
                  )}
                </div>
                {asking && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    <p className="min-w-0 flex-1">
                      {asking === 'replace'
                        ? 'This device has newer progress than your account. Replace it with the older account copy? The newer progress will be lost.'
                        : 'Remove this league from your account? The copy on this device is kept.'}
                    </p>
                    <button onClick={() => void (asking === 'replace' ? restore(entry) : remove(entry))} disabled={!!busy} className={`${button} text-white`} style={{ background: 'var(--red)' }}>
                      {asking === 'replace' ? 'Replace' : 'Remove from account'}
                    </button>
                    <button onClick={() => setConfirming(null)} disabled={!!busy} className={plain} style={border}>Cancel</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
