'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { flushToStorage, useGameStore, whenSaveLoadSettles } from '@/lib/engine/store';
import { backupLeagueToFreeSlot } from '@/lib/saves/backupToFreeSlot';
import { findTeam, parseTradeQuery, teamFullName, type TMData, type TMTeam } from '@/lib/tradeMachine/engine';
import {
  TRADE_ARRIVAL_KEY,
  TRADE_START_ROSTER_URL,
  applyTradeInGame,
  assetList,
  tradeStartPlan,
  type TradeStartPlan,
} from '@/lib/tradeMachine/startInGame';

type Ready = { team: TMTeam; plan: TradeStartPlan | null; tradeDropped: boolean; existing: string | null };
type View =
  | { step: 'loading' }
  | { step: 'invalid' }
  | { step: 'failed'; message: string }
  | { step: 'confirm'; ready: Ready; slotsFull: boolean }
  | { step: 'starting'; ready: Ready; label: string };

/**
 * /trade-machine/play?team=dal&a=dal&b=mia&ag=..&bg=..
 *
 * Starts a real-season league as `team`, makes the trade when both front
 * offices accepted it, and opens the roster. A visitor with no league goes
 * straight through. A player who already has one is asked first, and that
 * league is copied to a free save slot before it is replaced.
 */
export function StartLeague() {
  const [view, setView] = useState<View>({ step: 'loading' });
  const started = useRef(false);

  const start = useCallback(async (ready: Ready, overwrite = false) => {
    if (started.current) return;
    started.current = true;
    const { team, plan } = ready;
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
      await useGameStore.getState().newLeague(team.abbrev, TRADE_START_ROSTER_URL, 'regular', false, { entry: 'trade_machine' });

      const state = useGameStore.getState();
      const mine = state.teams.find((t) => t.id === state.userTeamId);
      if (!state.initialized || mine?.abbreviation !== team.abbrev) throw new Error('league did not start as the chosen team');

      let applied = false;
      let note = '';
      if (plan) {
        setView({ step: 'starting', ready, label: 'Making your trade…' });
        const result = applyTradeInGame(plan);
        applied = result.success;
        note = applied
          ? `Trade made. You got ${assetList(plan.receive, plan.draftYear, plan.partner)} from the ${plan.partner.name} for ${assetList(plan.send, plan.draftYear, plan.team)}.`
          : `Your ${team.name} league is ready, but the trade was not carried over. ${result.reason ?? ''}`.trim();
      }
      try {
        if (note) sessionStorage.setItem(TRADE_ARRIVAL_KEY, note);
      } catch { /* no session storage: the roster just opens without the note */ }
      trackEvent('trade_machine_league_started', { team: team.abbrev, with_trade: !!plan, trade_applied: applied });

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
      const query = new URLSearchParams(window.location.search);
      let data: TMData;
      try {
        const res = await fetch('/trade-machine/data.json');
        if (!res.ok) throw new Error(String(res.status));
        data = (await res.json()) as TMData;
      } catch {
        if (live) setView({ step: 'failed', message: 'The rosters could not be loaded.' });
        return;
      }
      const team = findTeam(data, query.get('team'));
      if (!team) {
        if (live) setView({ step: 'invalid' });
        return;
      }
      const wantsTrade = query.has('ag') || query.has('bg');
      const plan = wantsTrade ? tradeStartPlan(data, parseTradeQuery(data, query), team.abbrev) : null;

      // Never start over a league that failed to load: it may still be on disk.
      if ((await whenSaveLoadSettles()) !== 'ready') {
        if (live) setView({ step: 'failed', message: 'Your saved league could not be read, so nothing was started.' });
        return;
      }
      const state = useGameStore.getState();
      const current = state.initialized ? state.teams.find((t) => t.id === state.userTeamId) : undefined;
      const existing = current ? `${current.city} ${current.name}, ${state.season} season` : null;
      const ready: Ready = { team, plan, tradeDropped: wantsTrade && !plan, existing };
      if (!live) return;
      if (existing) setView({ step: 'confirm', ready, slotsFull: false });
      else void start(ready);
    })();
    return () => { live = false; };
  }, [start]);

  if (view.step === 'loading') return <Panel title="Getting your league ready…" busy />;

  if (view.step === 'invalid') {
    return (
      <Panel title="Pick a team first">
        <p className="text-gray-700">This link does not name a team to run.</p>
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
  const { team, plan } = ready;

  if (view.step === 'starting') {
    return (
      <Panel title={`Starting as the ${teamFullName(team)}`} team={team} busy>
        <p className="text-gray-700" role="status">{view.label}</p>
      </Panel>
    );
  }

  return (
    <Panel title={`Start a new league as the ${teamFullName(team)}?`} team={team}>
      {plan ? (
        <p className="text-gray-700 leading-relaxed">
          Your trade will already be made: you get{' '}
          <span className="font-semibold text-gray-900">{assetList(plan.receive, plan.draftYear, plan.partner)}</span> from the{' '}
          {plan.partner.name} for{' '}
          <span className="font-semibold text-gray-900">{assetList(plan.send, plan.draftYear, plan.team)}</span>.
        </p>
      ) : (
        <p className="text-gray-700 leading-relaxed">
          You take over the real {team.name} roster as it stands this week.
          {ready.tradeDropped && ' The trade is not included, because both teams did not accept it.'}
        </p>
      )}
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

function Panel({ title, team, busy, children }: { title: string; team?: TMTeam; busy?: boolean; children?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-center gap-3">
        {team && (
          <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0] ?? '#334155'} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.logo} logoOnWhite size="lg" />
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
    <Link href="/trade-machine" className={`text-sm font-medium text-blue-600 hover:underline ${inline ? '' : 'mt-4 inline-block'}`}>
      Back to the trade machine
    </Link>
  );
}
