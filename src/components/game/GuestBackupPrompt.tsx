'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { useGameStore, flushPendingSave } from '@/lib/engine/store';
import { AUTOSAVE_SLOT, LEGACY_AUTOSAVE_SLOT, pushCloudAutosaveNow } from '@/lib/data/cloudAutosave';
import { createClient } from '@bs/core/supabase/client';
import { uploadPendingSlots } from '@/lib/saves/cloudSlots';
import { getCloudSyncPreference, isCloudSyncEnabled, peekCloudSaves, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { getItem as idbGetItem, flushPendingWrites } from '@bs/core/storage';
import { trackEvent } from '@bs/core/analytics/track';
import { loginHref, noteSignupAttempt } from '@bs/core/analytics/signup';
import {
  backupSourceFor,
  dismissGuestBackupPrompt,
  finishGuestBackup,
  guestPromptMoment,
  markDeviceSignedIn,
  recordGamesPlayed,
  recordGuestVisit,
  setGuestBackupIntent,
  type BackupSource,
  type GuestBackupOutcome,
  type GuestPromptMoment,
} from '@/lib/guestBackup';
import { markSeasonSignupModalShown, pendingSeasonSignupModal, seasonSignupArm } from '@/lib/seasonSignup';
import type { SeasonSummary } from '@/types';

type View = 'none' | 'prompt' | 'working' | 'auto-backed-up' | Exclude<GuestBackupOutcome, 'retry-later'>;

const HEADLINE: Record<GuestPromptMoment, string> = {
  'first-game': 'Your first game is in the books, and your franchise is only saved in this browser.',
  season: 'You finished a season. Make a free account to keep your dynasty and play it on any device.',
  returning: 'Your franchise is only saved in this browser.',
};

/** The line after the headline. The season headline already makes the pitch. */
const PITCH: Record<GuestPromptMoment, string | null> = {
  'first-game': 'Create a free account to back it up and pick it up on any device.',
  season: null,
  returning: 'Create a free account to back it up and pick it up on any device.',
};

const BUTTON: Record<GuestPromptMoment, string> = {
  'first-game': 'Back up my franchise',
  season: 'Keep my dynasty',
  returning: 'Back up my franchise',
};

/** The season-end sign-up test arm, sent with the banner's season-moment events. */
function armProps(moment: GuestPromptMoment): { arm?: string } {
  if (moment !== 'season') return {};
  const arm = seasonSignupArm();
  return arm ? { arm } : {};
}

const SHOWN_KEY = 'bs-guest-backup-shown';

/** True the first time this tab shows the prompt for a moment, so the shown
 *  event counts once per visit and not once per page (GameShell remounts the
 *  banner on every navigation, which logged it about 35 times per device). */
function firstShowThisVisit(moment: GuestPromptMoment): boolean {
  try {
    if (sessionStorage.getItem(SHOWN_KEY) === moment) return false;
    sessionStorage.setItem(SHOWN_KEY, moment);
  } catch {
    /* no session storage: count it */
  }
  return true;
}

// One backup run per page load, shared by every mount of the banner
// (StrictMode double-invoke, or GameShell remounting between pages).
let inFlight: Promise<GuestBackupOutcome> | null = null;
// Save-slot upload, once per page load for the same reason.
let slotUploadStarted = false;

function runBackup(source: BackupSource): Promise<GuestBackupOutcome> {
  inFlight ??= finishGuestBackup({
    isSyncEnabled: isCloudSyncEnabled,
    countCloudSaves: async () => (await peekCloudSaves([AUTOSAVE_SLOT, LEGACY_AUTOSAVE_SLOT]))?.length ?? null,
    enableSync: () => setCloudSyncEnabled(true),
    readLocalSave: async () => {
      await flushPendingWrites();
      return (await idbGetItem('gridiron-gm-autosave')) ?? null;
    },
    upload: pushCloudAutosaveNow,
  })
    .catch((): GuestBackupOutcome => 'retry-later')
    .then(outcome => {
      trackEvent('guest_backup_result', { outcome, source });
      return outcome;
    });
  return inFlight;
}

/**
 * Slim banner under the header that asks a guest with a league worth keeping
 * (a first game played, a return visit or a finished season) to make an account
 * so it is backed up, and backs up a signed-in player's league:
 * always for one who came from the banner, and for anyone else whose device
 * has never chosen whether to sync. The rules are in @/lib/guestBackup.
 */
export function GuestBackupPrompt() {
  const { user, loading } = useSubscription();
  const pathname = usePathname();
  const router = useRouter();
  const hasLeague = useGameStore(s => s.teams.length > 0 && !!s.userTeamId);
  const seasonsCompleted = useGameStore(s => Math.max(s.seasonHistory?.length ?? 0, s.champions?.length ?? 0));
  const seasonHistory = useGameStore(s => s.seasonHistory);
  const userTeamName = useGameStore(s => {
    const t = s.teams.find(x => x.id === s.userTeamId);
    return t ? `${t.city} ${t.name}` : null;
  });
  const players = useGameStore(s => s.players);
  // GameShell only mounts this in the browser, once the save has loaded, so
  // localStorage is there to read. Counting the visit is once-a-day idempotent.
  const [visit] = useState(() => recordGuestVisit());
  // The user's team's games played, to notice a guest's first game.
  const gamesKey = useGameStore(s => (s.userTeamId ? `${s.userTeamId}:${s.season}` : null));
  const teamGames = useGameStore(s => {
    const r = s.teams.find(t => t.id === s.userTeamId)?.record;
    return r ? r.wins + r.losses + r.ties : null;
  });
  // Idempotent for the same inputs, so safe to run during render (and twice in StrictMode).
  const gamesPlayed = useMemo(
    () => (gamesKey === null || teamGames === null ? visit.gamesPlayed : recordGamesPlayed(gamesKey, teamGames).gamesPlayed),
    [gamesKey, teamGames, visit],
  );
  const guest = useMemo(() => ({ ...visit, gamesPlayed }), [visit, gamesPlayed]);
  const [authConfigured] = useState(() => !!createClient());
  const [syncPreference] = useState(() => getCloudSyncPreference());
  const [dismissed, setDismissed] = useState(false);
  const [outcome, setOutcome] = useState<GuestBackupOutcome | null>(null);
  const shownTracked = useRef(false);
  // Season-end sign-up test, modal arm: the season whose modal is waiting.
  // Re-read when a season completes (the store queues it before re-rendering).
  const [modalClosed, setModalClosed] = useState(false);
  const modalSeason = useMemo(() => (modalClosed || seasonsCompleted < 1 ? null : pendingSeasonSignupModal()), [seasonsCompleted, modalClosed]);

  const signedIn = !loading && !!user;
  const moment =
    !loading && !user && hasLeague && authConfigured && !dismissed
      ? guestPromptMoment(guest, { seasonsCompleted })
      : null;
  const onGamePage = !!pathname?.startsWith('/game/');
  // The modal replaces the banner while it is up, and only off the game page.
  const showModal = moment === 'season' && modalSeason !== null && !onGamePage;
  const showPrompt = moment !== null && !showModal;
  // Signed in: back the league up if they came from the prompt, or if this
  // device has never chosen whether to sync.
  const source = signedIn ? backupSourceFor(guest, syncPreference) : null;

  useEffect(() => {
    if (!moment || showModal || onGamePage || shownTracked.current) return;
    shownTracked.current = true;
    if (!firstShowThisVisit(moment)) return;
    trackEvent('guest_backup_prompt_shown', { moment, days: guest.days, seasons: seasonsCompleted, dismissals: guest.dismissals, ...armProps(moment) });
  }, [moment, showModal, onGamePage, guest, seasonsCompleted]);

  // Modal shown: once per season, so mark it now (a reload falls back to the banner).
  useEffect(() => {
    if (!showModal || modalSeason === null) return;
    markSeasonSignupModalShown(modalSeason);
    trackEvent('season_signup_shown', { arm: 'modal', seasons: seasonsCompleted, days: guest.days });
  }, [showModal, modalSeason, seasonsCompleted, guest.days]);

  // Signed in: this is no longer a guest device; turn sync on and upload.
  useEffect(() => {
    if (!signedIn) return;
    markDeviceSignedIn();
    // Save slots follow the account: send up any this device holds that the
    // account is missing, so they show on the player's other devices.
    if (!slotUploadStarted) {
      slotUploadStarted = true;
      void uploadPendingSlots();
    }
    if (!source) return;
    let live = true;
    void runBackup(source).then(o => { if (live) setOutcome(o); });
    return () => { live = false; };
  }, [signedIn, source]);

  // Someone who came from the prompt sees every step. Someone backed up
  // without asking is only told once it has worked.
  const view: View = showPrompt
    ? 'prompt'
    : !source || dismissed
      ? 'none'
      : source === 'prompt'
        ? outcome === null ? 'working' : outcome === 'retry-later' ? 'none' : outcome
        : outcome === 'backed-up' ? 'auto-backed-up' : 'none';

  if (showModal && modalSeason !== null) {
    const summary = [...(seasonHistory ?? [])].reverse().find(s => s.season === modalSeason) ?? seasonHistory?.[seasonHistory.length - 1];
    return (
      <SeasonSignupModal
        season={modalSeason}
        teamName={userTeamName}
        facts={seasonFacts(summary, players)}
        onGoogle={async () => {
          trackEvent('season_signup_clicked', { arm: 'modal', method: 'google' });
          // This button skips /login, so it logs that page's funnel events itself.
          trackEvent('signup_method_clicked', { src: 'season_modal', mode: 'signup', method: 'google' });
          trackEvent('signup_submitted', { src: 'season_modal', mode: 'signup', method: 'google' });
          noteSignupAttempt({ src: 'season_modal', method: 'google' });
          setGuestBackupIntent();
          flushPendingSave();
          const supabase = createClient();
          const next = pathname || '/';
          const callback = `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}`;
          const res = await supabase?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: callback } });
          // No client or an OAuth error: fall back to the login page.
          if (!supabase || res?.error) router.push(loginHref('season_modal', { mode: 'signup', reason: 'backup', next }));
        }}
        onEmail={() => {
          trackEvent('season_signup_clicked', { arm: 'modal', method: 'email' });
          setGuestBackupIntent();
          flushPendingSave();
          router.push(loginHref('season_modal', { mode: 'signup', reason: 'backup', next: pathname || '/' }));
        }}
        onNotNow={() => {
          dismissGuestBackupPrompt();
          trackEvent('season_signup_dismissed', { arm: 'modal' });
          setModalClosed(true);
          setDismissed(true);
        }}
      />
    );
  }

  // Stay out of the way of a game being played.
  if (view === 'none' || onGamePage) return null;

  if (view === 'prompt') {
    if (!moment) return null;
    return (
      <Banner>
        <p className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-200">
          <span className="font-semibold">{HEADLINE[moment]}</span>
          {PITCH[moment] && <>{' '}{PITCH[moment]}</>}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              trackEvent('guest_backup_prompt_clicked', { moment, seasons: seasonsCompleted, ...armProps(moment) });
              setGuestBackupIntent();
              flushPendingSave();
              router.push(loginHref(`backup_${moment.replace('-', '_')}`, { mode: 'signup', reason: 'backup', next: pathname || '/' }));
            }}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition-colors"
          >
            {BUTTON[moment]}
          </button>
          <button
            onClick={() => {
              const state = dismissGuestBackupPrompt();
              trackEvent('guest_backup_prompt_dismissed', { moment, dismissals: state.dismissals, ...armProps(moment) });
              setDismissed(true);
            }}
            className="rounded-lg px-2 py-1.5 text-xs font-medium text-blue-900/70 hover:text-blue-900 dark:text-blue-200/70 dark:hover:text-blue-200 transition-colors"
          >
            Not now
          </button>
        </div>
      </Banner>
    );
  }

  const close = (
    <button
      onClick={() => setDismissed(true)}
      aria-label="Dismiss"
      className="shrink-0 self-start sm:self-auto rounded-lg px-2 py-1.5 text-xs font-medium text-blue-900/70 hover:text-blue-900 dark:text-blue-200/70 dark:hover:text-blue-200 transition-colors"
    >
      Dismiss
    </button>
  );

  if (view === 'working') {
    return (
      <Banner>
        <p className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-200">Backing up your franchise…</p>
      </Banner>
    );
  }

  if (view === 'auto-backed-up') {
    return (
      <Banner>
        <p className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-200">
          <span className="font-semibold">Your franchise is now backed up to your account.</span>{' '}
          It syncs as you play, so you can load it on any device. You can turn this off in{' '}
          <Link href="/settings" className="font-semibold underline">Settings</Link>.
        </p>
        {close}
      </Banner>
    );
  }

  if (view === 'cloud-exists') {
    return (
      <Banner>
        <p className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-200">
          <span className="font-semibold">This account already has a cloud save,</span> so this league was not uploaded over it.
          To replace the cloud save with this league, turn on Cloud Saves in{' '}
          <Link href="/settings" className="font-semibold underline">Settings</Link>.
        </p>
        {close}
      </Banner>
    );
  }

  const message: Record<Exclude<GuestBackupOutcome, 'cloud-exists' | 'retry-later'>, React.ReactNode> = {
    'backed-up': (
      <>
        <span className="font-semibold">Your franchise is backed up.</span>{' '}
        It will keep syncing to your account as you play. Sign in on any device to load it.
      </>
    ),
    'sync-on': (
      <>
        <span className="font-semibold">Cloud saves are on.</span>{' '}
        Your franchise will sync to your account as you play.
      </>
    ),
    'upload-failed': (
      <>
        <span className="font-semibold">Cloud saves are on,</span>{' '}
        but the first upload did not go through. It will try again the next time your league saves.
      </>
    ),
    'too-large': (
      <>
        <span className="font-semibold">This league is too large to back up.</span>{' '}
        Your save on this device is not affected.
      </>
    ),
  };

  return (
    <Banner>
      <p className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-200">{message[view]}</p>
      {close}
    </Banner>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-blue-200 bg-blue-50 dark:border-blue-400/40 dark:bg-blue-950/40 px-4 py-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4" role="status">
      {children}
    </div>
  );
}

