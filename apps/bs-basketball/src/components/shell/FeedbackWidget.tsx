'use client';

import { FeedbackModal, openFeedback } from '@bs/core/feedback/client';
import { usePathname } from 'next/navigation';
import { useBoothStore } from '@/lib/show/booth';
import { DISCORD_URL } from './SidebarFooter';

/**
 * Mounts the shared "Feedback & questions" modal on every page (messages are
 * tagged app = 'bs-hoops' by /api/feedback and show in the admin view on
 * bs-football.com), plus a labeled floating button on pages without the Booth.
 * In-game screens give the Booth this corner, so they open the modal from the
 * sidebar entry and the mobile header button instead. The button sits at z-30
 * so the mobile nav drawer and bottom sheets (z-40/50) cover it.
 */
export function FeedbackWidget() {
  const boothMounted = useBoothStore(s => s.mounted);
  // On phones the button would sit on top of the Premium page's plan cards.
  const onPricing = usePathname() === '/pricing';
  return (
    <>
      {!boothMounted && (
        <button
          onClick={() => openFeedback()}
          title="Feedback & questions"
          className={`fixed bottom-5 right-5 z-30 ${onPricing ? 'hidden md:flex' : 'flex'} items-center gap-2 pl-3 pr-4 h-11 rounded-full text-white text-sm font-semibold shadow-lg hover:brightness-110 hover:-translate-y-0.5 active:translate-y-0 transition-all`}
          style={{ background: 'var(--accent)' }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span>Feedback</span>
        </button>
      )}
      <FeedbackModal appName="BS Hoops" discordUrl={DISCORD_URL} instantAnswers />
    </>
  );
}
