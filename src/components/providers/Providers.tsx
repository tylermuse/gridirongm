'use client';

import { type ReactNode } from 'react';
import { SubscriptionProvider } from './SubscriptionProvider';
import { PendingMockSaver } from '@/components/mock/PendingMockSaver';
import { useInteractionTracking, usePageView } from '@bs/core/analytics';

function PageViewTracker() {
  usePageView();
  useInteractionTracking();
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SubscriptionProvider>
      <PageViewTracker />
      <PendingMockSaver />
      {children}
    </SubscriptionProvider>
  );
}
