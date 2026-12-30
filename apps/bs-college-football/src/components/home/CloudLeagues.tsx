'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getLastSyncedAt, isCloudSyncAllowed, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { markReturning } from '@/components/home/returning';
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
const primary = `${button} bg-blue-600 font-bold text-white transition-colors hover:bg-blue-700`;
const border = { borderColor: 'var(--border)' };

/**
 * Cloud saves on the home page, for a signed-in player: one row with the on/off
 * switch for this device, then the leagues on their account. A league that needs
 * a decision (not on this device, or played more recently elsewhere) is always
 * listed; the ones already up to date here sit behind "Leagues on your account",
 * so a league does not appear twice on the page. Signed out, it is one line
 * saying what signing in gets you, and only once there is a league to lose.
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
  const [showAll, setShowAll] = useState(false);

  const refresh = useCallback(async () => {
    setLocal(await listLeagues().catch(() => []));
    const account = user ? await pullLeagueIndex() : null;
    setCloud(account);
    // Signed in on a new device: the leagues to download come first, not the pitch.
    markReturning('account', !!account?.length);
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
    if (!local.length) return null;
    return (
      <p className="mb-8 px-1 text-xs text-[var(--text-sec)]">
        Saved in this browser only.{' '}
        <Link href="/login" className="font-semibold text-blue-600 underline underline-offset-2">Sign in</Link>
        {' '}to keep a copy on your account and carry on from another device.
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

  const entries = (cloud ?? []).map(entry => ({ entry, status: compareCopies(local.find(l => l.id === entry.id)?.updatedAt, entry.updatedAt) }));
  // What the player has to decide about is always on the page; the rest is one click away.
  const waiting = entries.filter(e => e.status === 'account-only' || e.status === 'account-newer');
  const settled = entries.filter(e => e.status === 'same' || e.status === 'device-newer');
  const shown = showAll ? entries : waiting;

  return (
    <section className="mb-10 rounded-xl border bg-[var(--surface)] px-4 py-3" style={border}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="text-lg leading-none">☁️</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold">Cloud saves</h2>
          <p className="text-xs text-[var(--text-sec)]">
            {!on
              ? 'Off on this device. Your leagues stay in this browser only.'
              : busy === 'sync'
                ? 'Saving…'
                : lastSynced
                  ? `On. Last saved to your account ${new Date(lastSynced).toLocaleString()}.`
                  : 'On. Your leagues are copied to your account a few seconds after each change.'}
          </p>
        </div>
        <button onClick={() => void toggle()} disabled={!!busy} role="switch" aria-checked={on} aria-label={on ? 'Turn off cloud saves' : 'Turn on cloud saves'}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-blue-500' : 'bg-gray-300'}`}>
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      {message && <p className="mt-2 text-sm">{message}</p>}

      {(settled.length > 0 || (on && local.length > 0)) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-blue-600">
          {settled.length > 0 && (
            <button onClick={() => setShowAll(v => !v)} aria-expanded={showAll} className="underline underline-offset-2">
              {showAll ? 'Hide leagues on your account' : `Leagues on your account (${entries.length})`}
            </button>
          )}
          {on && local.length > 0 && (
            <button onClick={() => void syncAll()} disabled={!!busy} className="underline underline-offset-2 disabled:opacity-40">Save all leagues to my account now</button>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <ul className="mt-3 space-y-2">
          {shown.map(({ entry, status }) => {
            const asking = confirming?.id === entry.id ? confirming.kind : null;
            return (
              <li key={entry.id} className="rounded-lg border p-3" style={border}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-semibold">{entry.name || programById(entry.userProgramId)?.school}</p>
                    <p className="text-xs text-[var(--text-sec)]">
                      {entry.season} season · {entry.week === 0 ? 'Preseason' : `Week ${entry.week}`} · {STATUS_TEXT[status]}
                    </p>
                  </div>
                  {!asking && (
                    <div className="flex w-full gap-2 sm:w-auto">
                      {status === 'account-only' && <button onClick={() => void restore(entry)} disabled={!!busy} className={primary}>{busy === entry.id ? 'Downloading…' : 'Download'}</button>}
                      {status === 'account-newer' && <button onClick={() => void restore(entry)} disabled={!!busy} className={primary}>{busy === entry.id ? 'Downloading…' : 'Use newer copy'}</button>}
                      {status === 'device-newer' && <button onClick={() => setConfirming({ kind: 'replace', id: entry.id })} disabled={!!busy} className={plain} style={border}>Use account copy</button>}
                      <button onClick={() => setConfirming({ kind: 'remove', id: entry.id })} disabled={!!busy} className={plain} style={border}>Remove</button>
                    </div>
                  )}
                </div>
                {asking && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    <p className="min-w-0 flex-1 basis-56">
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
