'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { flushToStorage, useGameStore, whenSaveLoadSettles } from '@/lib/engine/store';
import { backupLeagueToFreeSlot } from '@/lib/saves/backupToFreeSlot';
import type { MockDraftData } from '@/lib/mockDraft/engine';
import {
  MOCK_ARRIVAL_KEY,
  MOCK_PLAY_ROSTER_URL,
  matchQueuedProspects,
  mockPlayPlan,
  type MockPlayPlan,
} from '@/lib/mockDraft/playInGame';

type Ready = { plan: MockPlayPlan; existing: string | null };
type View =
  | { step: 'loading' }
  | { step: 'invalid' }
  | { step: 'failed'; message: string }
  | { step: 'confirm'; ready: Ready; slotsFull: boolean }
  | { step: 'starting'; ready: Ready; label: string };

const teamFullName = (t: MockPlayPlan['team']) => `${t.region} ${t.name}`;

/**
 * /mock-draft/play?mock=<finished one-team mock's share query>
 *
 * Starts a real-2026 league as the mock's team at the current real week,
 * queues the mock's picks for that team's 2027 draft, and opens the roster.
 * Same hand-off as /trade-machine/play: a visitor with no league goes straight
 * through; one with a league is asked first and theirs is copied to a free slot.
 * No sign-up wall: a guest's queued class lives in their save, which goes to
 * their account with the rest of the league if they sign up later.
 */
