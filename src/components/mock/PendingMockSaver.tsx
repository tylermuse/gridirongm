'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { trackEvent } from '@bs/core/analytics/track';
import { flushPendingMock, readPendingMock } from '@/lib/savedMocks';
import { SavedMockToast } from './SavedMockToast';

/**
 * Writes a guest's stashed mock (see @/lib/savedMocks) the first time a
 * signed-in user is seen, on whatever page sign-in returned them to. Mounted
 * once, app-wide, in Providers.
 */
export function PendingMockSaver() {
  const { user, loading } = useSubscription();
  const [saved, setSaved] = useState(false);
  const signedIn = !loading && !!user;

  useEffect(() => {
    if (!signedIn || !readPendingMock()) return;
    let live = true;
    void flushPendingMock().then((mock) => {
      if (!mock) return;
      trackEvent('mock_saved', { team: mock.team, postAuth: true });
      if (live) setSaved(true);
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  const done = useCallback(() => setSaved(false), []);
  return saved ? <SavedMockToast message="Saved to My Mocks" onDone={done} /> : null;
}