const PLAYOFF_LINE: Record<SeasonSummary['userPlayoffResult'], string> = {
  missed: 'Missed the playoffs',
  wildcard: 'Lost in the Wild Card round',
  divisional: 'Lost in the Divisional round',
  conference: 'Lost in the Conference Championship',
  runnerup: 'Lost in the Championship',
  champion: 'Won the Championship',
};

/** "Dallas Wranglers" → "Dallas Wranglers'", "Miami Heat" → "Miami Heat's". */
export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

/** Two or three facts from the guest's season, skipping any we can't read cleanly. */
export function seasonFacts(
  summary: SeasonSummary | undefined,
  players: { id: string; firstName: string; lastName: string; position: string }[],
): string[] {
  if (!summary) return [];
  const facts: string[] = [];
  const r = summary.userRecord;
  if (r && Number.isFinite(r.wins) && Number.isFinite(r.losses)) facts.push(`${r.wins}-${r.losses} record`);
  if (summary.userPlayoffResult && PLAYOFF_LINE[summary.userPlayoffResult]) facts.push(PLAYOFF_LINE[summary.userPlayoffResult]);
  // A season award one of their players won (MVP, OPOY, ...), if any.
  const award = summary.userTeamId ? summary.awards?.find(a => a.teamId === summary.userTeamId) : undefined;
  const winner = award ? players.find(p => p.id === award.playerId) : undefined;
  if (award && winner) facts.push(`${winner.position} ${winner.firstName} ${winner.lastName}: ${award.award}`);
  return facts.slice(0, 3);
}

