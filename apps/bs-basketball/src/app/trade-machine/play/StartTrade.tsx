'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PlayerId, TeamId } from '@bs/core/adapter';
import { trackEvent } from '@bs/core/analytics/track';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { evaluateTrade, isExecutable, type TradeSideInput } from '@/lib/trade';
import { getTeamPicks } from '@/lib/trade/picks';
import { parseTradeQuery } from '@/lib/tradeMachine/types';

type View = { step: 'starting'; label: string } | { step: 'failed'; message: string } | { step: 'invalid' };

/**
 * /trade-machine/play?team=lal[&a=lal&b=dal&ap=..&bp=..]
 *
 * Starts the real-season league as `team` (a new save; existing leagues are
 * kept) and, when the deal is legal and the other front office accepts it in
 * the game's own Trade Center check, makes the trade, then opens the roster.
 */
export function StartTrade({ rosterUrl }: { rosterUrl: string }) {
  const router = useRouter();
  const [view, setView] = useState<View>({ step: 'starting', label: 'Loading the real rosters…' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const q = new URLSearchParams(window.location.search);
    const teamKey = (q.get('team') ?? '').toUpperCase();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the link on mount
    if (!teamKey) { setView({ step: 'invalid' }); return; }
    const deal = parseTradeQuery(q);

    void (async () => {
      const store = useLeagueStore.getState();
      const ok = await store.importLeagueFromUrl(rosterUrl);
      const league = useLeagueStore.getState().league;
      if (!ok || !league) { setView({ step: 'failed', message: 'The real rosters didn’t load. Try again in a moment.' }); return; }
      const mine = league.teams.find(t => t.abbreviation === teamKey);
      if (!mine) { setView({ step: 'invalid' }); return; }
      setView({ step: 'starting', label: `Taking over the ${mine.name}…` });
      await useLeagueStore.getState().pickUserTeam(mine.id);

      let traded = false;
      if (deal && (deal.a.team === teamKey || deal.b.team === teamKey)) {
        const current = useLeagueStore.getState().league!;
        const [me, them] = deal.a.team === teamKey ? [deal.a, deal.b] : [deal.b, deal.a];
        const other = current.teams.find(t => t.abbreviation === them.team);
        const ownedBy = (teamId: TeamId, s: typeof me) => {
          const team = current.teams.find(t => t.id === teamId)!;
          const players = new Set(team.playerIds as string[]);
          const picks = new Set(getTeamPicks(current, teamId).map(p => p.id));
          return s.players.every(id => players.has(id)) && s.picks.every(id => picks.has(id));
        };
        if (other && ownedBy(mine.id, me) && ownedBy(other.id, them)) {
          const sides: TradeSideInput[] = [
            { teamId: mine.id, playerIds: me.players as PlayerId[], pickIds: me.picks },
            { teamId: other.id, playerIds: them.players as PlayerId[], pickIds: them.picks },
          ];
          if (isExecutable(evaluateTrade(current, sides), sides)) {
            setView({ step: 'starting', label: 'Making the trade…' });
            traded = await useLeagueStore.getState().executeTrade(sides);
          }
        }
      }
      trackEvent('trade_machine_play_started', { team: teamKey, with_trade: !!deal, traded });
      router.replace(traded ? '/roster?from=trade-machine' : '/');
    })().catch(err => {
      console.error('[bs-hoops] trade machine start failed:', err);
      setView({ step: 'failed', message: 'Something went wrong starting the league.' });
    });
  }, [rosterUrl, router]);

  return (
    <main className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-sm">
        {view.step === 'starting' && (
          <>
            <div className="mx-auto mb-4 h-8 w-8 rounded-full border-4 border-[var(--border)] border-t-[var(--accent)] animate-spin" />
            <p className="font-bold">{view.label}</p>
          </>
        )}
        {view.step === 'failed' && (
          <>
            <p className="font-bold mb-3">{view.message}</p>
            <Link href="/trade-machine" className="font-semibold text-[var(--accent)]">← Back to the trade machine</Link>
          </>
        )}
        {view.step === 'invalid' && (
          <>
            <p className="font-bold mb-3">That link doesn’t name a team to play.</p>
            <Link href="/trade-machine" className="font-semibold text-[var(--accent)]">← Back to the trade machine</Link>
          </>
        )}
      </div>
    </main>
  );
}
