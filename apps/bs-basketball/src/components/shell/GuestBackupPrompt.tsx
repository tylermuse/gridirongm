'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { createClient } from '@bs/core/supabase/client';
import { isCloudSyncEnabled, peekCloudSaves, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { trackEvent } from '@bs/core/analytics/track';
import { loginHref } from '@bs/core/analytics/signup';
import {
  dismissGuestBackupPrompt,
  finishGuestBackup,
  guestPromptMoment,
  markDeviceSignedIn,
  recordGamesPlayed,
  recordGuestVisit,
  setGuestBackupIntent,
  type GuestBackupOutcome,
  type GuestPromptMoment,
} from '@bs/core/guest-backup';
import { getLeagueJson, type BasketballLeagueState } from '@/lib/persistence/db';
import { leagueSlot, pushLeagueNow } from '@/lib/persistence/cloud';

/**
 * BS Hoops' guest backup prompt (Football's is src/components/game/
 * GuestBackupPrompt.tsx at the repo root; the rules are shared in
 * @bs/core/guest-backup).
 *
 * A guest's leagues live only in this browser. Once one is worth keeping (a
 * first game played, a visit on a second day, a finished season) a slim banner
 * offers a free account to back it up. It is never a wall: "Not now" hides it
 * for a week, and after three of those it stops for good.
 *
 * A guest who signs up from the banner gets what it promised: Cloud Saves is
 * switched on for this browser and the open league uploaded. Unlike Football,
 * nobody else is opted in: on Hoops, Cloud Saves stays off until a player
 * turns it on in Settings.
 */

const HEADLINE: Record<GuestPromptMoment, string> = {
  'first-game': 'Your first game is in the books, and your league is only saved in this browser.',
  season: 'You finished a season. Make a free account to keep your dynasty and play it on any device.',
  returning: 'Your league is only saved in this browser.',
};

const PITCH: Record<GuestPromptMoment, string | null> = {
  'first-game': 'Create a free account to back it up and pick it up on any device.',
  season: null,
  returning: 'Create a free account to back it up and pick it up on any device.',
};

const BUTTON: Record<GuestPromptMoment, string> = {
  'first-game': 'Back up my league',
  season: 'Keep my dynasty',
  returning: 'Back up my league',
};

const SHOWN_KEY = 'bs-guest-backup-shown';

/** True the first time this tab shows the prompt for a moment, so the shown
 *  event counts once per visit and not once per page. */
function firstShowThisVisit(moment: GuestPromptMoment): boolean {
  try {
    if (sessionStorage.getItem(SHOWN_KEY) === moment) return false;
    sessionStorage.setItem(SHOWN_KEY, moment);
  } catch {
    /* no session storage: count it */
  }
  return true;
}

// One backup run per page load, whichever mount starts it.
let inFlight: Promise<GuestBackupOutcome> | null = null;

function runBackup(leagueId: string): Promise<GuestBackupOutcome> {
  inFlight ??= (async () => {
    // Read once: the upload sends exactly the league this banner is about.
    const row = await getLeagueJson(leagueId);
    return finishGuestBackup({
      isSyncEnabled: isCloudSyncEnabled,
      // Each league has its own cloud slot, so only a copy of this league could be overwritten.
      countCloudSaves: async () => (await peekCloudSaves([leagueSlot(leagueId)]))?.length ?? null,
      enableSync: () => setCloudSyncEnabled(true),
      readLocalSave: async () => row?.json ?? null,
      upload: json => (row ? pushLeagueNow(json, {
        id: row.meta.id,
        displayName: row.meta.displayName,
        currentSeason: row.meta.currentSeason,
        currentPhase: row.meta.currentPhase,
        updatedAt: row.meta.updatedAt,
      }) : Promise.resolve({ ok: false })),
    });
  })()
    .catch((): GuestBackupOutcome => 'retry-later')
    .then(outcome => {
      trackEvent('guest_backup_result', { outcome, source: 'prompt' });
      return outcome;
    });
  return inFlight;
}

function Banner({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 px-4 py-2 border-b text-sm"
      style={{ background: 'color-mix(in srgb, var(--accent) 8%, transparent)', borderColor: 'color-mix(in srgb, var(--accent) 25%, transparent)' }}
    >
      {children}
    </div>
  );
}

export function GuestBackupPrompt({ league }: { league: BasketballLeagueState }) {
  const { user, loading } = useSubscription();
  const pathname = usePathname();
  const router = useRouter();
  // AppShell only mounts this in the browser with a league loaded, so
  // localStorage is there to read. Counting the visit is once-a-day idempotent.
  const [visit] = useState(() => recordGuestVisit());
  const userTeam = league.userTeamId ? league.teams.find(t => t.id === league.userTeamId) : undefined;
  // The user's team's games played, to notice a guest's first game. A league
  // that starts from the real season opens mid-schedule, so the rules count
  // what the total goes up by, not the total.
  const gamesKey = userTeam ? `${league.id}:${league.currentSeason}` : null;
  const teamGames = userTeam ? userTeam.record.wins + userTeam.record.losses : null;
  // Idempotent for the same inputs, so safe to run during render (and twice in StrictMode).
  const gamesPlayed = useMemo(
    () => (gamesKey === null || teamGames === null ? visit.gamesPlayed : recordGamesPlayed(gamesKey, teamGames).gamesPlayed),
    [gamesKey, teamGames, visit],
  );
  const guest = useMemo(() => ({ ...visit, gamesPlayed }), [visit, gamesPlayed]);
  // A season is written to seasonHistory when the league rolls over to the next one.
  const seasonsCompleted = Object.keys(league.seasonHistory ?? {}).length;
  const [authConfigured] = useState(() => !!createClient());
  const [dismissed, setDismissed] = useState(false);
  const [outcome, setOutcome] = useState<GuestBackupOutcome | null>(null);
  const shownTracked = useRef(false);

  const signedIn = !loading && !!user;
  // The Premium page has its own ask; don't stack a second one on top of it.
  const onPricing = pathname === '/pricing';
  // Spectator leagues have no team to lose; leave them alone.
  const moment =
    !loading && !user && !!userTeam && authConfigured && !dismissed && !onPricing
      ? guestPromptMoment(guest, { seasonsCompleted })
      : null;
  // Stay out of the way of a box score being read.
  const onGamePage = !!pathname?.startsWith('/game/');
  // They signed up from the banner, which promised a backup.
  const owed = signedIn && guest.intent;

  useEffect(() => {
    if (!moment || onGamePage || shownTracked.current) return;
    shownTracked.current = true;
    if (!firstShowThisVisit(moment)) return;
    trackEvent('guest_backup_prompt_shown', { moment, days: guest.days, seasons: seasonsCompleted, dismissals: guest.dismissals });
  }, [moment, onGamePage, guest, seasonsCompleted]);

  useEffect(() => {
    if (!signedIn) return;
    markDeviceSignedIn();
    if (!owed) return;
    let live = true;
    void runBackup(league.id).then(o => { if (live) setOutcome(o); });
    return () => { live = false; };
  }, [signedIn, owed, league.id]);

  if (onGamePage || dismissed) return null;

  if (moment) {
    return (
      <Banner>
        <p className="flex-1 min-w-0">
          <span className="font-semibold">{HEADLINE[moment]}</span>
          {PITCH[moment] && <>{' '}{PITCH[moment]}</>}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              trackEvent('guest_backup_prompt_clicked', { moment, seasons: seasonsCompleted });
              setGuestBackupIntent();
              router.push(loginHref(`backup_${moment.replace('-', '_')}`, { mode: 'signup', reason: 'backup', next: pathname || '/' }));
            }}
            className="rounded-lg px-3 py-1.5 text-xs font-bold text-white hover:brightness-95 transition"
            style={{ background: 'var(--accent)' }}
          >
            {BUTTON[moment]}
          </button>
          <button
            onClick={() => {
              const state = dismissGuestBackupPrompt();
              trackEvent('guest_backup_prompt_dismissed', { moment, dismissals: state.dismissals });
              setDismissed(true);
            }}
            className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
          >
            Not now
          </button>
        </div>
      </Banner>
    );
  }

  if (!owed && outcome === null) return null;
  if (outcome === 'retry-later') return null;

  const text =
    outcome === null ? 'Backing up your league…'
    : outcome === 'backed-up' ? 'Your league is backed up to your account. It will keep syncing from this browser.'
    : outcome === 'sync-on' ? 'Cloud Saves is on. Your league will back up as you play.'
    : outcome === 'cloud-exists' ? 'Your account already has a cloud copy of this league, so nothing was overwritten.'
    : outcome === 'too-large' ? 'Cloud Saves is on, but this league is too large to upload.'
    : 'Cloud Saves is on. This upload failed and will be tried again after your next move.';

  return (
    <Banner>
      <p className="flex-1 min-w-0">
        {text}
        {outcome !== null && (
          <>{' '}<Link href="/settings" className="font-semibold underline">Cloud Saves</Link></>
        )}
      </p>
      {outcome !== null && (
        <button
          onClick={() => setDismissed(true)}
          className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-sec)] hover:text-[var(--text)] transition-colors shrink-0 self-start sm:self-auto"
        >
          Got it
        </button>
      )}
    </Banner>
  );
}
