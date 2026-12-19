'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { loginHref } from '@bs/core/analytics/signup';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { listMocks, type SavedMock } from '@/lib/savedMocks';
import { GradePill } from './GradePill';

function dateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** The signed-in user's saved mocks: team, date, grade and a link that replays it. No editing. */
export function MyMocks() {
  const { user, loading } = useSubscription();
  const [mocks, setMocks] = useState<SavedMock[] | null | 'error'>(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    void listMocks().then((rows) => {
      if (live) setMocks(rows ?? 'error');
    });
    return () => {
      live = false;
    };
  }, [user]);

  const box = 'rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-600 shadow-sm';
  if (loading || (user && mocks === null)) return <div className={box}>Loading your mocks…</div>;
  if (!user) {
    return (
      <div className={box}>
        <p className="mb-3">Sign in to see the mocks you&apos;ve saved.</p>
        <Link href={loginHref('my_mocks', { next: '/mock-draft/mine' })} className="inline-flex rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-500">
          Sign in
        </Link>
      </div>
    );
  }
  if (mocks === 'error') return <div className={box}>We couldn&apos;t load your mocks. Try again in a minute.</div>;
  if (!mocks || mocks.length === 0) {
    return (
      <div className={box}>
        <p className="mb-3">No saved mocks yet. Finish a mock for a team and hit Save this mock.</p>
        <Link href="/mock-draft" className="inline-flex rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-500">
          Run a mock draft
        </Link>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {mocks.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
          {m.grade && <GradePill grade={m.grade} size="lg" />}
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-gray-900">
              {m.team} mock · {m.picks.length} {m.picks.length === 1 ? 'pick' : 'picks'}
            </div>
            <div className="truncate text-xs text-gray-500">
              {dateLabel(m.createdAt)}
              {m.picks.length > 0 && ` · ${m.picks.slice(0, 3).map((p) => `${p.name} (${p.pos})`).join(', ')}${m.picks.length > 3 ? '…' : ''}`}
            </div>
          </div>
          <Link
            href={`/mock-draft?${m.shareParams}`}
            className="shrink-0 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-800 hover:bg-gray-50"
          >
            Open
          </Link>
        </li>
      ))}
    </ul>
  );
}
