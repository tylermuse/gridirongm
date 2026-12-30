'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { APP_NAME } from '@/lib/config';

/** Top bar: the game's name and the account area, worded as on BS Football's front page. Navigation arrives with the league. */
export function AppHeader() {
  const { user, loading, tier, signOut } = useSubscription();
  // Inside a league the sidebar carries the name and the account, as in BS Football.
  if (usePathname().startsWith('/league')) return null;
  const name = (user?.user_metadata?.display_name as string | undefined) ?? user?.email?.split('@')[0] ?? 'Coach';
  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
        <Link href="/" className="shrink-0 text-base font-black tracking-tight">
          <span className="text-blue-600">BS</span>{APP_NAME.replace(/^BS/, '')}
        </Link>
        <div className="flex min-w-0 items-center gap-1 whitespace-nowrap text-sm sm:gap-2">
          {loading ? null : user ? (
            <>
              <span className="hidden truncate text-[var(--text-sec)] sm:inline">
                Signed in as <span className="font-semibold text-[var(--text)]">{name}</span>
              </span>
              {tier === 'premium' && (
                <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}>Premium</span>
              )}
              <button onClick={() => void signOut()} className="inline-flex h-9 items-center rounded-lg px-3 font-semibold transition-colors hover:bg-[var(--surface-2)]">Sign out</button>
            </>
          ) : (
            <>
              <Link href="/login" className="inline-flex h-9 items-center rounded-lg px-2 font-semibold sm:px-3 transition-colors hover:bg-[var(--surface-2)]">Sign In</Link>
              <Link href="/login?mode=up" className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-3 font-bold sm:px-4 text-white transition-colors hover:bg-blue-700">Sign Up Free</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
