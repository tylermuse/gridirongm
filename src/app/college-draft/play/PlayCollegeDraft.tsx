'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { requestDraftClass } from '@bs/core/draft-class-handoff';
import { listDraftClasses, loadDraftClass, type SavedDraftClass } from '@bs/core/supabase/draft-classes';
import { TeamLogo } from '@/components/ui/TeamLogo';
import {
  COLLEGE_CLASS_KEY,
  COLLEGE_DRAFT_ROSTER_URL,
  describeCollegeClass,
  isCollegeOrigin,
  readCollegeClass,
  type CollegeClass,
} from '@/lib/collegeDraft/handoff';
import { remapByRank } from '@/lib/engine/draftClassFile';
import type { PickerTeam } from '@/lib/data/leagueImport';
import {
  draftHasStarted,
  flushToStorage,
  nextDraftYear,
  replaceableProspectIds,
  useGameStore,
  whenSaveLoadSettles,
  type MockDraftStartStage,
} from '@/lib/engine/store';
import { backupLeagueToFreeSlot } from '@/lib/saves/backupToFreeSlot';

const COLLEGE_SITE = 'https://bs-college-football.com';

/** The league already on this device, as the page describes it. */
interface League {
  team: string;
  season: number;
  /** The draft a class loaded now would be for. */
  draftYear: number;
  inDraft: boolean;
  /** A pick has been made, so the class can no longer be replaced. */
  started: boolean;
  /** Prospects a load would replace. */
  waiting: number;
}

function currentLeague(): League | null {
  const s = useGameStore.getState();
  const team = s.initialized ? s.teams.find((t) => t.id === s.userTeamId) : undefined;
  if (!team) return null;
  const draftYear = nextDraftYear(s);
  return {
    team: `${team.city} ${team.name}`,
    season: s.season,
    draftYear,
    inDraft: s.phase === 'draft',
    started: draftHasStarted(s),
    waiting: replaceableProspectIds(s, draftYear).length,
  };
}

const STAGE_LABELS: Record<MockDraftStartStage, string> = {
  loading: 'Loading rosters…',
  season: 'Simming the rest of the season',
  playoffs: 'Simming the playoffs…',
  offseason: 'Running the offseason',
  draft: 'Setting the draft board…',
  done: 'Heading to the draft…',
};

const forget = () => { try { sessionStorage.removeItem(COLLEGE_CLASS_KEY); } catch { /* no session storage */ } };

/**
 * /college-draft/play, opened by "Play this draft in BS Football" in BS College Football.
 *
 * The class comes from the tab that opened this one (@bs/core/draft-class-handoff), so it works signed out and
 * with no file. From here it either replaces the class waiting in the league on this device, or starts a new
 * league that opens at the draft with the class on the board. Like /mock-draft/play, a league that is about to
 * be replaced is copied to a free save slot first.
 */
