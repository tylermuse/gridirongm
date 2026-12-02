'use client';

import Link from 'next/link';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { APP_NAME } from '@/lib/config';

/** Top bar: the game's name and the account area. Navigation arrives with the league. */
export function AppHeader() {
  const { user, loading, tier, signOut } = useSubscription();
  return (
    <header className="sticky top-0 z-20 border-b bg-[var(--surface)]" style={{ borderColor: 'var(--border)' }}>
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <Link href="/" className="text-base font-extrabold tracking-tight">{APP_NAME}</Link>
        <div className="flex min-w-0 items-center gap-3 text-sm">
          {loading ? null : user ? (
            <>
              <span className="hidden truncate text-[var(--text-sec)] sm:inline">{user.email}</span>
              {tier === 'premium' && (
                <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}>Premium</span>
              )}
              <button onClick={() => void signOut()} className="font-semibold hover:underline">Sign out</button>
            </>
          ) : (
            <Link href="/login" className="rounded-lg border px-3 py-1.5 font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
