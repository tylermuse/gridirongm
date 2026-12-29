'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { loginHref } from '@bs/core/analytics/signup';

/**
 * "Sign In" + "Sign Up Free" for signed-out players; nothing once signed in or
 * while the session is still being read (so a member never sees it flash).
 *
 *   - 'ticker': the in-game top bar. Phones only have room for "Sign Up"; the
 *     login page switches to sign-in from there, and the drawer has both.
 *   - 'hero': over the start screen's dark banner.
 */
export function GuestAuthLinks({ placement }: { placement: 'ticker' | 'hero' }) {
  const { user, loading } = useSubscription();
  const pathname = usePathname() || '/';
  if (user || loading) return null;

  const hero = placement === 'hero';
  const src = hero ? 'home' : 'game_ticker';
  return (
    <div
      className={hero ? 'flex items-center gap-2' : 'shrink-0 flex items-center gap-1 px-2 sm:px-3 border-l'}
      style={hero ? undefined : { background: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <Link
        href={loginHref(src, { next: pathname })}
        className={`items-center rounded-lg font-semibold whitespace-nowrap transition-colors ${hero
          ? 'inline-flex h-10 px-4 text-sm text-white hover:bg-white/10'
          : 'hidden sm:inline-flex px-2 py-2 text-xs hover:bg-[var(--surface-2)]'}`}
      >
        Sign In
      </Link>
      <Link
        href={loginHref(src, { mode: 'signup', next: pathname })}
        className={`inline-flex items-center rounded-lg font-bold text-white whitespace-nowrap transition-all hover:brightness-110 ${hero ? 'h-10 px-4 text-sm' : 'px-3 py-2 text-xs'}`}
        style={{ background: 'var(--accent)' }}
      >
        Sign Up{hero ? ' Free' : <span className="hidden sm:inline">&nbsp;Free</span>}
      </Link>
    </div>
  );
}
