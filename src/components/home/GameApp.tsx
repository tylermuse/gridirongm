'use client';

import { injuryLabel } from '@/lib/engine/injuryHistory';
import React, { useState, useEffect, useRef } from 'react';
import HeroVideo from './HeroVideo';
import Link from 'next/link';
import { loginHref } from '@bs/core/analytics/signup';
import { useSearchParams, useRouter } from 'next/navigation';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { SpotlightAudioPlayer } from '@/components/game/SpotlightAudioPlayer';
import { SpotlightCallIn } from '@/components/game/SpotlightCallIn';
import { SpotlightShowPlayer } from '@/components/game/SpotlightShowPlayer';
import { episodeLabelFor } from '@/components/game/SpotlightShowPoster';
import { buildGameTopics, gameTopicsForMoment } from '@/lib/spotlight/showGame';
import { computeShowStatLine } from '@/lib/spotlight/teamStats';
import { useAiCommentary } from '@/components/providers/useAiCommentary';

import { useGameStore, computeLuxuryTax, whenSaveLoadSettles, retrySaveLoad, flushToStorage, type MockDraftStartPlan, type MockDraftStartStage } from '@/lib/engine/store';
import { draftStartPlan, replayForGame, type MockDraftData } from '@/lib/mockDraft/engine';
import { migrateFromLocalStorage, getItem as idbGetItem } from '@bs/core/storage';
import { setItem as idbSetItem } from '@bs/core/storage';
import { getDeviceId, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { peekCloudAutosave, pullCloudAutosave } from '@/lib/data/cloudAutosave';
import { PlayerModal } from '@/components/game/PlayerModal';
import { RecordWatchCard } from '@/components/game/RecordWatchCard';
import { TeamRosterModal } from '@/components/game/TeamRosterModal';
import { GameShell } from '@/components/game/GameShell';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { afterPaint } from '@/components/ui/useBusyAction';
import { LEAGUE_TEAMS, type TeamTemplate } from '@/lib/data/teams';
import type { PickerTeam } from '@/lib/data/leagueImport';
import { takeStashedUpload } from '@/lib/engine/exhibition';
import { teamOffenseYards } from '@/lib/engine/teamOffense';
import { backupLeagueToFreeSlot } from '@/lib/saves/backupToFreeSlot';
import { type ImportedLeagueData, loadLeagueFromUrl, loadNativeSaveIntoApp, BsfNativeSaveImportError, readUploadedLeagueFile, LeagueFileUploadError } from '@/lib/data/leagueImport';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { SpectatorBanner, useIsSpectator } from '@/components/game/SpectatorBanner';
import { generateTeamSpotlight, COMMENTATORS, type SpotlightContext } from '@/lib/engine/debate';
import { getAiSpotlightState, subscribeAiSpotlight, fetchAiSpotlight, detectNarrativeMoment, userPlayoffState, aiSpotlightCacheKey } from '@/lib/engine/aiSpotlight';
import { ALL_ACHIEVEMENTS } from '@/lib/engine/achievements';
import { DebateBubble } from '@/components/game/DebateBubble';
import { formatRecord, findRivalry } from '@/types';
import OwnerMeter from '@/components/OwnerMeter';
import { ProgressRing } from '@/components/shared/ProgressRing';
import { AdSlot } from '@/components/AdSlot';

/** The real 2026 NFL file the picker's default "real season" choice plays. */
const REAL_SEASON_ROSTER_URL = '/rosters/FBGM_NFL_Roster_2026_Updated.json';

function TeamPicker({ realTeams = [] }: { realTeams?: PickerTeam[] }) {
  const { newLeague } = useGameStore();
  const { user, loading: authLoading } = useSubscription();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ?import=fbgm (linked from Football GM posts) opens the import panel.
  const [showImport, setShowImport] = useState(searchParams.get('import') === 'fbgm');
  const [importUrl, setImportUrl] = useState('');
  // Name of the Football GM export the player uploaded, when the active league
  // came from a file rather than a URL. Its blob: URL lives in activeUrl.
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  // Coming from a /live exhibition ("Play a full season with this league"):
  // load the league they just watched, ready to pick a team.
  useEffect(() => {
    if (searchParams.get('import') !== 'fbgm') return;
    let cancelled = false;
    void takeStashedUpload().then(json => {
      if (json && !cancelled) void applyUploadedFile(new Blob([json], { type: 'application/json' }), 'your Football GM league');
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The import panel sits below the hero and team grid; bring it into view
  // when a Football GM player arrives via ?import=fbgm.
  useEffect(() => {
    if (searchParams.get('import') !== 'fbgm') return;
    const id = window.setTimeout(() => {
      document.getElementById('league-import')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchParams]);
  const [importLoading, setImportLoading] = useState(false);
  const [importedTeams, setImportedTeams] = useState<ImportedLeagueData | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [savedGame, setSavedGame] = useState<{ teamAbbr: string; season: number; wins: number; losses: number; phase: string } | null>(null);
  // A newer cloud save (from another device / this account) that the user can
  // pull down. Populated on mount when cloud sync is on and the remote row is
  // ahead of what's local. null = nothing to offer.
  const [cloudRestore, setCloudRestore] = useState<{ updatedAt: string; fromOtherDevice: boolean } | null>(null);
  const [cloudRestoring, setCloudRestoring] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [startMode, setStartMode] = useState<'offseason' | 'regular'>(
    searchParams.get('startMode') === 'regular' ? 'regular' : 'offseason'
  );
  const [teamSearch, setTeamSearch] = useState('');
  // What "Pick your team" starts when no league file is loaded. Real-roster
  // leagues converted far better than the fictional offseason start (65% vs
  // 44% of new players simmed a week, Tyler 11/14), so the real 2026 season is
  // the default; both choices go straight to games, no offseason first.
  const [leagueChoice, setLeagueChoice] = useState<'real' | 'fictional'>(realTeams.length ? 'real' : 'fictional');
  const playingReal = !activeUrl && leagueChoice === 'real' && realTeams.length > 0;
  // ?team=ABBR (from the /mock-draft CTA) puts that team first and highlights it.
  // It doesn't start the league: picking a team is still the user's click.
  const preselectedTeam = searchParams.get('team')?.toUpperCase() ?? null;
  const autoLoadedRef = useRef(false);

  // ?mock=<share query> (from a finished /mock-draft): offer to open the league
  // at that draft, with the mock's picks already made. Read from the same data
  // file the mock used; an older mock (stale order) just doesn't offer it.
  const mockParam = searchParams.get('mock');
  const [mockPlan, setMockPlan] = useState<MockDraftStartPlan | null>(null);
  const [mockUnavailable, setMockUnavailable] = useState(false);
  const [mockProgress, setMockProgress] = useState<string | null>(null);
  // Kept so a click on the mock team before the plan has loaded waits for it
  // instead of quietly starting a normal league.
  const mockPlanPromise = useRef<Promise<MockDraftStartPlan | null> | null>(null);
  useEffect(() => {
    if (!mockParam) return;
    let cancelled = false;
    const promise = fetch('/mock/nfl-2027.json')
      .then((res) => (res.ok ? (res.json() as Promise<MockDraftData>) : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        const replay = replayForGame(data, new URLSearchParams(mockParam));
        return replay ? draftStartPlan(data, replay) : null;
      })
      .catch(() => null);
    mockPlanPromise.current = promise;
    promise.then((plan) => {
      if (cancelled) return;
      setMockPlan(plan);
      setMockUnavailable(!plan);
    });
    return () => { cancelled = true; };
  }, [mockParam]);

  /** A team tile click. The mock's team starts at the draft with the mock's picks, same as the card above. */
  async function pickTeam(abbr: string) {
    if (mockParam && abbr === preselectedTeam && mockPlanPromise.current) {
      const plan = await mockPlanPromise.current;
      if (plan) return handlePick(abbr, false, plan);
    }
    return handlePick(abbr);
  }

  // Auto-load roster from ?roster= query param (e.g. from /rosters page)
  useEffect(() => {
    if (autoLoadedRef.current) return;
    const rosterParam = searchParams.get('roster');
    if (!rosterParam) return;
    autoLoadedRef.current = true;
    const url = rosterParam.startsWith('/') ? `${window.location.origin}${rosterParam}` : rosterParam;
    setImportUrl(url);
    setShowImport(true);
    setImportLoading(true);
    loadLeagueFromUrl(url)
      .then((data) => {
        setImportedTeams(data);
        setActiveUrl(url);
      })
      .catch(async (err) => {
        if (err instanceof BsfNativeSaveImportError && err.nativeSave !== undefined) {
          const routed = await routeNativeSave(err.nativeSave);
          if (routed) return; // reloading into the loaded save
        }
        setError(err instanceof BsfNativeSaveImportError ? err.message : 'Failed to load roster file.');
      })
      .finally(() => setImportLoading(false));
  }, [searchParams]);

  // Visitors arriving via a "Play in BS Football" deep link (?roster=...) have
  // already decided to play, so skip the first-visit hero and take them
  // straight to team selection once the roster file has loaded (waiting avoids
  // scrolling to a spot that moves when the imported teams render).
  const arrivedToPick = searchParams.get('roster') !== null;
  const scrolledToPickerRef = useRef(false);
  useEffect(() => {
    if (!arrivedToPick || scrolledToPickerRef.current) return;
    if (importLoading || (!importedTeams && !error)) return;
    scrolledToPickerRef.current = true;
    requestAnimationFrame(() => {
      document.getElementById('team-picker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [arrivedToPick, importLoading, importedTeams, error]);

  const [migrated, setMigrated] = useState(false);

  // After a native-save URL import reloads the page (§1.3), surface the one-time
  // notice explaining that the link was a saved game (now loaded), not a roster.
  useEffect(() => {
    let msg: string | null = null;
    try {
      msg = sessionStorage.getItem('gg-import-notice');
      if (msg) sessionStorage.removeItem('gg-import-notice');
    } catch { /* sessionStorage unavailable */ }
    if (!msg) return;
    setImportNotice(msg);
    const t = setTimeout(() => setImportNotice(null), 9000);
    return () => clearTimeout(t);
  }, []);

  // Migrate localStorage → IndexedDB on first load, then check for autosave
  useEffect(() => {
    async function checkSave() {
      try {
        // Run migration first (no-ops if already done)
        const didMigrate = await migrateFromLocalStorage();
        if (didMigrate) setMigrated(true);

        const raw = await idbGetItem('gridiron-gm-autosave');
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const state = parsed.state ?? parsed;
        if (state.userTeamId && state.teams?.length > 0) {
          const team = state.teams.find((t: { id: string; abbreviation: string }) => t.id === state.userTeamId);
          const userRecord = state.teams.find((t: { id: string; record: { wins: number; losses: number } }) => t.id === state.userTeamId)?.record;
          const PHASE_LABELS: Record<string, string> = {
            preseason: 'Preseason', regular: 'Regular Season', playoffs: 'Playoffs',
            resigning: 'Re-signing', draft: 'Draft', freeAgency: 'Free Agency', offseason: 'Offseason',
          };
          setSavedGame({
            teamAbbr: team?.abbreviation ?? '???',
            season: state.season ?? 1,
            wins: userRecord?.wins ?? 0,
            losses: userRecord?.losses ?? 0,
            phase: PHASE_LABELS[state.phase] ?? state.phase ?? 'Unknown',
          });
        }

        // Cloud Saves: whenever the user is signed in, check for a cloud
        // autosave to restore. peekCloudAutosave self-guards on signed-in and a row
        // only exists if the user opted into sync on some device, so users who
        // never enabled it (or aren't signed in) see nothing. We offer a
        // restore when there's no local save yet, or the cloud save came from a
        // different device. We never auto-stomp — the idb write path keeps the
        // save-wipe guard and the user taps "Load it".
        try {
          // Only who wrote it and when: the save itself is fetched if the user
          // taps "Load it", not on every visit to this page.
          const remote = await peekCloudAutosave();
          if (remote) {
            const fromOtherDevice = !!remote.device_id && remote.device_id !== getDeviceId();
            const noLocalSave = !raw;
            if (noLocalSave || fromOtherDevice) {
              setCloudRestore({
                updatedAt: remote.updated_at,
                fromOtherDevice,
              });
            }
          }
        } catch { /* cloud pull is best-effort */ }
      } catch {
        // Ignore parse errors
      }
    }
    checkSave();
  }, []);

  async function handleResume() {
    setResumeLoading(true);
    // The store auto-hydrates from IndexedDB via the persist middleware; wait
    // for that (retrying a failed load once) so Resume never opens the
    // dashboard on the empty pre-load state.
    let status = await whenSaveLoadSettles();
    if (status === 'failed') status = await retrySaveLoad();
    if (status === 'ready' && useGameStore.getState().teams.length > 0) {
      useGameStore.setState({ initialized: true });
    } else {
      setResumeLoading(false);
      setError('Your saved league could not be loaded. Reload the page to try again.');
    }
  }

  // Pull a newer cloud save down onto this device. We write through the storage
  // layer (which keeps the save-wipe guard) and reload so the store rehydrates
  // from the freshly-written autosave.
  async function handleCloudRestore() {
    if (!cloudRestore) return;
    setCloudRestoring(true);
    try {
      // The cloud copy is compressed; this is the save itself, decoded. The
      // local autosave must only ever be given raw JSON.
      const save = await pullCloudAutosave();
      if (!save) {
        setCloudRestoring(false);
        setError('Your cloud save could not be downloaded. Check your connection and try again.');
        return;
      }
      await idbSetItem('gridiron-gm-autosave', save);
      // Keep this device in sync from now on, so edits here push back up.
      setCloudSyncEnabled(true);
      window.location.reload();
    } catch {
      setCloudRestoring(false);
    }
  }

  async function handlePick(abbr: string, spectator: boolean = false, plan: MockDraftStartPlan | null = null) {
    // Auto-save current league to next available slot before starting new one
    if (savedGame) {
      // An empty slot (1-5), or 0 when all five are taken.
      const savedToSlot = await backupLeagueToFreeSlot();
      if (savedToSlot === 0) {
        // All slots full — ask user
        if (!window.confirm(`All 5 save slots are full. Your current league (${savedGame.teamAbbr}, Season ${savedGame.season}, ${formatRecord({ wins: savedGame.wins, losses: savedGame.losses })}) will be overwritten. Use Save/Load to free a slot first, or continue to overwrite.`)) {
          return;
        }
      } else {
        // Saved successfully — brief notification would be nice but just proceed
      }
    }
    setLoading(true);
    setError(null);
    if (plan && activeUrl) {
      const labels: Record<MockDraftStartStage, string> = {
        loading: 'Loading rosters…',
        season: 'Simming the rest of the season',
        playoffs: 'Simming the playoffs…',
        offseason: 'Running the offseason',
        draft: 'Making your mock picks…',
        done: 'Heading to the draft…',
      };
      try {
        await useGameStore.getState().startAtMockDraft(abbr, activeUrl, plan, (stage, detail) => {
          setMockProgress(detail ? `${labels[stage]}: ${detail}` : labels[stage]);
        });
        // Reload into the draft only if the save landed: a reload reads the
        // league back from disk, and without it the simmed season is gone.
        if (await flushToStorage()) window.location.href = '/draft';
        else router.push('/draft');
      } catch {
        setMockProgress(null);
        setError('Failed to start at the draft. Please try again.');
        setLoading(false);
      }
      return;
    }
    try {
      if (activeUrl) {
        await newLeague(abbr, activeUrl, startMode, spectator);
      } else if (playingReal) {
        await newLeague(abbr, REAL_SEASON_ROSTER_URL, 'regular', spectator, { entry: 'home_real' });
      } else {
        await newLeague(abbr, undefined, 'regular', spectator, { entry: 'home_fictional' });
      }
      // Clear ?roster= from the URL so HomeContent stops forcing TeamPicker.
      // Without this, users who arrived via /rosters "Play in BS Football"
      // would stay stuck on the picker even after initializing a new league.
      if (searchParams.get('roster') !== null || searchParams.get('import') === 'fbgm') {
        router.replace('/');
      }
      // Store is now initialized — Dashboard renders automatically on this page
    } catch {
      setError('Failed to start league. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  // When a URL import turns out to be a BS Football native save (someone pasting
  // a community *save* link rather than a roster — e.g. somedude4759's FSL-2
  // file), don't dead-end on the typed error. Load it the same way Save/Load
  // does, stash a one-time notice, and reload so it rehydrates. (§1.3)
  async function routeNativeSave(nativeSave: unknown): Promise<boolean> {
    try {
      const meta = await loadNativeSaveIntoApp(nativeSave);
      const where = meta.season
        ? ` (Season ${meta.season}${meta.teamAbbr ? `, ${meta.teamAbbr}` : ''})`
        : '';
      try {
        sessionStorage.setItem(
          'gg-import-notice',
          `Loaded as a BS Football save${where} — that link was a saved game, not a roster. Hit Resume to jump back in.`,
        );
      } catch { /* sessionStorage unavailable — proceed without the notice */ }
      window.location.reload();
      return true;
    } catch {
      return false;
    }
  }

  async function handleImport() {
    if (!importUrl.trim()) return;
    setImportLoading(true);
    setError(null);
    try {
      const data = await loadLeagueFromUrl(importUrl.trim());
      releaseUploadUrl();
      setUploadedFileName(null);
      setImportedTeams(data);
      setActiveUrl(importUrl.trim());
      // On phones the import panel sits below the team grid, so bring the
      // freshly imported teams back into view.
      requestAnimationFrame(() => document.getElementById('team-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } catch (err) {
      if (err instanceof BsfNativeSaveImportError && err.nativeSave !== undefined) {
        const routed = await routeNativeSave(err.nativeSave);
        if (routed) return; // reloading into the loaded save
      }
      setError(err instanceof BsfNativeSaveImportError ? err.message : 'Failed to load league file. Check the URL and try again.');
    } finally {
      setImportLoading(false);
    }
  }

  /** Free the blob: URL behind a previous upload before replacing it. */
  function releaseUploadUrl() {
    if (activeUrl?.startsWith('blob:')) URL.revokeObjectURL(activeUrl);
  }

  // A Football GM export from the player's own computer (.json or .json.gz).
  // Converted here for the team picker; newLeague re-reads it via a blob: URL.
  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyUploadedFile(file, file.name);
  }

  async function applyUploadedFile(file: Blob, fileName: string) {
    setImportLoading(true);
    setError(null);
    try {
      const result = await readUploadedLeagueFile(file);
      if (result.kind === 'native') {
        const routed = await routeNativeSave(result.nativeSave);
        if (!routed) setError('Could not load that BS Football save.');
        return;
      }
      releaseUploadUrl();
      setImportedTeams(result.league);
      setActiveUrl(result.url);
      setImportUrl('');
      setUploadedFileName(fileName);
      // A Football GM league is usually exported to keep playing it, so go
      // straight to the regular season rather than our re-signing window.
      setStartMode('regular');
      requestAnimationFrame(() => document.getElementById('team-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } catch (err) {
      setError(err instanceof LeagueFileUploadError ? err.message : 'Could not read that file. Export your league again from Football GM and try once more.');
    } finally {
      setImportLoading(false);
    }
  }

  function handleClearImport() {
    releaseUploadUrl();
    setImportedTeams(null);
    setActiveUrl(null);
    setImportUrl('');
    setUploadedFileName(null);
  }

  // Imported teams if a file is loaded, else the real 2026 teams or the fictional league
  const displayTeams: { city: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string; logoUrl?: string; record?: string }[] = importedTeams
    ? importedTeams.teams.map(t => ({ city: t.city, name: t.name, abbreviation: t.abbreviation, primaryColor: t.primaryColor, secondaryColor: t.secondaryColor ?? '#FFFFFF', logoUrl: t.logoUrl }))
    : playingReal ? realTeams : LEAGUE_TEAMS;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-8">
      {/* Account strip — lets guests sign up or sign in before picking a team
          (players asked where to log in from the landing page). */}
      <div className="w-full max-w-5xl mx-auto flex justify-end mb-2 px-1">
        {user ? (
          <span className="text-sm text-[var(--text-sec)]">
            Signed in as{' '}
            <span className="font-semibold text-[var(--text)]">
              {(user.user_metadata?.display_name as string | undefined) ?? user.email?.split('@')[0] ?? 'GM'}
            </span>
          </span>
        ) : authLoading ? (
          <span className="h-10" aria-hidden />
        ) : (
          <div className="flex items-center gap-2">
            <Link
              href={loginHref('home')}
              className="inline-flex items-center h-10 px-4 rounded-lg text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
            >
              Sign In
            </Link>
            <Link
              href={loginHref('home', { mode: 'signup' })}
              className="inline-flex items-center h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition-colors"
            >
              Sign Up Free
            </Link>
          </div>
        )}
      </div>
      {/* First-visit hero — orients cold traffic (ChatGPT/Google) and drives
          straight to team selection. Only the TeamPicker renders this, so it is
          shown to new/guest visitors; returning players with a save land in the
          Dashboard instead and never see it. */}
      {!arrivedToPick && (
        <div className="w-full max-w-3xl mx-auto text-center mb-10">
          <div className="text-base font-black tracking-tight mb-4">
            <span className="text-blue-600">BS</span> Football
          </div>
          {/* h2, not h1: the page's single h1 is the server-rendered one in
              HomeIntro, which crawlers see (this hero is client-only). */}
          <h2 className="text-3xl sm:text-5xl font-black tracking-tight leading-[1.05] mb-4">
            You&apos;re the GM. Build a dynasty.
          </h2>
          <p className="text-[var(--text-sec)] text-base sm:text-lg max-w-2xl mx-auto mb-6">
            Draft rookies, scout hidden talent, manage a real salary cap, make trades, and sim
            season after season. Free, in your browser &mdash; no download, no account needed to start.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mb-6">
            <button
              onClick={() => document.getElementById('team-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-base
                         px-7 py-3.5 rounded-xl shadow-lg shadow-blue-600/25 transition-colors"
            >
              Pick your team &mdash; play free <span aria-hidden>&rarr;</span>
            </button>
            {savedGame && (
              <button
                onClick={handleResume}
                disabled={resumeLoading}
                className="inline-flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] hover:border-blue-400
                           text-[var(--text)] font-semibold text-sm px-5 py-3.5 rounded-xl transition-colors disabled:opacity-60"
              >
                Continue your league <span aria-hidden>&rarr;</span>
              </button>
            )}
          </div>
          <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-sm font-semibold text-[var(--text-sec)] mb-7">
            <span>Deep scouting &amp; the draft</span><span aria-hidden className="opacity-40">&middot;</span>
            <span>A real salary cap</span><span aria-hidden className="opacity-40">&middot;</span>
            <span>Trades &amp; free agency</span><span aria-hidden className="opacity-40">&middot;</span>
            <span>Multi-season dynasties</span>
          </div>
          <div className="max-w-2xl mx-auto rounded-xl overflow-hidden border border-[var(--border)] shadow-xl">
            <HeroVideo />
          </div>
          <p className="mt-4 text-xs text-[var(--text-sec)]">
            Play free as a guest.{' '}
            {user ? 'Your account saves your franchise across devices.' : (
              <><Link href={loginHref('home', { mode: 'signup' })} className="font-semibold text-blue-600 underline underline-offset-2">Create a free account</Link> to save your franchise across devices.</>
            )}
          </p>
        </div>
      )}

      {/* Native-save URL-import notice (§1.3) */}
      {importNotice && (
        <div className="mb-6 max-w-2xl w-full rounded-xl border border-blue-400/40 bg-blue-50 dark:bg-blue-950/40 px-4 py-3 flex items-start gap-3">
          <span className="text-lg leading-none">💾</span>
          <p className="flex-1 text-sm text-blue-900 dark:text-blue-200">{importNotice}</p>
          <button
            onClick={() => setImportNotice(null)}
            className="text-blue-700/60 dark:text-blue-300/60 hover:text-blue-900 dark:hover:text-blue-100 text-sm shrink-0"
            title="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Cloud save available from another device / account */}
      {cloudRestore && (
        <div className="mb-6 max-w-2xl w-full rounded-xl border border-blue-400/40 bg-blue-50 dark:bg-blue-950/40 px-4 py-3 flex items-start gap-3">
          <span className="text-lg leading-none">☁️</span>
          <div className="flex-1 text-sm text-blue-900 dark:text-blue-200">
            {cloudRestore.fromOtherDevice
              ? 'A newer save from another device is available on your account.'
              : 'A newer cloud save is available on your account.'}
            {cloudRestore.updatedAt && (
              <span className="text-blue-700/70 dark:text-blue-300/70"> (updated {new Date(cloudRestore.updatedAt).toLocaleString()})</span>
            )}
          </div>
          <Button size="sm" onClick={handleCloudRestore} disabled={cloudRestoring}>
            {cloudRestoring ? 'Loading…' : 'Load it'}
          </Button>
          <button
            onClick={() => setCloudRestore(null)}
            className="text-blue-700/60 dark:text-blue-300/60 hover:text-blue-900 dark:hover:text-blue-100 text-sm shrink-0"
            title="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Migration toast */}
      {migrated && (
        <div className="mb-4 max-w-md w-full">
          <div className="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/30 text-green-700 text-sm">
            <span>Save data migrated to new storage system</span>
            <button onClick={() => setMigrated(false)} className="ml-auto text-green-600 hover:text-green-800 font-bold">&times;</button>
          </div>
        </div>
      )}

      {/* Resume saved game */}
      {savedGame && (
        <div className="mb-6 max-w-md w-full">
          <button
            onClick={handleResume}
            disabled={resumeLoading}
            className="w-full flex items-center justify-between p-4 rounded-xl border-2 border-blue-500 bg-blue-500/5
                       hover:bg-blue-500/10 hover:shadow-lg hover:shadow-blue-500/10 transition-all group"
          >
            <div className="flex items-center gap-3 text-left">
              <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center text-lg font-black shrink-0">
                {savedGame.teamAbbr.slice(0, 2)}
              </div>
              <div>
                <div className="text-sm font-bold text-blue-600">Continue League</div>
                <div className="text-xs text-[var(--text-sec)]">
                  {savedGame.teamAbbr} · Season {savedGame.season} · {savedGame.wins}-{savedGame.losses} · {savedGame.phase}
                </div>
              </div>
            </div>
            <div className="text-blue-600 text-xl group-hover:translate-x-1 transition-transform">→</div>
          </button>
          <div className="text-center mt-2">
            <span className="text-xs text-[var(--text-sec)]">or start a new league below</span>
          </div>
        </div>
      )}

      {/* Import League File Section — phones: below the team grid, so the first
          thing after the hero is the choice a new GM actually has to make. */}
      <div id="league-import" className="order-2 sm:order-none mt-4 sm:mt-0 mb-6 max-w-4xl w-full scroll-mt-6">
        <button
          onClick={() => setShowImport(!showImport)}
          className="flex items-center gap-2 text-sm text-[var(--text-sec)] hover:text-blue-600 transition-colors mx-auto"
        >
          <svg className={`w-3 h-3 transition-transform ${showImport ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          Import League File
        </button>
        {showImport && (
          <div className="mt-3 p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] max-w-xl mx-auto">
            <p className="text-sm font-medium mb-1">Play your Football GM league here</p>
            <p className="text-xs text-[var(--text-sec)] mb-3">
              In Football GM, open Tools &rarr; Export League and download the file, then upload it here.
              Your teams, players, contracts and depth charts come with it. Nothing to install.
            </p>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <Button size="sm" onClick={() => uploadInputRef.current?.click()} disabled={importLoading}>
                {importLoading ? 'Reading file...' : 'Upload Football GM league'}
              </Button>
              <span className="text-[11px] text-[var(--text-sec)]">.json or .json.gz</span>
              <input
                ref={uploadInputRef}
                type="file"
                accept=".json,.gz,application/json,application/gzip"
                className="hidden"
                onChange={handleUploadFile}
              />
            </div>
            <p className="text-xs text-[var(--text-sec)] mb-2">
              Or paste a URL to a league file (JSON format).
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="https://example.com/league-file.json"
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface-2)] outline-none focus:border-blue-500"
                onKeyDown={(e) => e.key === 'Enter' && handleImport()}
              />
              <Button size="sm" onClick={handleImport} disabled={importLoading || !importUrl.trim()}>
                {importLoading ? 'Loading...' : 'Load'}
              </Button>
            </div>
            {importedTeams && (
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs text-green-600 font-medium">
                  ✓ Loaded {uploadedFileName ? `${uploadedFileName}: ` : ''}{importedTeams.teams.length} teams, {importedTeams.players.length} players
                </span>
                <button onClick={handleClearImport} className="text-xs text-[var(--text-sec)] hover:text-red-500">
                  Clear & Use Default
                </button>
              </div>
            )}
            {error && <p className="sm:hidden mt-3 text-xs text-red-600">{error}</p>}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-6 px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-3 text-[var(--text-sec)]">
          <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
          Loading league data...
        </div>
      ) : (
        <>
        {/* Start Mode toggle — only relevant when importing real-roster league */}
        {activeUrl && (
          <div className="w-full max-w-md mb-4 flex items-center gap-2">
            <span className="text-xs font-medium text-[var(--text-sec)] mr-2">Start in:</span>
            <button
              onClick={() => setStartMode('offseason')}
              className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
                startMode === 'offseason'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-[var(--surface)] text-[var(--text-sec)] border-[var(--border)] hover:border-blue-400'
              }`}
            >
              Offseason
              <div className="text-[10px] font-normal opacity-80">Re-sign → Draft → FA</div>
            </button>
            <button
              onClick={() => setStartMode('regular')}
              className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
                startMode === 'regular'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-[var(--surface)] text-[var(--text-sec)] border-[var(--border)] hover:border-blue-400'
              }`}
            >
              Regular Season
              <div className="text-[10px] font-normal opacity-80">
                {importedTeams?.realSeason
                  ? `Real season, Week ${importedTeams.realSeason.currentWeek}`
                  : 'Skip to Week 1'}
              </div>
            </button>
          </div>
        )}

        {mockParam && mockUnavailable && (
          <p className="w-full max-w-4xl mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900">
            We couldn&apos;t carry this mock into the game (the draft board has changed since), so picking a team
            starts a normal league. Run the mock again to start at the draft with your picks.
          </p>
        )}
        {mockPlan && preselectedTeam && activeUrl && (() => {
          const mockTeam = importedTeams?.teams.find(t => t.abbreviation === preselectedTeam);
          if (!mockTeam) return null;
          return (
            <div className="w-full max-w-4xl mb-4 rounded-xl border-2 border-blue-500 bg-blue-50 p-4 text-left">
              <div className="text-sm font-bold text-gray-900">
                Start at the {mockPlan.draftYear} draft as the {mockTeam.city} {mockTeam.name}
              </div>
              <p className="text-xs text-gray-700 mt-1 mb-3 max-w-2xl">
                Your mock picks are already made and the draft runs in your mock&apos;s order. To get there, the rest of
                the {mockPlan.draftYear - 1} season, the playoffs, re-signing and free agency are simmed, with the AI
                running every team, yours included. Then you take over.
              </p>
              <Button onClick={() => handlePick(mockTeam.abbreviation, false, mockPlan)} disabled={loading}>
                {mockProgress ?? `Start at the ${mockPlan.draftYear} draft →`}
              </Button>
            </div>
          );
        })()}

        {/* League choice — only when no league file is loaded. */}
        {!activeUrl && !mockParam && realTeams.length > 0 && (
          <div className="w-full max-w-4xl mb-4 grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Which league to play">
            {([
              { key: 'real', title: 'Real 2026 NFL season', sub: 'Real rosters and records. Pick up the season where it is right now.' },
              { key: 'fictional', title: 'Fictional league', sub: 'Made-up teams and players. A fresh season from Week 1.' },
            ] as const).map(opt => (
              <button
                key={opt.key}
                role="radio"
                aria-checked={leagueChoice === opt.key}
                onClick={() => setLeagueChoice(opt.key)}
                className={`p-4 rounded-xl border-2 text-left transition-all ${
                  leagueChoice === opt.key
                    ? 'border-blue-600 bg-blue-50 shadow-md shadow-blue-600/10'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-blue-400'
                }`}
              >
                <div className={`text-base font-bold ${leagueChoice === opt.key ? 'text-blue-700' : ''}`}>{opt.title}</div>
                <div className="text-xs text-[var(--text-sec)] mt-0.5">{opt.sub}</div>
              </button>
            ))}
          </div>
        )}

        <input
          id="team-picker"
          type="text"
          placeholder="Search teams..."
          value={teamSearch}
          onChange={e => setTeamSearch(e.target.value)}
          className="w-full max-w-md mb-4 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm scroll-mt-24"
        />
        {/* Spectator card — observe-only league with no user team. */}
        <button
          onClick={() => {
            const firstAbbr = ([...displayTeams].sort((a, b) => a.city.localeCompare(b.city))[0])?.abbreviation;
            if (firstAbbr) handlePick(firstAbbr, true);
          }}
          className="order-1 sm:order-none w-full max-w-4xl mt-3 sm:mt-0 sm:mb-3 group flex items-center gap-3 p-3 rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--surface)]
                     hover:border-blue-500 hover:shadow-lg hover:shadow-blue-500/10 transition-all text-left"
        >
          <div className="w-12 h-12 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-2xl shrink-0">
            👁️
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Spectator (no team)</div>
            <div className="text-xs text-[var(--text-sec)]">Watch all 32 AI-controlled teams play out the season. No managing.</div>
          </div>
          <div className="text-blue-600 text-xl group-hover:translate-x-1 transition-transform shrink-0">→</div>
        </button>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-w-4xl">
          {[...displayTeams]
            .filter(t =>
              !teamSearch ||
              t.city.toLowerCase().includes(teamSearch.toLowerCase()) ||
              t.name.toLowerCase().includes(teamSearch.toLowerCase()) ||
              t.abbreviation.toLowerCase().includes(teamSearch.toLowerCase())
            )
            .sort((a, b) => Number(b.abbreviation === preselectedTeam) - Number(a.abbreviation === preselectedTeam) || a.city.localeCompare(b.city)).map(team => (
            <button
              key={team.abbreviation}
              onClick={() => pickTeam(team.abbreviation)}
              className={`group flex items-center gap-3 p-3 rounded-xl border bg-[var(--surface)]
                         hover:border-blue-500 hover:shadow-lg hover:shadow-blue-500/10 transition-all text-left
                         ${team.abbreviation === preselectedTeam ? 'border-blue-500 ring-2 ring-blue-500' : 'border-[var(--border)]'}`}
            >
              <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} logoUrl={team.logoUrl} size="lg" />
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{team.city}</div>
                <div className="text-xs text-[var(--text-sec)] truncate">{team.name}{team.record ? ` · ${team.record}` : ''}</div>
                {team.abbreviation === preselectedTeam && (
                  <div className="text-xs font-semibold text-blue-600 truncate">
                    {mockPlan ? `Starts at the ${mockPlan.draftYear} draft` : 'Your mock draft team'}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
        </>
      )}
    </div>
  );
}

/* ─── Team Spotlight Section ─── */

/** How long the dashboard waits on an unfinished AI Spotlight before showing the template instead. */
const AI_WAIT_MS = 15000;

function TeamSpotlightSection({
  team, roster, allTeams, allPlayers, season, week, ctx, onPlayerClick,
}: {
  team: import('@/types').Team;
  roster: import('@/types').Player[];
  allTeams: import('@/types').Team[];
  allPlayers: import('@/types').Player[];
  season: number;
  week: number;
  ctx?: SpotlightContext;
  onPlayerClick: (id: string) => void;
}) {
  const { leagueSettings, newsItems, draftResults, playoffBracket, playoffSeeds, champions, players: allPlayersFromStore, schedule, seasonHistory } = useGameStore();
  const aiCommentary = useAiCommentary();

  // Filter news to this season's re-injury items so the spotlight can surface
  // front-office blowback without pulling in the full feed each render.
  const recentReInjuryNews = React.useMemo(
    () => newsItems.filter(n =>
      n.type === 'injury' &&
      n.season === season &&
      n.teamId === team.id &&
      n.headline.includes('re-injured playing through')
    ).slice(-5),
    [newsItems, season, team.id],
  );

  // Real numbers + league ranks for the video show's on-screen graphics.
  const showStats = React.useMemo(
    () => computeShowStatLine(team, allTeams, allPlayers),
    [team, allTeams, allPlayers],
  );
  // The show opens on a breakdown of the team's last game (box score,
  // scoring flow, standouts, what's next).
  const showGame = React.useMemo(
    () => buildGameTopics({ team, teams: allTeams, players: allPlayers, schedule, season, playoffBracket }),
    [team, allTeams, allPlayers, schedule, season, playoffBracket],
  );

  const templateTopics = React.useMemo(
    () => generateTeamSpotlight(team, roster, allTeams, allPlayers, season, week, { ...(ctx ?? {}), newsItems: recentReInjuryNews, seasonHistory, gmNews: newsItems }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team, roster, allTeams, allPlayers, season, week, ctx?.phase, ctx?.faDay, ctx?.draftResults?.length, ctx?.playoffBracket, ctx?.playoffBracket?.filter(m => m.winnerId).length, recentReInjuryNews.length],
  );

  // Subscribe to the shared AI spotlight cache (usually pre-fetched at sim time by useAiSpotlightPrefetch)
  const [aiState, setAiState] = useState(getAiSpotlightState);
  React.useEffect(() => {
    return subscribeAiSpotlight(() => setAiState(getAiSpotlightState()));
  }, []);

  // Detect current narrative moment
  const currentNarrative = React.useMemo(() => {
    const phase = ctx?.phase ?? 'regular';
    const tradeDeadlineWeek = leagueSettings?.tradeDeadlineWeek ?? 12;
    return detectNarrativeMoment(phase, week, tradeDeadlineWeek, playoffBracket, team.id, playoffSeeds);
  }, [ctx?.phase, week, leagueSettings?.tradeDeadlineWeek, playoffBracket, team.id]);
  // At the deadline the episode is about needs and targets; the last game
  // shrinks to one quick topic.
  const showGameForMoment = React.useMemo(() => gameTopicsForMoment(showGame, currentNarrative), [showGame, currentNarrative]);

  // 5/22 stale-opponent fix (Marcus Cole / Tony Blaze hallucinating PHI when
  // next opponent was actually NE). Compute three pieces of bracket state
  // here at the render site — this is the only layer that knows whether the
  // bracket transition has stabilized for the user's team:
  //   nextOpponentId : the team the user plays next (or null when eliminated
  //                    / champion / no next matchup yet committed)
  //   playoffsEliminated : user lost a playoff game
  //   playoffsBracketReady : safe to render spotlight — either user is out
  //                          of the tournament (eliminated / SB done) or the
  //                          next matchup has both teams populated. Mid-
  //                          transition (user won round N but round N+1
  //                          matchup not yet populated) returns false so
  //                          we render a placeholder rather than fire a
  //                          fetch with stale prompt context.
  const playoffsState = React.useMemo(
    () => userPlayoffState(ctx?.phase ?? 'regular', playoffBracket, team.id),
    [ctx?.phase, playoffBracket, team.id],
  );

  // If AI is enabled and this is a special narrative moment, trigger AI fetch.
  // Regular weeks use templates only. fetchAiSpotlight handles cache key comparison internally.
  // During playoffs, skip the fetch entirely while the bracket transition is
  // still unstable — otherwise the prompt would reach the AI with stale
  // round-1 opponent data and no next-matchup data, and the AI would
  // confidently name the just-defeated opponent (5/22 bug).
  React.useEffect(() => {
    if (!aiCommentary || currentNarrative === 'weekly') return;
    const phase = ctx?.phase ?? 'regular';
    if (phase === 'playoffs' && !playoffsState.bracketReady) return;
    fetchAiSpotlight({
      team, roster, allTeams, allPlayers, season, week, phase, narrative: currentNarrative,
      newsItems, draftResults, playoffBracket, playoffSeeds, champions, seasonHistory,
      tradeDeadlineWeek: leagueSettings?.tradeDeadlineWeek ?? 12,
      nextOpponentId: phase === 'playoffs'
        ? (playoffsState.eliminated || playoffsState.championshipDone
            ? null
            : playoffsState.nextOpponentId)
        : undefined,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiCommentary, currentNarrative, team, season, week, ctx?.phase, playoffsState.bracketReady, playoffsState.nextOpponentId]);

  // AI moments (Premium, non-weekly): show the AI Spotlight, never a template
  // that the AI then replaces mid-read. While it's still being written we show
  // a short placeholder; if it fails or takes longer than AI_WAIT_MS we fall
  // back to the template and stay on it for that moment, even if the AI
  // finishes later. Regular weeks (and Free) are template-only, as before.
  const aiMoment = aiCommentary && currentNarrative !== 'weekly';
  const momentKey = aiSpotlightCacheKey({
    team, season, week, phase: ctx?.phase ?? 'regular', narrative: currentNarrative, playoffBracket,
    nextOpponentId: (ctx?.phase ?? 'regular') === 'playoffs'
      ? (playoffsState.eliminated || playoffsState.championshipDone ? null : playoffsState.nextOpponentId)
      : undefined,
  });
  const [fellBackKey, setFellBackKey] = React.useState<string | null>(null);
  // Only trust the cache when it holds THIS moment (a previous moment's topics
  // can sit there for a frame before the new fetch starts).
  const cacheIsCurrent = aiState.key === momentKey;
  const hasAiTopics = cacheIsCurrent && !!aiState.topics && aiState.topics.length > 0;
  // fetchAiSpotlight clears the key on failure, so "not current and not loading" = failed or not started.
  const aiFailed = !hasAiTopics && (cacheIsCurrent ? aiState.error && !aiState.streaming : !aiState.loading && aiState.error);
  const source: 'template' | 'ai' | 'waiting' =
    !aiMoment || fellBackKey === momentKey ? 'template'
      : hasAiTopics ? 'ai'
        : aiFailed ? 'template'
          : 'waiting';
  React.useEffect(() => {
    if (source !== 'waiting') return;
    const t = setTimeout(() => setFellBackKey(momentKey), AI_WAIT_MS);
    return () => clearTimeout(t);
  }, [source, momentKey]);
  const aiLoading = source === 'waiting';
  const topics = source === 'ai' ? aiState.topics! : templateTopics;

  // The show/podcast is built from the full topic list, so hold it until the
  // AI stream has finished (template mode: ready right away).
  const podcastReady = source === 'template' || (source === 'ai' && !aiState.streaming);

  // Accordion state — first topic expanded by default
  const [expandedTopics, setExpandedTopics] = useState<Set<number>>(new Set([0]));
  const toggleTopic = (idx: number) => {
    setExpandedTopics(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  // During the playoff bracket-transition window (user won round N, round
  // N+1 matchup not yet populated), suppress the AI-generated spotlight to
  // prevent the 5/22 stale-opponent regression. AI topics generated for the
  // prior round still live in cache.topics until cache key advances; render
  // a transition placeholder instead.
  const phase = ctx?.phase ?? 'regular';
  // Stable identity so the show's request (and its cache key) only changes with the moment.
  const showMoment = React.useMemo(() => ({ phase, narrative: currentNarrative }), [phase, currentNarrative]);
  if (phase === 'playoffs' && !playoffsState.bracketReady) {
    return (
      <div className="mt-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <span className="flex items-center gap-2"><span>🏆</span> Playoff Spotlight</span>
            </CardTitle>
          </CardHeader>
          <div className="px-4 pb-4">
            <p className="text-sm text-[var(--text-sec)]">
              Awaiting next-round matchup. Spotlight will update once the bracket advances.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  // During playoffs (or other non-regular phases), show a fallback instead of unmounting
  if (topics.length === 0 && !aiLoading) {
    if (phase === 'playoffs') {
      return (
        <div className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <span className="flex items-center gap-2"><span>🏆</span> Playoff Spotlight</span>
              </CardTitle>
            </CardHeader>
            <div className="px-4 pb-4">
              <p className="text-sm text-[var(--text-sec)]">
                The playoffs are underway! Spotlight updates will appear as matchups are decided.
              </p>
            </div>
          </Card>
        </div>
      );
    }
    return null;
  }

  if (aiLoading) {
    return (
      <div className="mt-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <span className="flex items-center gap-2"><span>🎬</span> Team Spotlight</span>
            </CardTitle>
          </CardHeader>
          <div className="px-4 pb-8 pt-2 text-center">
            <div className="text-2xl mb-2 animate-pulse">🎙️</div>
            <p className="text-sm text-[var(--text-sec)]">{COMMENTATORS.stats.name} &amp; {COMMENTATORS.hottake.name} are writing this week&apos;s Spotlight…</p>
          </div>
        </Card>
      </div>
    );
  }

  const getTopicBadge = (headline: string): { label: string; color: string } | null => {
    if (headline.includes('Trade')) return { label: 'Trade', color: 'bg-orange-100 text-orange-700 border-orange-200' };
    if (headline.includes('Draft')) return { label: 'Draft', color: 'bg-blue-100 text-blue-700 border-blue-200' };
    if (headline.includes('Playoff')) return { label: 'Playoffs', color: 'bg-purple-100 text-purple-700 border-purple-200' };
    if (headline.includes('QB')) return { label: 'QB Watch', color: 'bg-red-100 text-red-700 border-red-200' };
    if (headline.includes('Free Agenc') || headline.includes('Free Agent')) return { label: 'Free Agency', color: 'bg-green-100 text-green-700 border-green-200' };
    if (headline.includes('Cap')) return { label: 'Cap', color: 'bg-yellow-100 text-yellow-700 border-yellow-200' };
    if (headline.includes('Overview') || headline.includes('State of')) return { label: 'Overview', color: 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]' };
    return null;
  };

  return (
    <div className="mt-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0">
              <CardTitle>
                <span className="flex items-center gap-2"><span>🎬</span> Team Spotlight</span>
              </CardTitle>
              <p className="text-xs text-[var(--text-sec)] mt-0.5">
                with {COMMENTATORS.stats.name} {COMMENTATORS.stats.avatar} & {COMMENTATORS.hottake.name} {COMMENTATORS.hottake.avatar}
                {source === 'ai' && (
                  <span className="ml-2 text-purple-500 font-medium">AI</span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:gap-3 sm:pt-0.5">
              {topics.length > 1 && (
                <button
                  onClick={() => {
                    if (expandedTopics.size === topics.length) setExpandedTopics(new Set([0]));
                    else setExpandedTopics(new Set(topics.map((_, i) => i)));
                  }}
                  className="text-xs text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
                >
                  {expandedTopics.size === topics.length ? 'Collapse All' : 'Expand All'}
                </button>
              )}
              {topics.length > 0 && podcastReady && (
                <SpotlightAudioPlayer
                  topics={topics}
                  teamName={`${team.city} ${team.name}`}
                />
              )}
            </div>
          </div>
        </CardHeader>
        <div className="px-4 pb-4">
          {/* The show is the front door: everyone lands here from the popup;
              Premium plays the episode, Free gets the studio open + upgrade,
              and the written recap is right below. */}
          {topics.length > 0 && (
            <div className="mb-4">
              <SpotlightShowPlayer
                topics={topics}
                game={showGameForMoment}
                teamName={`${team.city} ${team.name}`}
                stats={showStats}
                team={team}
                teams={allTeams}
                players={allPlayers}
                schedule={schedule}
                season={season}
                poster={{ episodeLabel: episodeLabelFor(currentNarrative, phase, week), ready: podcastReady }}
                moment={showMoment}
              />
            </div>
          )}
          <div className="space-y-2">
            {topics.map((topic, topicIdx) => {
              const isExpanded = expandedTopics.has(topicIdx);
              const badge = getTopicBadge(topic.headline);
              return (
                <div key={topicIdx} className="border border-[var(--border)] rounded-lg overflow-hidden">
                  <button
                    onClick={() => toggleTopic(topicIdx)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    <span className="text-base shrink-0">{topic.icon}</span>
                    {badge && (
                      <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border shrink-0 ${badge.color}`}>
                        {badge.label}
                      </span>
                    )}
                    <h4 className="text-sm font-bold flex-1 truncate">{topic.headline}</h4>
                    <svg
                      className={`w-4 h-4 shrink-0 text-[var(--text-sec)] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  {isExpanded && (
                    <div className="px-3 pb-3 space-y-2.5">
                      {topic.exchanges.map((exchange, exIdx) => (
                        <DebateBubble
                          key={exIdx}
                          exchange={exchange}
                          onPlayerClick={onPlayerClick}
                          playerIds={topic.playerIds}
                          players={allPlayers}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <SpotlightCallIn episode={topics} />
        </div>
      </Card>
    </div>
  );
}

function DraftCapitalCard({ team, season, phase, teams }: { team: { draftPicks: { id: string; year: number; round: number; originalTeamId: string; ownerTeamId: string; playerId?: string }[] }; season: number; phase: string; teams: { id: string; abbreviation: string }[] }) {
  const [showFuture, setShowFuture] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Ground-truth the draft year from the actual pick data rather than the
  // season counter. In BS Mode offseason-start the `season` value can already
  // be the next year before the draft runs, which made the card show
  // season+1 (e.g. "2028 Draft" during a 2027 season). The earliest unplayed
  // pick year is always the real "on the clock" draft, in every start mode.
  const unplayedPickYears = team.draftPicks.filter(pk => !pk.playerId).map(pk => pk.year);
  const nextDraftYear = unplayedPickYears.length > 0
    ? Math.min(...unplayedPickYears)
    : (phase === 'draft' ? season : season + 1);
  const currentPicks = team.draftPicks
    .filter(pk => pk.year === nextDraftYear && !pk.playerId)
    .sort((a, b) => a.round - b.round);
  const futurePicks = team.draftPicks
    .filter(pk => pk.year > nextDraftYear && !pk.playerId)
    .sort((a, b) => a.year - b.year || a.round - b.round);

  if (currentPicks.length === 0 && futurePicks.length === 0) return null;

  const pickLabel = (pk: typeof currentPicks[0]) => {
    const orig = teams.find(t => t.id === pk.originalTeamId);
    const isOwn = pk.originalTeamId === pk.ownerTeamId;
    return `Rd ${pk.round}${isOwn ? '' : ` (via ${orig?.abbreviation ?? '?'})`}`;
  };

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="w-full flex items-center justify-between px-4 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-sec)] hover:bg-[var(--surface-2)]"
      >
        <span>
          <span className="font-semibold text-[var(--text)]">Draft Capital</span>
          {' · '}{currentPicks.length} pick{currentPicks.length === 1 ? '' : 's'} in {nextDraftYear}
          {futurePicks.length > 0 ? ` · ${futurePicks.length} future` : ''}
        </span>
        <span>Show ▸</span>
      </button>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Draft Capital</CardTitle>
        <span className="flex items-center gap-3 text-xs text-[var(--text-sec)]">
          {nextDraftYear} Draft
          <button onClick={() => setExpanded(false)} className="text-blue-600 hover:underline">Hide</button>
        </span>
      </CardHeader>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {currentPicks.map(pk => (
          <span key={pk.id} className="px-2 py-1 text-xs font-medium rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
            {pickLabel(pk)}
          </span>
        ))}
        {currentPicks.length === 0 && <span className="text-xs text-[var(--text-sec)]">No picks in {nextDraftYear}</span>}
      </div>
      {futurePicks.length > 0 && (
        <>
          <button
            onClick={() => setShowFuture(!showFuture)}
            className="text-xs text-blue-600 hover:underline"
          >
            {showFuture ? 'Hide future picks' : `View all (${futurePicks.length} future picks)`}
          </button>
          {showFuture && (
            <div className="mt-2 space-y-1.5">
              {Array.from(new Set(futurePicks.map(pk => pk.year))).map(year => (
                <div key={year}>
                  <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase">{year}</div>
                  <div className="flex flex-wrap gap-1">
                    {futurePicks.filter(pk => pk.year === year).map(pk => (
                      <span key={pk.id} className="px-2 py-0.5 text-[10px] font-medium rounded bg-[var(--surface-2)] text-[var(--text-sec)]">
                        {pickLabel(pk)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function Dashboard() {
  const { teams, userTeamId, players, schedule, week, season, phase, draftOrder, startNewSeason, playoffBracket, playoffSeeds, champions, finalsMvpPlayerId, draftResults, freeAgents, faDay, newsItems, achievements, leagueSettings, rivalries } = useGameStore();
  const isSpectator = useIsSpectator();
  const { isFoundingMember } = useSubscription();
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [viewTeamId, setViewTeamId] = useState<string | null>(null);
  const router = useRouter();
  // Draft-stuck fix (football-draft-stuck): when the player lands on the home
  // dashboard with the draft finished (phase 'draft', draftOrder empty), show a
  // can't-miss banner to start the new season — the TopBar buttons are cramped
  // on small iPhones. Shares the disable+spinner pattern with the other CTAs.
  const [isStartingSeason, setIsStartingSeason] = useState(false);
  // Achievement tile whose description is shown under the row (tap to toggle).
  // Hover-only tooltips are invisible on touch screens and Chromebooks.
  const [selectedAchievementId, setSelectedAchievementId] = useState<string | null>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);
  const userTeam = teams.find(t => t.id === userTeamId)!;
  const roster = players.filter(p => p.teamId === userTeamId);

  // Listen for spotlight scroll requests (from the Booth's Watch buttons in GameShell or ?spotlight=1 query)
  useEffect(() => {
    function scrollToSpotlight() {
      spotlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    window.addEventListener('scroll-to-spotlight', scrollToSpotlight);

    // Check for ?spotlight=1 query param (navigated from another page)
    const params = new URLSearchParams(window.location.search);
    if (params.get('spotlight') === '1') {
      setTimeout(scrollToSpotlight, 300); // small delay to let page render
      // Clean up the URL
      window.history.replaceState({}, '', '/');
    }

    return () => window.removeEventListener('scroll-to-spotlight', scrollToSpotlight);
  }, []);

  // Conference standings sorted by win pct, then wins
  const conferenceTeams = teams
    .filter(t => t.conference === userTeam.conference)
    .sort((a, b) => {
      const aGp = a.record.wins + a.record.losses;
      const bGp = b.record.wins + b.record.losses;
      const aWp = aGp > 0 ? a.record.wins / aGp : 0;
      const bWp = bGp > 0 ? b.record.wins / bGp : 0;
      if (bWp !== aWp) return bWp - aWp;
      return b.record.wins - a.record.wins;
    });

  // Find the leader (first team)
  const leader = conferenceTeams[0];
  const leaderGp = leader ? leader.record.wins + leader.record.losses : 0;
  const leaderWp = leaderGp > 0 ? leader.record.wins / leaderGp : 0;

  function getGB(t: typeof leader) {
    if (!leader || t.id === leader.id) return '-';
    const gp = t.record.wins + t.record.losses;
    const gb = ((leader.record.wins - t.record.wins) + (t.record.losses - leader.record.losses)) / 2;
    return gb === 0 ? '-' : gb.toFixed(1).replace(/\.0$/, '');
  }

  const capPct = userTeam.totalPayroll / userTeam.salaryCap;
  // A new league opens on an imported record with no stats behind it, so the
  // record can't tell us whether the stat cards have anything to show.
  const hasStats = players.some(p => p.stats.gamesPlayed > 0);
  const userConfIdx = conferenceTeams.findIndex(t => t.id === userTeamId);
  const standingsWindowStart = Math.max(0, Math.min(userConfIdx - 2, conferenceTeams.length - 5));

  function teamAbbr(id: string) {
    return teams.find(t => t.id === id)?.abbreviation ?? '???';
  }

  const ordinal = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };

  // Compute revenue/profit for finances card
  // Revenue model: ~$600M avg revenue, ~$255M cap. Our cap is $300M, so scale accordingly.
  // Revenue sources: national TV (~$350M shared equally), local revenue (~$100-200M),
  // game-day revenue (~$50-80M), merchandise/sponsorships (~$30-50M)
  const gamesPlayed = userTeam.record.wins + userTeam.record.losses;
  const seasonsPlayed = champions.length;
  const nationalTV = 330 + seasonsPlayed * 8; // National TV deal, grows with new contracts
  const localRevenue = 80 + userTeam.record.wins * 3; // Winning drives local ratings/attendance
  const gameDayRevenue = gamesPlayed * (3.5 + userTeam.record.wins * 0.15); // Tickets, concessions, parking
  const merchAndSponsors = 40 + userTeam.record.wins * 1.5; // Merch, naming rights, sponsors
  const totalRevenue = Math.round((nationalTV + localRevenue + gameDayRevenue + merchAndSponsors) * 10) / 10;
  const playerPayroll = Math.round(userTeam.totalPayroll * 10) / 10;
  const coachingPayroll = Math.round((userTeam.coaches ?? []).reduce((s, c) => s + (c.salary ?? 0), 0) * 10) / 10;
  const coachingDeadCap = Math.round((userTeam.deadCap ?? []).filter(d => d.isCoaching).reduce((s, d) => s + d.amount, 0) * 10) / 10;
  const luxuryTax = computeLuxuryTax(userTeam.totalPayroll, userTeam.salaryCap);
  const expenses = Math.round((playerPayroll + coachingPayroll + coachingDeadCap + luxuryTax) * 10) / 10;
  const profit = Math.round((totalRevenue - expenses) * 10) / 10;

  // Recent news (latest 5 items)
  const recentNews = [...newsItems]
    .sort((a, b) => {
      if (b.season !== a.season) return b.season - a.season;
      return b.week - a.week;
    })
    .slice(0, 5);

  return (
    <GameShell>
      <div className="max-w-6xl mx-auto flex flex-col gap-4 sm:block sm:space-y-4">
        <SpectatorBanner />
        {phase === 'draft' && draftOrder.length === 0 && !isSpectator && (
          <div className="order-first sm:order-none rounded-xl border-2 border-green-500 bg-green-500/10 px-4 py-4 sm:px-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-lg font-black text-green-600">🏈 Draft Complete</div>
                <div className="text-sm text-[var(--text-sec)] mt-0.5">
                  Your rookies are in. Start the new season to roll into preseason and roster cuts.
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link href="/draft-recap">
                  <Button variant="secondary" size="md">View Draft Recap</Button>
                </Link>
                <Button
                  size="lg"
                  busy={isStartingSeason}
                  onClick={async () => {
                    if (isStartingSeason) return;
                    setIsStartingSeason(true);
                    try {
                      // Over the 53-man limit? Route through post-draft-cuts
                      // (same as the draft-recap CTA) instead of auto-cutting.
                      const overCap = (userTeam.roster?.length ?? 0) > 53;
                      if (overCap) { router.push('/post-draft-cuts'); return; }
                      await afterPaint();
                      // Outer try/catch + router.push guarantee the user lands
                      // on /roster even if the synchronous rollover throws; the
                      // store-side phase guard makes a double-tap a no-op.
                      try {
                        startNewSeason();
                      } catch (err) {
                        console.error('[dashboard] startNewSeason escaped its own catch:', err);
                      }
                      try { await flushToStorage(); } catch (err) { console.error('[dashboard] flushToStorage failed', err); }
                      router.push('/roster');
                    } finally {
                      setIsStartingSeason(false);
                    }
                  }}
                >
                  Start New Season →
                </Button>
              </div>
            </div>
          </div>
        )}
        {isSpectator ? (
          // Neutral League Overview header for spectator leagues — the user
          // doesn't own a team, so the team-color banner reads as ownership
          // even when actions are gated. Keep it generic.
          <div className="order-first sm:order-none rounded-xl px-4 sm:px-5 py-4 border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-2xl shrink-0">👁️</div>
              <div className="min-w-0">
                <div className="text-lg font-black">League Overview</div>
                <div className="text-xs text-[var(--text-sec)]">
                  Season {season} · Week {week} · Spectator mode — observing all 32 AI teams
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Team header */
          <div
            className="order-first sm:order-none flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 rounded-xl px-4 sm:px-5 py-4"
            // Solid team color: a fade to the second color (often silver or
            // white) looked washed out behind the logo and text.
            style={{ background: 'var(--team-primary)' }}
          >
            <div className="flex items-center gap-3 sm:block shrink-0">
              <TeamLogo abbreviation={userTeam.abbreviation} primaryColor={userTeam.primaryColor} secondaryColor={userTeam.secondaryColor} logoUrl={userTeam.logoUrl} size="xl" />
              {/* On mobile, show team name next to logo */}
              <div className="sm:hidden min-w-0">
                <h2 className="text-xl font-black leading-tight" style={{ color: 'var(--team-text-on-primary)' }}>{userTeam.city}</h2>
                <h2 className="text-xl font-black leading-tight" style={{ color: 'var(--team-text-on-primary)' }}>{userTeam.name}</h2>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="hidden sm:block text-2xl font-black" style={{ color: 'var(--team-text-on-primary)' }}>{userTeam.city} {userTeam.name}</h2>
              <div className="flex items-center gap-2 sm:gap-3 mt-1 flex-wrap">
                <Badge variant={userTeam.record.wins > userTeam.record.losses ? 'green' : userTeam.record.wins < userTeam.record.losses ? 'red' : 'default'} size="md">
                  {formatRecord(userTeam.record)}
                </Badge>
                {phase === 'regular' && (
                  <OwnerMeter
                    wins={userTeam.record.wins}
                    losses={userTeam.record.losses}
                    teamOvr={roster.length > 0 ? Math.round(roster.reduce((s, p) => s + p.ratings.overall, 0) / roster.length) : 60}
                    ownerPersonality={userTeam.ownerPersonality}
                  />
                )}
                <span className="text-xs sm:text-sm whitespace-nowrap" style={{ color: 'var(--team-text-on-primary)', opacity: 0.85 }}>
                  {userTeam.conference} {userTeam.division}
                </span>
                <span className="text-xs sm:text-sm whitespace-nowrap" style={{ color: capPct > 0.95 ? '#fecaca' : 'var(--team-text-on-primary)', opacity: capPct > 0.95 ? 1 : 0.85 }}>
                  ${Math.round(userTeam.totalPayroll)}M / ${userTeam.salaryCap}M
                </span>
                {champions.length > 0 && champions.filter(c => c.teamId === userTeamId).length > 0 && (
                  <span className="text-xs sm:text-sm font-bold whitespace-nowrap" style={{ color: 'var(--team-text-on-primary)' }}>
                    {champions.filter(c => c.teamId === userTeamId).length}× 🏆
                  </span>
                )}
                {isFoundingMember && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/20 text-amber-100 border border-amber-400/30 whitespace-nowrap">
                    ⭐ Founder
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Discord Banner */}
        <DiscordBanner />

        {/* Free-tier ad slot. Hidden for Premium / Founder / Admin users. */}
        <AdSlot size="leaderboard" slotId="2166730387" className="order-last sm:order-none" />

        {/* Approval & Objectives — hidden in spectator mode (no user team to evaluate) */}
        {!isSpectator && userTeam.approval && (
          <Card>
            <div className="flex items-center gap-6 flex-wrap">
              {/* Approval gauges */}
              <div className="flex items-center gap-4">
                <ProgressRing value={userTeam.approval.fanApproval} label="Fan Pulse" />
                <ProgressRing value={userTeam.approval.ownerApproval} label="Owner" />
                {userTeam.approval.warningIssued && (
                  <span className="text-xs font-bold text-red-600 bg-red-50 px-2 py-1 rounded animate-pulse">🔥 Hot Seat</span>
                )}
              </div>
              {/* Objectives + (optionally) season outcome. The outcome replaces
                  the objectives slot when the season is over, since season-
                  specific objectives become noise at that point and the user
                  wants a clear "what just happened" signal next to the gauges. */}
              {(() => {
                const userMatchups = (playoffBracket ?? [])
                  .filter(m => m.homeTeamId === userTeamId || m.awayTeamId === userTeamId)
                  .sort((a, b) => b.round - a.round);
                const latest = userMatchups[0];
                const isChampion = (champions ?? []).some(c => c.season === season && c.teamId === userTeamId);
                const playoffTeamIds = playoffSeeds ? new Set([...(playoffSeeds.AC ?? []), ...(playoffSeeds.NC ?? [])]) : new Set();
                const madePlayoffs = playoffTeamIds.has(userTeamId);

                const ROUND_LABELS = ['', 'Wild Card', 'Divisional', 'Conference Championship', 'Championship'];
                let headline: string | null = null;
                let subline: string | null = null;
                let tone: 'win' | 'lose' | 'neutral' = 'neutral';

                if (isChampion) {
                  headline = '🏆 Champions!';
                  subline = `You won the ${season} championship.`;
                  tone = 'win';
                } else if (latest && latest.winnerId && latest.winnerId !== userTeamId) {
                  const userIsHome = latest.homeTeamId === userTeamId;
                  const oppId = userIsHome ? latest.awayTeamId : latest.homeTeamId;
                  const opp = teams.find(t => t.id === oppId);
                  const userScore = userIsHome ? latest.homeScore : latest.awayScore;
                  const oppScore = userIsHome ? latest.awayScore : latest.homeScore;
                  headline = `Eliminated — ${ROUND_LABELS[latest.round] ?? `Round ${latest.round}`}`;
                  subline = opp && userScore !== undefined && oppScore !== undefined
                    ? `Lost to ${opp.abbreviation} ${oppScore}–${userScore}. Focus shifts to the offseason.`
                    : 'Season over. Focus shifts to the offseason.';
                  tone = 'lose';
                } else if (phase === 'playoffs' && !madePlayoffs) {
                  headline = 'Missed the Playoffs';
                  subline = `${userTeam.record.wins}-${userTeam.record.losses} wasn't enough this year.`;
                  tone = 'lose';
                }

                if (headline) {
                  const toneClasses = tone === 'win'
                    ? 'bg-green-50 border-green-300 text-green-800'
                    : tone === 'lose'
                    ? 'bg-red-50 border-red-300 text-red-800'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]';
                  return (
                    <div className={`flex-1 min-w-0 rounded-lg border px-4 py-3 ${toneClasses}`}>
                      <div className="font-black text-sm">{headline}</div>
                      <div className="text-xs mt-1 opacity-90 leading-snug">{subline}</div>
                    </div>
                  );
                }

                const seasonObjectives = userTeam.approval.objectives.filter(o => o.season === season);
                if (seasonObjectives.length === 0) return null;
                return (
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] text-[var(--text-sec)] uppercase tracking-wider mb-1">Owner Objectives</div>
                    <div className="flex flex-col gap-0.5">
                      {seasonObjectives.map(obj => (
                        <div key={obj.id} className="flex items-center gap-2 text-xs">
                          <span>{obj.status === 'completed' ? '✅' : obj.status === 'failed' ? '❌' : '⏳'}</span>
                          <span className={obj.status === 'failed' ? 'text-red-600 line-through' : obj.status === 'completed' ? 'text-green-600' : ''}>{obj.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </Card>
        )}

        {/* Active Mode Indicators */}
        {(leagueSettings?.bsMode || leagueSettings?.mcafeeMode) && (
          <div className="flex items-center gap-2 flex-wrap">
            {leagueSettings?.bsMode && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs">
                <span className="text-amber-600 font-bold">BS Mode Active</span>
                <span className="text-amber-500">· Draft Lottery · QB Tiers · Ewing Theory · IC Guys</span>
              </div>
            )}
            {leagueSettings?.mcafeeMode && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs">
                <span className="text-blue-600 font-bold">McAfee Mode Active</span>
                <span className="text-blue-500">· Punt God · Returns · Fake Punts · Onside Kicks</span>
              </div>
            )}
          </div>
        )}

        {/* Achievements row — hidden in spectator (achievements are user-team only) */}
        {!isSpectator && ALL_ACHIEVEMENTS.length > 0 && (() => {
          const achievementEmojiMap: Record<string, string> = {
            'Champion': '🏆', 'Dynasty Builder': '👑', 'Perfect Season': '💎',
            'Cap Wizard': '🧙', 'Rebuilder': '🔨', 'Stat Stacker': '📊',
            'Trade Master': '🤝', 'On Fire': '🔥', 'Lockdown': '🔒',
            'All-Star Factory': '⭐',
          };
          const leagueState = useGameStore.getState() as never;
          const selectedDef = ALL_ACHIEVEMENTS.find(d => d.id === selectedAchievementId);
          const selectedUnlocked = selectedDef ? achievements.find(a => a.id === selectedDef.id) : undefined;
          const selectedProg = selectedDef && !selectedUnlocked && selectedDef.progress ? selectedDef.progress(leagueState) : null;
          return (
          <div className={achievements.length > 0 ? 'block' : 'hidden sm:block'}>
          <div className="flex items-center gap-1.5 flex-wrap">
            {ALL_ACHIEVEMENTS.map(def => {
              const unlocked = achievements.find(a => a.id === def.id);
              const prog = !unlocked && def.progress ? def.progress(leagueState) : null;
              const emoji = achievementEmojiMap[def.name] ?? def.icon;
              const isSelected = selectedAchievementId === def.id;
              return (
                <button
                  type="button"
                  key={def.id}
                  onClick={() => setSelectedAchievementId(isSelected ? null : def.id)}
                  aria-pressed={isSelected}
                  aria-label={`${def.name} achievement`}
                  className={`flex-col items-center gap-0.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-xs border transition-all cursor-pointer ${
                    unlocked
                      ? 'flex bg-amber-50 border-amber-200'
                      : `hidden sm:flex bg-gray-50 ${isSelected ? 'opacity-80' : 'opacity-40'}`
                  } ${isSelected ? 'ring-2 ring-amber-400' : ''}`}
                  title={`${def.name}: ${def.description}${unlocked ? ` (Unlocked S${unlocked.unlockedSeason})` : prog ? ` (${prog.current}/${prog.target} ${prog.label})` : ''}`}
                >
                  <span className={`text-lg ${unlocked ? '' : 'grayscale'}`}>{emoji}</span>
                  <span className="font-medium hidden sm:inline text-[10px]">{def.name}</span>
                  {prog && prog.target > 1 && (
                    <span className="text-[9px] text-[var(--text-sec)] hidden sm:inline">{prog.current}/{prog.target}</span>
                  )}
                </button>
              );
            })}
          </div>
          {selectedDef && (
            <p className="mt-1.5 text-xs text-[var(--text-sec)]" data-testid="achievement-detail" role="status">
              <span className="font-semibold text-[var(--text)]">{selectedDef.name}:</span>{' '}
              {selectedDef.description}{' '}
              {selectedUnlocked
                ? `Unlocked in Season ${selectedUnlocked.unlockedSeason}.`
                : selectedProg
                  ? `Not unlocked yet (${selectedProg.current}/${selectedProg.target} ${selectedProg.label}).`
                  : 'Not unlocked yet.'}
            </p>
          )}
          </div>
          );
        })()}

        {/* Record Watch (Player Arcs): renders nothing when no player is chasing a mark. */}
        {!isSpectator && <RecordWatchCard onPlayerClick={setSelectedPlayerId} />}

        {/* Next Game + Injury Report — both user-team only. Spectator
            leagues skip; watch-live for any game is reachable via /standings. */}
        {!isSpectator && (() => {
          let nextGame = phase === 'regular'
            ? schedule.find(g => g.week === week && !g.played && (g.homeTeamId === userTeamId || g.awayTeamId === userTeamId))
            : null;
          // During playoffs, find the user's next unplayed matchup
          if (!nextGame && phase === 'playoffs' && playoffBracket) {
            const userMatchup = playoffBracket.find(m =>
              !m.winnerId && (m.homeTeamId === userTeamId || m.awayTeamId === userTeamId)
            );
            if (userMatchup && userMatchup.homeTeamId && userMatchup.awayTeamId) {
              nextGame = { id: userMatchup.id, week: 99, season, homeTeamId: userMatchup.homeTeamId, awayTeamId: userMatchup.awayTeamId, homeScore: 0, awayScore: 0, played: false, playerStats: {} };
            }
          }
          const injuredPlayers = roster.filter(p => p.injury && !p.retired).sort((a, b) => (b.injury?.weeksLeft ?? 0) - (a.injury?.weeksLeft ?? 0));
          const oppTeam = nextGame ? teams.find(t => t.id === (nextGame.homeTeamId === userTeamId ? nextGame.awayTeamId : nextGame.homeTeamId)) : null;
          const nextGameRivalry = nextGame && oppTeam ? findRivalry(rivalries, userTeamId, oppTeam.id) : undefined;
          return (nextGame || injuredPlayers.length > 0) ? (
            <div className={`-order-1 sm:order-none grid grid-cols-1 ${nextGame && injuredPlayers.length > 0 ? 'md:grid-cols-2' : ''} gap-4`}>
              {nextGame && oppTeam && (
                <div className={`rounded-xl bg-gradient-to-r overflow-hidden ${nextGameRivalry ? 'from-[var(--surface)] to-red-50 border border-red-300' : 'from-[var(--surface)] to-blue-50 border border-blue-200'}`}>
                  <div className="p-3 sm:p-5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <TeamLogo abbreviation={oppTeam.abbreviation} primaryColor={oppTeam.primaryColor} secondaryColor={oppTeam.secondaryColor} logoUrl={oppTeam.logoUrl} size="lg" />
                      <div className="min-w-0">
                        <div className="text-xs text-[var(--text-sec)] uppercase tracking-wider font-medium flex flex-wrap items-center gap-x-2">
                          <span>{phase === 'playoffs' ? 'Playoffs' : `Week ${week}`} · {nextGame.homeTeamId === userTeamId ? 'Home' : 'Away'}</span>
                          {nextGameRivalry && (
                            <span className="text-red-600 font-bold normal-case tracking-normal" title={`Rivalry intensity ${nextGameRivalry.intensity}`}>⚔️ Rivalry Week</span>
                          )}
                        </div>
                        <div className="text-base sm:text-lg leading-tight font-black mt-0.5">{nextGame.homeTeamId === userTeamId ? 'vs' : '@'} {oppTeam.city} {oppTeam.name}</div>
                        <div className="text-sm text-[var(--text-sec)] font-medium">{formatRecord(oppTeam.record)}</div>
                      </div>
                    </div>
                    <Link href={`/game/${nextGame.id}`} className="shrink-0">
                      <Button size="md" className="bg-blue-600 hover:bg-blue-700 text-white font-bold whitespace-nowrap px-3 sm:px-6 py-2 sm:py-2.5 text-sm sm:text-base">
                        Watch Live
                      </Button>
                    </Link>
                  </div>
                </div>
              )}
              {injuredPlayers.length > 0 && (
                <Card>
                  <CardHeader><CardTitle>Injury Report ({injuredPlayers.length})</CardTitle></CardHeader>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {injuredPlayers.map(p => (
                      <div key={p.id} className="flex items-center justify-between text-sm px-1 py-0.5">
                        <button onClick={() => setSelectedPlayerId(p.id)} className="flex items-center gap-2 hover:text-blue-600">
                          <Badge variant="red" size="sm">{p.position}</Badge>
                          <span className="font-medium">{p.firstName} {p.lastName}</span>
                          <span className="text-xs text-[var(--text-sec)]">{p.ratings.overall} OVR</span>
                        </button>
                        <div className="text-xs text-[var(--text-sec)]">
                          <span className="text-red-600">{p.injury && injuryLabel(p.injury.type, p.injury.part)}</span>
                          <span className="ml-2">{p.injury?.weeksLeft}w{p.onIR ? ' · IR' : ''}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          ) : null;
        })()}

        {/* Row 1: Standings, Finances, Team Stats — all framed around the
            user's team (filtered to their conference, their cap, their stats).
            Spectator leagues route the user to /standings for the
            unfiltered league view. */}
        {!isSpectator && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Conference standings with GB */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between w-full">
                <CardTitle>{userTeam.conference} Standings</CardTitle>
                <Link href="/standings" className="text-xs text-blue-600 hover:underline sm:hidden">Full →</Link>
              </div>
            </CardHeader>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[var(--text-sec)] text-xs">
                  <th className="text-left pb-2">Team</th>
                  <th className="text-center pb-2">W</th>
                  <th className="text-center pb-2">L</th>
                  <th className="text-right pb-2">GB</th>
                </tr>
              </thead>
              <tbody>
                {conferenceTeams.map((t, i) => {
                  const inTopTen = i < 10;
                  const nearUser = i >= standingsWindowStart && i < standingsWindowStart + 5;
                  if (!inTopTen && !nearUser) return null;
                  return (
                  <tr
                    key={t.id}
                    className={`border-t border-[var(--border)] ${nearUser ? '' : 'hidden sm:table-row'} ${inTopTen ? '' : 'sm:hidden'} ${t.id === userTeamId ? 'text-blue-600 font-semibold' : ''} cursor-pointer hover:bg-[var(--surface-2)]`}
                    onClick={() => setViewTeamId(t.id)}
                  >
                    <td className="py-1 text-left flex items-center gap-1.5">
                      <span className="text-[10px] text-[var(--text-sec)] w-4">{i + 1}</span>
                      <div
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: t.primaryColor }}
                      />
                      <span className="truncate">{t.abbreviation}</span>
                    </td>
                    <td className="py-1 text-center">{t.record.wins}</td>
                    <td className="py-1 text-center">{t.record.losses}</td>
                    <td className="py-1 text-right text-[var(--text-sec)]">{getGB(t)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {/* Finances */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between w-full">
                <CardTitle>Finances</CardTitle>
                <Link href="/finances" className="text-xs text-blue-600 hover:underline sm:hidden">Details →</Link>
              </div>
            </CardHeader>
            {(() => {
              const capSpace = Math.round((userTeam.salaryCap - userTeam.totalPayroll) * 10) / 10;
              const playerDeadCap = Math.round((userTeam.deadCap ?? []).filter(d => !d.isCoaching).reduce((s, d) => s + d.amount, 0) * 10) / 10;
              return (
                <div className="space-y-2 text-sm">
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Revenue</span><span className="font-bold text-green-600">${totalRevenue}M</span></div>
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Player Payroll</span><span className="font-bold">${playerPayroll}M</span></div>
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Coaching Payroll</span><span className="font-bold">${coachingPayroll}M{coachingDeadCap > 0 ? ` + $${coachingDeadCap}M dead` : ''}</span></div>
                  {luxuryTax > 0 && (
                    <div className="flex justify-between"><span className="text-[var(--text-sec)]">Luxury Tax</span><span className="font-bold text-red-600">${luxuryTax}M</span></div>
                  )}
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Total Expenses</span><span className="font-bold">${expenses}M</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Profit</span><span className={`font-bold ${profit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{profit >= 0 ? '+' : ''}${profit}M</span></div>
                  <div className="hidden sm:block border-t border-[var(--border)] my-1" />
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Salary Cap</span><span className="font-bold">${userTeam.salaryCap}M</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Cap Space</span><span className={`font-bold ${capSpace < 10 ? 'text-red-600' : 'text-green-600'}`}>${capSpace}M</span></div>
                  <div className="hidden sm:flex justify-between"><span className="text-[var(--text-sec)]">Player Dead Cap</span><span className="font-bold text-amber-600">${playerDeadCap}M</span></div>
                  <div className="flex justify-between items-center"><span className="text-[var(--text-sec)]">Roster</span><span className="flex items-center gap-2"><span className="font-bold">{roster.length} / 53</span><Link href="/roster" className="text-xs text-blue-600 hover:underline">Manage →</Link></span></div>
                </div>
              );
            })()}
          </Card>

          {/* Team Stats */}
          <Card className={hasStats ? '' : 'hidden md:block'}>
            <CardHeader><CardTitle>Team Stats</CardTitle></CardHeader>
            {!hasStats ? (
              <div className="text-sm text-[var(--text-sec)] text-center py-4">
                Season hasn&apos;t started — sim some games!
              </div>
            ) : (() => {
              const gp = Math.max(1, gamesPlayed);
              const ppg = userTeam.record.pointsFor / gp;
              const pag = userTeam.record.pointsAgainst / gp;
              // Yards a player put up for a previous club this season don't count toward his new team.
              const offenseByTeam = teamOffenseYards(players);
              const totalPassYds = offenseByTeam.get(userTeam.id)?.passYards ?? 0;
              const totalRushYds = offenseByTeam.get(userTeam.id)?.rushYards ?? 0;
              const passPerGame = totalPassYds / gp;
              const rushPerGame = totalRushYds / gp;
              const totalYds = totalPassYds + totalRushYds;

              const teamStatsList = teams.map(t => {
                const tgp = Math.max(1, t.record.wins + t.record.losses);
                const tPass = offenseByTeam.get(t.id)?.passYards ?? 0;
                const tRush = offenseByTeam.get(t.id)?.rushYards ?? 0;
                return {
                  id: t.id,
                  ppg: t.record.pointsFor / tgp,
                  pag: t.record.pointsAgainst / tgp,
                  passPerGame: tPass / tgp,
                  rushPerGame: tRush / tgp,
                  totalYds: tPass + tRush,
                };
              });
              const rank = (arr: { id: string; val: number }[], desc = true) => {
                const sorted = [...arr].sort((a, b) => desc ? b.val - a.val : a.val - b.val);
                return sorted.findIndex(x => x.id === userTeamId) + 1;
              };
              const ppgRank = rank(teamStatsList.map(t => ({ id: t.id, val: t.ppg })));
              const pagRank = rank(teamStatsList.map(t => ({ id: t.id, val: t.pag })), false);
              const passRank = rank(teamStatsList.map(t => ({ id: t.id, val: t.passPerGame })));
              const rushRank = rank(teamStatsList.map(t => ({ id: t.id, val: t.rushPerGame })));
              const ydsRank = rank(teamStatsList.map(t => ({ id: t.id, val: t.totalYds })));

              return (
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">PPG</span><span className="font-bold">{ppg.toFixed(1)} <span className="text-xs text-[var(--text-sec)] font-normal">({ordinal(ppgRank)})</span></span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Opp PPG</span><span className="font-bold">{pag.toFixed(1)} <span className="text-xs text-[var(--text-sec)] font-normal">({ordinal(pagRank)})</span></span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Pass YDS/G</span><span className="font-bold">{passPerGame.toFixed(0)} <span className="text-xs text-[var(--text-sec)] font-normal">({ordinal(passRank)})</span></span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Rush YDS/G</span><span className="font-bold">{rushPerGame.toFixed(0)} <span className="text-xs text-[var(--text-sec)] font-normal">({ordinal(rushRank)})</span></span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-sec)]">Total YDS</span><span className="font-bold">{totalYds.toLocaleString()} <span className="text-xs text-[var(--text-sec)] font-normal">({ordinal(ydsRank)})</span></span></div>
                </div>
              );
            })()}
          </Card>
        </div>
        )}

        {/* Row 2: League Leaders, Team Leaders, News */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* League Leaders */}
          <Card className={hasStats ? '' : 'hidden md:block'}>
            <CardHeader><CardTitle>League Leaders</CardTitle></CardHeader>
            {!hasStats ? (
              <div className="text-sm text-[var(--text-sec)] text-center py-4">
                Season hasn&apos;t started — sim some games!
              </div>
            ) : (
            <div className="space-y-3">
              {(() => {
                const allActive = players.filter(p => p.teamId && !p.retired);
                const passLeader = allActive.filter(p => p.position === 'QB').sort((a, b) => b.stats.passYards - a.stats.passYards)[0];
                const rushLeader = allActive.sort((a, b) => b.stats.rushYards - a.stats.rushYards)[0];
                const recLeader = allActive.sort((a, b) => b.stats.receivingYards - a.stats.receivingYards)[0];
                const sackLeader = allActive.sort((a, b) => b.stats.sacks - a.stats.sacks)[0];
                const leaders = [
                  passLeader && { label: 'Pass YDS', player: passLeader, stat: `${passLeader.stats.passYards}` },
                  rushLeader && { label: 'Rush YDS', player: rushLeader, stat: `${rushLeader.stats.rushYards}` },
                  recLeader && { label: 'Rec YDS', player: recLeader, stat: `${recLeader.stats.receivingYards}` },
                  sackLeader && { label: 'Sacks', player: sackLeader, stat: `${sackLeader.stats.sacks}` },
                ].filter(Boolean) as { label: string; player: typeof passLeader; stat: string }[];
                return leaders.map(l => {
                  const t = teams.find(t => t.id === l.player!.teamId);
                  return (
                    <div key={l.label} className="flex items-center justify-between text-sm">
                      <div>
                        <div className="text-xs text-[var(--text-sec)]">{l.label}</div>
                        <button onClick={() => setSelectedPlayerId(l.player!.id)} className="font-semibold hover:text-blue-600 transition-colors">
                          {l.player!.firstName[0]}. {l.player!.lastName}
                        </button>
                        <span className="text-xs text-[var(--text-sec)] ml-1">{t?.abbreviation}</span>
                      </div>
                      <div className="text-xs font-bold">{l.stat}</div>
                    </div>
                  );
                });
              })()}
            </div>
            )}
          </Card>

          {/* Team Leaders — user-team only; spectator skips */}
          {!isSpectator && (
          <Card className={hasStats ? '' : 'hidden md:block'}>
            <CardHeader><CardTitle>Team Leaders</CardTitle></CardHeader>
            {!hasStats ? (
              <div className="text-sm text-[var(--text-sec)] text-center py-4">
                Season hasn&apos;t started — sim some games!
              </div>
            ) : (
            <div className="space-y-3">
              {(() => {
                const qb = roster.filter(p => p.position === 'QB').sort((a, b) => b.stats.passYards - a.stats.passYards)[0];
                const rb = roster.filter(p => p.position === 'RB').sort((a, b) => b.stats.rushYards - a.stats.rushYards)[0];
                const wr = roster.filter(p => ['WR', 'TE'].includes(p.position)).sort((a, b) => b.stats.receivingYards - a.stats.receivingYards)[0];
                const def = roster.filter(p => ['DL', 'LB', 'CB', 'S'].includes(p.position)).sort((a, b) => b.stats.tackles - a.stats.tackles)[0];
                const leaders = [
                  qb && { label: 'Passing', player: qb, stat: `${qb.stats.passYards} YDS, ${qb.stats.passTDs} TD, ${qb.stats.interceptions} INT` },
                  rb && { label: 'Rushing', player: rb, stat: `${rb.stats.rushYards} YDS, ${rb.stats.rushTDs} TD` },
                  wr && { label: 'Receiving', player: wr, stat: `${wr.stats.receivingYards} YDS, ${wr.stats.receivingTDs} TD` },
                  def && { label: 'Defense', player: def, stat: `${def.stats.tackles} TKL, ${def.stats.sacks} SCK` },
                ].filter(Boolean) as { label: string; player: typeof qb; stat: string }[];
                return leaders.map(l => (
                  <div key={l.label} className="flex items-center justify-between text-sm">
                    <div>
                      <div className="text-xs text-[var(--text-sec)]">{l.label}</div>
                      <button onClick={() => setSelectedPlayerId(l.player!.id)} className="font-semibold hover:text-blue-600 transition-colors">
                        {l.player!.firstName} {l.player!.lastName}
                      </button>
                      <div className="text-[10px] text-[var(--text-sec)]">
                        Age {l.player!.age} · OVR {l.player!.ratings.overall} · POT {l.player!.potential}
                      </div>
                    </div>
                    <div className="text-xs text-right text-[var(--text-sec)]">{l.stat}</div>
                  </div>
                ));
              })()}
            </div>
            )}
          </Card>
          )}

          {/* News */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between w-full">
                <CardTitle>Recent News</CardTitle>
                <Link href="/news" className="text-xs text-blue-600 hover:underline">View All</Link>
              </div>
            </CardHeader>
            {recentNews.length === 0 ? (
              <div className="text-sm text-[var(--text-sec)] text-center py-4">
                No news yet. Sim games to see headlines.
              </div>
            ) : (
              <div className="space-y-2">
                {recentNews.map(item => (
                  <div
                    key={item.id}
                    className={`text-xs rounded-lg p-2 ${
                      item.isUserTeam
                        ? 'bg-blue-500/10 border border-blue-500/20'
                        : 'bg-[var(--surface-2)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span className="text-[10px] text-[var(--text-sec)]">
                        S{item.season}{item.week > 0 ? ` W${item.week}` : ''}
                      </span>
                      {item.isUserTeam && (
                        <span className="text-[10px] text-blue-600 font-bold">YOUR TEAM</span>
                      )}
                    </div>
                    <p className="leading-tight">{item.headline}</p>
                    {item.type === 'recap' && item.body && (() => {
                      const perfLines = item.body.split('\n').filter(l => l.startsWith('\u2022 ')).slice(0, 2);
                      if (perfLines.length === 0) return null;
                      return (
                        <div className="mt-1 text-[10px] text-[var(--text-sec)] space-y-0.5">
                          {perfLines.map((line, i) => (
                            <div key={i} className="truncate">{line}</div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Draft capital — low-prominence, collapsed-by-default strip below
            the main card rows. Self-hides when the team has no unplayed picks;
            draft year is grounded in actual pick data (BS-Mode fix). */}
        {!isSpectator && (
          <DraftCapitalCard team={userTeam} season={season} phase={phase} teams={teams} />
        )}

        {/* Team Spotlight — generates dialogue framed around the user's
            team. Spectator leagues skip; the news feed already covers
            league-wide narrative. */}
        {!isSpectator && (
          <div ref={spotlightRef}>
            <TeamSpotlightSection
              team={userTeam}
              roster={roster}
              allTeams={teams}
              allPlayers={players}
              season={season}
              week={week}
              ctx={{ phase, playoffBracket, playoffSeeds, champions, finalsMvpPlayerId, draftResults, freeAgents, faDay }}
              onPlayerClick={setSelectedPlayerId}
            />
          </div>
        )}
      </div>


      {/* Team Roster Modal */}
      <TeamRosterModal teamId={viewTeamId} onClose={() => setViewTeamId(null)} onPlayerClick={(id) => setSelectedPlayerId(id)} />

      <PlayerModal playerId={selectedPlayerId} onClose={() => setSelectedPlayerId(null)} />
    </GameShell>
  );
}

function DiscordBanner() {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing on main; effect-gated localStorage read avoids an SSR/hydration mismatch. Silenced so this unrelated edit isn't blocked by CI's whole-file lint.
      if (localStorage.getItem('gg-discord-dismissed')) setDismissed(true);
    } catch { /* noop */ }
  }, []);

  if (dismissed) return null;

  function handleDismiss() {
    setDismissed(true);
    try { localStorage.setItem('gg-discord-dismissed', '1'); } catch { /* noop */ }
  }

  return (
    <div className="order-last sm:order-none sm:mt-6 relative bg-[#5865F2]/10 border border-[#5865F2]/20 rounded-xl p-4">
      <button
        onClick={handleDismiss}
        className="absolute top-1 right-1 sm:top-2 sm:right-2 w-8 h-8 sm:w-6 sm:h-6 flex items-center justify-center rounded-full text-[var(--text-sec)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors text-xs"
        aria-label="Dismiss"
      >
        ✕
      </button>
      <div className="flex items-center gap-4">
        <div className="w-10 h-10 rounded-full bg-[#5865F2] flex items-center justify-center shrink-0">
          <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-[var(--text)]">Join the BS Football Community</p>
          <p className="text-xs text-[var(--text-sec)] mt-0.5">Tell me what features you want me to build into the game!</p>
        </div>
        <a
          href="https://discord.gg/RMtusS2GKW"
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 px-4 py-2 rounded-lg text-sm font-bold bg-[#5865F2] text-white hover:bg-[#4752C4] transition-colors"
        >
          Join Discord
        </a>
      </div>
    </div>
  );
}

import { Suspense } from 'react';

/**
 * Shown instead of the dashboard when a league is loaded but its userTeamId
 * matches no team (a stale or damaged local save). The dashboard reads
 * userTeam.conference and friends straight away, so without this the whole
 * home page crashed with "cannot read 'conference' of undefined" and the
 * player had no way out (in-game report, Dec 12).
 */
function MissingTeamRecovery() {
  const teams = useGameStore(s => s.teams);
  const switchTeam = useGameStore(s => s.switchTeam);
  const resetLeague = useGameStore(s => s.resetLeague);
  const [pickedTeamId, setPickedTeamId] = useState('');
  const [confirmNewGame, setConfirmNewGame] = useState(false);
  const [startingNewGame, setStartingNewGame] = useState(false);
  const sortedTeams = [...teams].sort((a, b) => `${a.city} ${a.name}`.localeCompare(`${b.city} ${b.name}`));

  // Same reset the Settings "Start New Game" button does: wipe in memory,
  // flush, clear the persisted record, then hard-load the team picker.
  async function handleStartNewGame() {
    setStartingNewGame(true);
    resetLeague();
    try {
      await flushToStorage();
      await (useGameStore as unknown as { persist?: { clearStorage?: () => Promise<void> | void } })
        .persist?.clearStorage?.();
    } catch (err) {
      console.error('[Missing team recovery] storage clear failed', err);
    }
    window.location.href = '/';
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardHeader><CardTitle>We couldn&apos;t load your team</CardTitle></CardHeader>
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-sec)]">
            This league is loaded, but the team you were running is missing from it.
            {sortedTeams.length > 0 ? ' Pick a team to keep playing this league, or start a new game.' : ' Start a new game to get back on the field.'}
            {' '}Your saved slots are not touched.
          </p>
          {sortedTeams.length > 0 && (
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                aria-label="Team to take over"
                value={pickedTeamId}
                onChange={e => setPickedTeamId(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-sm px-3 py-2"
              >
                <option value="">Choose a team…</option>
                {sortedTeams.map(t => (
                  <option key={t.id} value={t.id}>{t.city} {t.name}</option>
                ))}
              </select>
              <Button disabled={!pickedTeamId} onClick={() => switchTeam(pickedTeamId)}>Take Over Team</Button>
            </div>
          )}
          <div className="flex items-center gap-2">
            {confirmNewGame ? (
              <>
                <Button variant="danger" busy={startingNewGame} onClick={handleStartNewGame}>Yes, wipe this league</Button>
                <Button variant="ghost" disabled={startingNewGame} onClick={() => setConfirmNewGame(false)}>Cancel</Button>
              </>
            ) : (
              <Button variant="secondary" onClick={() => setConfirmNewGame(true)}>Start New Game</Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function HomeContent({ realTeams }: { realTeams?: PickerTeam[] }) {
  const initialized = useGameStore(s => s.initialized);
  const hasUserTeam = useGameStore(s => s.teams.some(t => t.id === s.userTeamId));
  const searchParams = useSearchParams();
  // ?roster= and ?import=fbgm (a Football GM upload, e.g. handed off from /live)
  // open the team picker even for a player with a saved league; picking a team
  // backs that league up to a free save slot first (handlePick).
  const forcePicker = searchParams.get('roster') !== null || searchParams.get('import') === 'fbgm';
  const showDashboard = initialized && !forcePicker;
  // Picking a team swaps the picker for the dashboard in place, but the
  // window kept the picker's scroll position (~3,800px on a phone), so new
  // players landed in the marketing copy below the dashboard with their team
  // out of view. 68 of 125 real-season players who never simmed left from
  // there within half a minute (Tyler 11/21). Jump to the top on that swap.
  const wasDashboard = useRef(showDashboard);
  useEffect(() => {
    if (showDashboard && !wasDashboard.current) window.scrollTo({ top: 0, behavior: 'instant' });
    wasDashboard.current = showDashboard;
  }, [showDashboard]);
  // A loaded league whose userTeamId matches no team would crash the dashboard
  // on its first userTeam read; show a way out instead.
  if (showDashboard && !hasUserTeam) return <MissingTeamRecovery />;
  return showDashboard ? <Dashboard /> : <TeamPicker realTeams={realTeams} />;
}

export default function Home({ realTeams }: { realTeams?: PickerTeam[] }) {
  return (
    <Suspense>
      <HomeContent realTeams={realTeams} />
    </Suspense>
  );
}
