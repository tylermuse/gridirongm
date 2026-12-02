'use client';

import { type ReactNode } from 'react';
import { useInteractionTracking, usePageView } from '@bs/core/analytics';
import { SubscriptionProvider } from './SubscriptionProvider';

/**
 * App providers.
 *
 * SubscriptionProvider reads the signed-in Supabase user and their Premium
 * state from the tables all three games share.
 *
 * PageViewTracker sends page_view and session_start beacons, and the
 * click / hover / change autocapture behind the admin feature-usage report,
 * to /api/analytics/track (rows tagged with this app's id).
 */
function PageViewTracker() {
  usePageView();
  useInteractionTracking();
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SubscriptionProvider>
      <PageViewTracker />
      {children}
    </SubscriptionProvider>
  );
}