export function StartMockLeague() {
  const [view, setView] = useState<View>({ step: 'loading' });
  const started = useRef(false);

  const start = useCallback(async (ready: Ready, overwrite = false) => {
    if (started.current) return;
    started.current = true;
    const { plan } = ready;
    const { team } = plan;
    try {
      if (ready.existing && !overwrite) {
        setView({ step: 'starting', ready, label: 'Saving your current league…' });
        if ((await backupLeagueToFreeSlot()) === 0) {
          started.current = false;
          setView({ step: 'confirm', ready, slotsFull: true });
          return;
        }
      }
      setView({ step: 'starting', ready, label: `Loading the ${team.name} roster…` });
      const store = useGameStore.getState();
      await store.newLeague(team.abbrev, MOCK_PLAY_ROSTER_URL, 'regular', false, { entry: 'mock_draft' });

      const state = useGameStore.getState();
      const mine = state.teams.find((t) => t.id === state.userTeamId);
      if (!state.initialized || mine?.abbreviation !== team.abbrev) throw new Error('league did not start as the chosen team');

      setView({ step: 'starting', ready, label: `Queuing your ${plan.draftYear} class…` });
      const { playerIds, misses } = matchQueuedProspects(plan.prospects, state.players, plan.draftYear);
      if (misses.length > 0) {
        console.warn('[mock play] prospects not in the league file:', misses.map((m) => `${m.firstName} ${m.lastName} (${m.pid})`));
        trackEvent('mock_queue_miss', { team: team.abbrev, misses: misses.length, pids: misses.map((m) => m.pid).join(',') });
      }
      useGameStore.getState().setQueuedDraftClass(
        playerIds.length > 0 ? { draftYear: plan.draftYear, playerIds, source: 'mock' } : null,
      );
      try {
        sessionStorage.setItem(
          MOCK_ARRIVAL_KEY,
          playerIds.length > 0
            ? `Your ${team.name} are set at the real ${state.season} season. Your ${playerIds.length}-player mock class is queued for the ${plan.draftYear} draft.`
            : `Your ${team.name} league is ready, but your mock class couldn't be queued.`,
        );
      } catch { /* no session storage: the roster just opens without the note */ }
      trackEvent('mock_league_started', { team: team.abbrev, queued: playerIds.length, misses: misses.length });

      setView({ step: 'starting', ready, label: 'Opening your roster…' });
      // A full load reads the league back from disk, so only do that once it is written.
      await flushToStorage();
      window.location.href = '/roster';
    } catch {
      started.current = false;
      setView({ step: 'failed', message: 'The league could not be started. Nothing was changed.' });
    }
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      const mock = new URLSearchParams(window.location.search).get('mock') ?? '';
      let data: MockDraftData;
      try {
        const res = await fetch('/mock/nfl-2027.json');
        if (!res.ok) throw new Error(String(res.status));
        data = (await res.json()) as MockDraftData;
      } catch {
        if (live) setView({ step: 'failed', message: 'The draft board could not be loaded.' });
        return;
      }
      const plan = mockPlayPlan(data, mock);
      if (!plan) {
        if (live) setView({ step: 'invalid' });
        return;
      }
      // Never start over a league that failed to load: it may still be on disk.
      if ((await whenSaveLoadSettles()) !== 'ready') {
        if (live) setView({ step: 'failed', message: 'Your saved league could not be read, so nothing was started.' });
        return;
      }
      const state = useGameStore.getState();
      const current = state.initialized ? state.teams.find((t) => t.id === state.userTeamId) : undefined;
      const existing = current ? `${current.city} ${current.name}, ${state.season} season` : null;
      const ready: Ready = { plan, existing };
      if (!live) return;
      if (existing) setView({ step: 'confirm', ready, slotsFull: false });
      else void start(ready);
    })();
    return () => { live = false; };
  }, [start]);

  if (view.step === 'loading') return <Panel title="Getting your league ready…" busy />;

  if (view.step === 'invalid') {
    return (
      <Panel title="This mock can't be played">
        <p className="text-gray-700">The link isn&apos;t a finished mock for one team, or its picks can&apos;t be made on the current board.</p>
        <BackLink />
      </Panel>
    );
  }

  if (view.step === 'failed') {
    return (
      <Panel title="That did not work">
        <p className="text-gray-700">{view.message}</p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            Try again
          </button>
          <BackLink inline />
        </div>
      </Panel>
    );
  }

  const { ready } = view;
  const { team } = ready.plan;

  if (view.step === 'starting') {
    return (
      <Panel title={`Starting as the ${teamFullName(team)}`} team={team} busy>
        <p className="text-gray-700" role="status">{view.label}</p>
      </Panel>
    );
  }

  return (
    <Panel title={`Start a new league as the ${teamFullName(team)}?`} team={team}>
      <p className="text-gray-700 leading-relaxed">
        You take over the real {team.name} roster as it stands this week. Your mock class (
        <span className="font-semibold text-gray-900">{ready.plan.prospects.map((p) => `${p.firstName} ${p.lastName}`).join(', ')}</span>
        ) is queued for the {ready.plan.draftYear} draft.
      </p>
      <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        {view.slotsFull
          ? `All five save slots are full, so your current league (${ready.existing}) would be replaced and lost. Free a slot in Save/Load first, or continue.`
          : `You already have a league (${ready.existing}). It will be copied to a free save slot first, so you can load it again from Save/Load.`}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={() => void start(ready, view.slotsFull)}
          className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${view.slotsFull ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}
        >
          {view.slotsFull ? 'Replace my league and start' : `Start as the ${team.name}`}
        </button>
        <Link href="/" className="text-sm font-medium text-gray-700 hover:underline">Keep my current league</Link>
      </div>
    </Panel>
  );
}

function Panel({ title, team, busy, children }: { title: string; team?: MockPlayPlan['team']; busy?: boolean; children?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-center gap-3">
        {team && (
          <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0] ?? '#334155'} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.imgURL || undefined} logoOnWhite size="lg" />
        )}
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        {busy && <span className="ml-auto h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600" aria-hidden="true" />}
      </div>
      {children}
    </section>
  );
}

function BackLink({ inline }: { inline?: boolean }) {
  return (
    <Link href="/mock-draft" className={`${inline ? '' : 'mt-5 inline-block '}text-sm font-semibold text-blue-600 hover:underline`}>
      ← Back to the mock draft
    </Link>
  );
}
