'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { APP_NAME } from '@/lib/config';

/** Top bar: the game's name and the account area. Navigation arrives with the league. */
export function AppHeader() {
  const { user, loading, tier, signOut } = useSubscription();
  // Inside a league on a phone, the sign-up button is at the top of the menu drawer instead.
  const inLeague = usePathname().startsWith('/league');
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
            <Link href="/login?mode=up" className={`rounded-lg px-3 py-1.5 font-semibold text-white ${inLeague ? 'hidden md:inline-block' : ''}`} style={{ background: 'var(--accent)' }}>
              Sign Up Free
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
