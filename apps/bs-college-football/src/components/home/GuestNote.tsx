'use client';

import Link from 'next/link';
import { useSubscription } from '@/components/providers/SubscriptionProvider';

/** The line under the hero: what an account adds, worded for whoever is looking. */
export function GuestNote() {
  const { user, loading } = useSubscription();
  return (
    <p className="mt-4 min-h-4 text-xs text-[var(--text-sec)]">
      {loading ? null : user ? 'Play free. Your account saves your leagues across devices.' : (
        <>
          Play free as a guest.{' '}
          <Link href="/login?mode=up" className="font-semibold text-blue-600 underline underline-offset-2">Create a free account</Link>
          {' '}to save your leagues across devices.
        </>
      )}
    </p>
  );
}
