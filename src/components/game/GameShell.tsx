'use client';

import { useState, useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { GameTicker } from './GameTicker';
import { GlobalBooth } from './GlobalBooth';
import { FiredModal } from './FiredModal';
import { GuestBackupPrompt } from './GuestBackupPrompt';
import { MomentQueue } from './MomentQueue';
import { TradeGradeReveal } from './TradeGradeReveal';
import { FarewellScreen } from './FarewellScreen';
import { HofClassScreen } from './HofClassScreen';
import { Button } from '@/components/ui/Button';
import { useGameStore, flushPendingSave, flushToStorage, useSaveLoadStatus, useSaveWriteFailure, retrySaveLoad, continueWithoutSave } from '@/lib/engine/store';
import { getTeamColorVars } from '@/lib/teamColors';
import { setFeedbackContext } from '@bs/core/feedback/client';
import { useAiSpotlightPrefetch } from '@/components/providers/useAiSpotlightPrefetch';
import { useOfflineShells } from '@/components/providers/useOfflineShells';

export function GameShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const godMode = useGameStore(s => s.leagueSettings?.godMode ?? false);
  const teams = useGameStore(s => s.teams);
  const userTeamId = useGameStore(s => s.userTeamId);
  const userTeam = teams.find(t => t.id === userTeamId);
  const saveStatus = useSaveLoadStatus();
  // Write the Premium AI Team Spotlight at sim time, not when the dashboard opens.
  useAiSpotlightPrefetch();
  // Save every game screen to the device so the league plays with no connection.
  useOfflineShells();

  // Autosaves are coalesced (written a beat after a burst of updates), so
  // write anything still queued the moment the page is hidden or closed —
  // on phones, backgrounding the browser is often the last chance. Lives in
  // GameShell so it covers every in-game page, not just the live-sim route.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingSave();
    };
    window.addEventListener('pagehide', flushPendingSave);
    document.addEventListener('visibilitychange', onVisibility);
    // Old builds stashed a full copy of the league here on every tab close;
    // nothing ever read it back.
    try { localStorage.removeItem('gridiron-gm-autosave-recovery'); } catch { /* unavailable */ }
    return () => {
      window.removeEventListener('pagehide', flushPendingSave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Feedback modal: attach where the player is in their league (read lazily on send).
  useEffect(() => setFeedbackContext(() => {
    const { season, week, phase, teams: ts, userTeamId: uid } = useGameStore.getState();
    return { season, week, phase, team: ts.find(t => t.id === uid)?.abbreviation ?? '' };
  }), []);

  if (saveStatus !== 'ready') return <SaveLoadScreen status={saveStatus} />;

  return (
    <div className="flex min-h-screen" style={userTeam ? getTeamColorVars(userTeam) as React.CSSProperties : undefined}>
      {/* Mobile overlay backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar: always visible on md+, drawer overlay on mobile */}
      <div className="hidden md:block">
        <Sidebar />
      </div>
      <div className={`
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-200 ease-in-out md:hidden
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <Sidebar onNavigate={() => setSidebarOpen(false)} />
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky header stack — pins the ticker (with the mobile hamburger)
            and the phase TopBar to the viewport top together so the menu
            button stays reachable as the user scrolls down any page. */}
        <div className="sticky top-0 z-20">
          <GameTicker onMenuToggle={() => setSidebarOpen(v => !v)} />
          <TopBar />
          <SaveWarning />
        </div>
        {godMode && (
          <div className="bg-yellow-500/10 border-b border-yellow-400/30 px-4 py-1 text-center">
            <span className="text-xs font-bold text-yellow-600">God Mode Active</span>
          </div>
        )}
        {/* Returning guests: offer an account so the league is backed up. */}
        <GuestBackupPrompt />
        {/* Phones: clear the bottom action bar, whatever its height right now. */}
        <main className="flex-1 p-3 md:p-6 overflow-auto pb-[calc(var(--action-bar-h,0px)+1rem)] sm:pb-6">{children}</main>
      </div>

      <GlobalBooth />
      <FiredModal />
      {/* Big Moments: celebration cards after a sim. */}
      <MomentQueue />
      <TradeGradeReveal />
      <FarewellScreen />
      <HofClassScreen />
    </div>
  );
}

/** Shown while the browser is refusing the autosave (storage full, private
 *  window, blocked site data). The game still runs from memory, so the player
 *  has to know that a reload goes back to the last save that landed: until
 *  this existed, that was a silent loss of everything since. */
function SaveWarning() {
  const failure = useSaveWriteFailure();
  const [retrying, setRetrying] = useState(false);
  if (!failure) return null;
  const full = failure.name === 'QuotaExceededError';
  return (
    <div role="alert" className="bg-red-600 text-white px-3 md:px-6 py-2 text-xs sm:text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-bold">Your league is not being saved.</span>
      <span>
        {full
          ? 'This browser has no room left for it. Deleting a slot under Save/Load can free some.'
          : 'This browser refused the save.'}
        {' '}Keep this tab open: reloading goes back to your last save.
      </span>
      <button
        type="button"
        disabled={retrying}
        onClick={async () => {
          setRetrying(true);
          try { await flushToStorage(); } finally { setRetrying(false); }
        }}
        className="font-semibold underline underline-offset-2 disabled:opacity-60"
      >
        {retrying ? 'Saving…' : 'Try saving again'}
      </button>
    </div>
  );
}

/** Stands in for the game while the saved league loads, or after it failed to,
 *  so a slow or failed load never shows the empty preseason league (and its
 *  sim buttons) in place of the real one. */
function SaveLoadScreen({ status }: { status: 'loading' | 'failed' }) {
  const [retrying, setRetrying] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (status !== 'loading') return;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, [status]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm text-[var(--text-sec)]">Loading your league…</p>
        {slow && (
          <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-sm text-center space-y-4">
        <h2 className="text-lg font-bold">Your league didn&apos;t load</h2>
        <p className="text-sm text-[var(--text-sec)]">
          Nothing has been overwritten. Try loading it again, or reload the page.
        </p>
        <Button
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await retrySaveLoad();
            setRetrying(false);
          }}
        >
          {retrying ? 'Loading…' : 'Try again'}
        </Button>
        <button
          onClick={continueWithoutSave}
          className="block mx-auto text-xs text-[var(--text-sec)] underline"
        >
          Continue without it (a new league will replace the save)
        </button>
      </div>
    </div>
  );
}