/**
 * Season-end sign-up test, modal arm: a centered ask with the guest's own
 * season on it. "Not now" counts as a dismissal (same snooze and cap as the
 * banner).
 */
function SeasonSignupModal({
  season,
  teamName,
  facts,
  onGoogle,
  onEmail,
  onNotNow,
}: {
  season: number;
  teamName: string | null;
  facts: string[];
  onGoogle: () => void;
  onEmail: () => void;
  onNotNow: () => void;
}) {
  const [pending, setPending] = useState(false);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="season-signup-title">
      <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-xl p-6">
        <h2 id="season-signup-title" className="text-xl font-black">Season {season} is in the books.</h2>
        <p className="mt-2 text-sm text-[var(--text-sec)]">
          Make a free account to keep {teamName ? <>the {possessive(teamName)}</> : 'your'} dynasty and pick it up on your phone or any computer.
        </p>
        {facts.length > 0 && (
          <ul className="mt-4 space-y-1.5 rounded-lg bg-[var(--surface-2)] px-4 py-3 text-sm">
            {facts.map(f => (
              <li key={f} className="flex items-start gap-2"><span className="text-blue-600">•</span><span>{f}</span></li>
            ))}
          </ul>
        )}
        <div className="mt-5 space-y-2">
          <button
            onClick={() => { if (pending) return; setPending(true); onGoogle(); }}
            disabled={pending}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition-colors disabled:opacity-60"
          >
            {pending ? 'Opening Google…' : 'Continue with Google'}
          </button>
          <button
            onClick={onEmail}
            className="w-full rounded-xl border border-[var(--border)] py-3 text-sm font-bold hover:bg-[var(--surface-2)] transition-colors"
          >
            Use email
          </button>
          <button
            onClick={onNotNow}
            className="w-full py-2 text-xs font-medium text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