export function PlayCollegeDraft({ teams }: { teams: PickerTeam[] }) {
  const router = useRouter();
  const [cls, setCls] = useState<CollegeClass | null>(null);
  const [missing, setMissing] = useState(false);
  const [save, setSave] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [league, setLeague] = useState<League | null>(null);
  const [progress, setProgress] = useState<{ title: string; label: string; team?: PickerTeam } | null>(null);
  const [loaded, setLoaded] = useState<{ count: number; year: number; inDraft: boolean; team: string } | null>(null);
  const [slotsFullFor, setSlotsFullFor] = useState<PickerTeam | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedDraftClass[]>([]);
  const [savedLoading, setSavedLoading] = useState<string | null>(null);
  const busy = useRef(false);

  const take = (json: string, via: 'tab' | 'reload' | 'account'): boolean => {
    const read = readCollegeClass(json);
    if (!read) return false;
    try { sessionStorage.setItem(COLLEGE_CLASS_KEY, json); } catch { /* a reload will ask the other tab again */ }
    setCls(read);
    if (via !== 'reload') trackEvent('college_draft_arrived', { via, prospects: read.prospects.length });
    return true;
  };

  // The class: this tab's own copy after a reload, then whatever the college tab sends.
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(COLLEGE_CLASS_KEY);
      if (stored) take(stored, 'reload');
    } catch { /* no session storage */ }
    return requestDraftClass({
      self: window,
      opener: window.opener,
      allowed: isCollegeOrigin,
      onFile: (json) => { take(json, 'tab'); },
      onGiveUp: () => setMissing(true),
    });
  }, []);

  // The league on this device, once its save has been read.
  useEffect(() => {
    let live = true;
    void whenSaveLoadSettles().then((status) => {
      if (!live) return;
      if (status === 'ready') setLeague(currentLeague());
      setSave(status === 'ready' ? 'ready' : 'failed');
    });
    return () => { live = false; };
  }, []);

  // Nothing came from a tab: a signed-in player may have the class on their account.
  useEffect(() => {
    if (!missing || cls) return;
    let live = true;
    void listDraftClasses().then((list) => { if (live) setSaved(list); });
    return () => { live = false; };
  }, [missing, cls]);

  async function loadIntoLeague() {
    if (!cls || busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const s = useGameStore.getState();
      const year = nextDraftYear(s);
      const inDraft = s.phase === 'draft';
      const result = s.importDraftClass(remapByRank(cls.prospects), year, 'replace');
      if (result.blocked || result.count === 0) {
        setError(result.blocked
          ? 'Your draft has already started, so its class can no longer be replaced. Nothing was changed.'
          : 'That class has no players BS Football can use. Nothing was changed.');
        return;
      }
      await flushToStorage();
      forget();
      trackEvent('college_draft_loaded', { prospects: result.count, removed: result.removed ?? 0, in_draft: inDraft });
      setLoaded({ count: result.count, year, inDraft, team: league?.team ?? 'your' });
    } finally {
      busy.current = false;
    }
  }

  async function startNew(team: PickerTeam, overwrite = false) {
    if (!cls || busy.current || save !== 'ready') return;
    busy.current = true;
    setError(null);
    setSlotsFullFor(null);
    const title = `Starting at the draft as the ${team.city} ${team.name}`;
    try {
      if (league && !overwrite) {
        setProgress({ title, team, label: 'Saving your current league…' });
        if ((await backupLeagueToFreeSlot()) === 0) {
          setProgress(null);
          setSlotsFullFor(team);
          return;
        }
      }
      const result = await useGameStore.getState().startAtImportedDraft(
        team.abbreviation,
        COLLEGE_DRAFT_ROSTER_URL,
        remapByRank(cls.prospects),
        (stage, detail) => setProgress({ title, team, label: detail ? `${STAGE_LABELS[stage]}: ${detail}` : STAGE_LABELS[stage] }),
      );
      forget();
      trackEvent('college_draft_league_started', { team: team.abbreviation, prospects: result.count });
      // A full load reads the league back from disk, so only do that once it is written.
      if (await flushToStorage()) window.location.href = '/draft';
      else router.push('/draft');
    } catch {
      setProgress(null);
      setError(`The league could not be started. Try again.${league && !overwrite ? ' Your earlier league is in a save slot under Save/Load.' : ''}`);
    } finally {
      busy.current = false;
    }
  }

  async function loadSaved(id: string) {
    setSavedLoading(id);
    setError(null);
    const json = await loadDraftClass(id);
    setSavedLoading(null);
    if (!json || !take(json, 'account')) setError('That class could not be loaded. Try again.');
  }

  if (progress) {
    return (
      <Panel title={progress.title} team={progress.team} busy>
        <p className="text-gray-700" role="status">{progress.label}</p>
        <p className="mt-2 text-sm text-gray-500">The AI plays every team through the rest of the season and the offseason. Keep this tab open.</p>
      </Panel>
    );
  }

  if (loaded) {
    return (
      <Panel title={`Your ${loaded.year} draft class is loaded`}>
        <p className="text-gray-700 leading-relaxed">
          {loaded.count} players{cls?.leagueName ? ` from “${cls.leagueName}”` : ''} are now the {loaded.year} class in your {loaded.team} league.{' '}
          {loaded.inDraft ? 'Your draft is open, so they are on the board now.' : `The ${loaded.year} draft comes after this season's playoffs.`}
        </p>
        <div className="mt-5">
          <Link href={loaded.inDraft ? '/draft' : '/'} className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            {loaded.inDraft ? 'Go to the draft' : 'Open my league'}
          </Link>
        </div>
      </Panel>
    );
  }

  if (save === 'failed') {
    return (
      <Panel title="That did not work">
        <p className="text-gray-700">Your saved league could not be read, so nothing was changed.</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Try again
        </button>
      </Panel>
    );
  }

  if (!cls) {
    if (!missing) return <Panel title="Getting your draft class from BS College Football…" busy />;
    return (
      <Panel title="No draft class came through">
        <p className="text-gray-700 leading-relaxed">
          This page is opened by “Play this draft in BS Football” on the Draft Class page of BS College Football. Keep that tab
          open, then press the button there again.
        </p>
        {saved.length > 0 && (
          <div className="mt-4">
            <div className="text-sm font-semibold text-gray-900">Or use a class saved to your account</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {saved.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={savedLoading !== null}
                  onClick={() => void loadSaved(c.id)}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-800 hover:border-blue-500 disabled:opacity-50"
                >
                  {savedLoading === c.id ? 'Loading…' : `${c.leagueName} · ${c.draftYear} class`}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <a href={COLLEGE_SITE} className="mt-5 inline-block text-sm font-semibold text-blue-600 hover:underline">Open BS College Football</a>
      </Panel>
    );
  }

  const top = [...cls.prospects].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)).slice(0, 3);
  const ready = save === 'ready';

  return (
    <div className="space-y-5">
      <Panel title={`Play ${describeCollegeClass(cls)}`}>
        <p className="text-gray-700 leading-relaxed">
          {cls.prospects.length} players from BS College Football{cls.season ? `, ${cls.season} season` : ''}. Top of the class:{' '}
          <span className="font-semibold text-gray-900">
            {top.map((p) => `${p.firstName} ${p.lastName} (${p.position}${p.college ? `, ${p.college}` : ''})`).join('; ')}
          </span>
          .
        </p>
        <p className="mt-2 text-sm text-gray-500">
          Ratings are re-scaled to fit BS Football, so a player&apos;s OVR is lower here. The order of the class is kept, and each
          player keeps his college stats and awards.
        </p>
        {error && <p className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
      </Panel>

      {league && (
        <Panel title="Use it in your league" small>
          <p className="text-gray-700 leading-relaxed">
            {league.team}, {league.season} season.{' '}
            {league.started
              ? 'Its draft has already started, so the class can no longer be replaced.'
              : league.inDraft
                ? `Your draft is open with no pick made. This replaces the ${league.waiting} prospects on the board.`
                : `${league.waiting > 0
                  ? `This replaces the ${league.waiting} prospects waiting for your ${league.draftYear} draft.`
                  : `This becomes your ${league.draftYear} draft class.`} That draft comes after this season's playoffs.`}
          </p>
          <button
            type="button"
            disabled={league.started}
            onClick={() => void loadIntoLeague()}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Load it into my league
          </button>
        </Panel>
      )}

      <Panel title={league ? 'Or start a new league at this draft' : 'Pick your team to start at this draft'} small>
        <p className="text-gray-700 leading-relaxed">
          You take over a real NFL team. The AI plays out the rest of this season and the offseason for every team, then the
          draft opens with this class on the board.
        </p>
        {league && !slotsFullFor && (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Your current league ({league.team}, {league.season} season) is copied to a free save slot first, so you can load it
            again from Save/Load.
          </p>
        )}
        {slotsFullFor && league && (
          <div className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-3 text-sm text-red-900" role="alert">
            <p>
              All five save slots are full, so your current league ({league.team}, {league.season} season) would be replaced and
              lost. Free a slot in Save/Load first, or continue.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <button type="button" onClick={() => void startNew(slotsFullFor, true)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">
                Replace my league and start as the {slotsFullFor.name}
              </button>
              <button type="button" onClick={() => setSlotsFullFor(null)} className="text-sm font-medium text-gray-700 hover:underline">
                Keep my current league
              </button>
            </div>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[...teams].sort((a, b) => a.city.localeCompare(b.city)).map((team) => (
            <button
              key={team.abbreviation}
              type="button"
              disabled={!ready}
              onClick={() => void startNew(team)}
              className="flex items-center gap-2.5 rounded-xl border border-gray-200 bg-white p-2.5 text-left transition-colors hover:border-blue-500 disabled:opacity-60"
            >
              <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} logoUrl={team.logoUrl} size="md" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-gray-900">{team.city}</span>
                <span className="block truncate text-xs text-gray-500">{team.name}</span>
              </span>
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function Panel({ title, team, busy, small, children }: { title: string; team?: PickerTeam; busy?: boolean; small?: boolean; children?: React.ReactNode }) {
  const Heading = small ? 'h2' : 'h1';
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-center gap-3">
        {team && <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} logoUrl={team.logoUrl} size="lg" />}
        <Heading className={`${small ? 'text-lg' : 'text-xl'} font-bold text-gray-900`}>{title}</Heading>
        {busy && <span className="ml-auto h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600" aria-hidden="true" />}
      </div>
      {children}
    </section>
  );
}
