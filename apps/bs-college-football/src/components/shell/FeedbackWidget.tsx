'use client';

import { usePathname } from 'next/navigation';
import { FeedbackModal, openFeedback } from '@bs/core/feedback/client';
import { APP_NAME, DISCORD_URL } from '@/lib/config';

/**
 * The shared "Feedback & questions" modal on every page, with a floating
 * button to open it. Messages go to /api/feedback tagged with this app's id
 * and show in the admin view on bs-football.com.
 */
export function FeedbackWidget() {
  // Inside a league the sidebar has the "Feedback & questions" button.
  const inLeague = usePathname().startsWith('/league');
  return (
    <>
      {!inLeague && <button
        onClick={() => openFeedback()}
        title="Feedback & questions"
        className="fixed bottom-5 right-5 z-30 flex h-11 items-center gap-2 rounded-full pl-3 pr-4 text-sm font-semibold text-white shadow-lg transition-all hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0"
        style={{ background: 'var(--accent)' }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>Feedback</span>
      </button>}
      <FeedbackModal appName={APP_NAME} discordUrl={DISCORD_URL} instantAnswers />
    </>
  );
}
