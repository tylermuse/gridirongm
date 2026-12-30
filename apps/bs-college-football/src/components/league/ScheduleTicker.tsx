'use client';

import Link from 'next/link';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { useLeagueStore } from '@/lib/store/leagueStore';

/**
 * Your season across the top of every league page, one tile a game, as in
 * BS Football: green for a win, red for a loss, a ring on the game up next.
 * A played game opens its box score. Phones get the menu button here.
 */
export function ScheduleTicker({ onMenuToggle, menuOpen }: { onMenuToggle: () => void; menuOpen: boolean }) {
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  const { user, loading, signOut } = useSubscription();
  if (!league || !index) return null;
  const me = league.meta.userProgramId;
  const games = [...(index.gamesByProgram.get(me) ?? [])].sort((a, b) => a.week - b.week);
  const nextId = games.find(g => !g.played)?.id;

  return (
    <div className="flex items-stretch border-b border-[var(--border)] bg-[var(--bg)]">
      <button onClick={onMenuToggle} aria-label="Open menu" aria-expanded={menuOpen}
        className="flex shrink-0 items-center justify-center border-r border-[var(--border)] bg-[var(--surface)] px-3 transition-colors hover:bg-[var(--surface-2)] md:hidden">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
      </button>
      <div className="hidden shrink-0 items-center gap-2 border-r border-[var(--border)] px-3 text-xs text-[var(--text-sec)] sm:flex">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" /> W</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" /> L</span>
      </div>

      <div className="no-scrollbar flex min-h-[2.75rem] min-w-0 flex-1 overflow-x-auto">
        {games.map(game => {
          const home = index.programsById.get(game.homeId), away = index.programsById.get(game.awayId);
          if (!home || !away) return null;
          const userHome = game.homeId === me;
          const us = userHome ? game.homeScore : game.awayScore, them = userHome ? game.awayScore : game.homeScore;
          const tone = !game.played ? 'bg-[var(--surface)]' : us > them ? 'bg-green-500/10' : 'bg-red-500/10';
          const row = (abbr: string, score: number, mine: boolean, won: boolean) => (
            <span className={`flex w-full items-center justify-between gap-2 ${game.played && !won ? 'opacity-50' : ''}`}>
              <span className={`text-[10px] font-bold ${mine ? 'text-blue-600' : ''}`}>{abbr}</span>
              <span className="font-mono text-[10px] font-bold">{game.played ? score : ''}</span>
            </span>
          );
          const body = (
            <>
              {game.played && (
                <span className={`absolute right-0 top-0 rounded-bl px-0.5 text-[8px] font-black ${us > them ? 'text-green-600' : 'text-red-600'}`}>{us > them ? 'W' : 'L'}</span>
              )}
              {row(away.abbreviation, game.awayScore, !userHome, game.awayScore > game.homeScore)}
              {row(home.abbreviation, game.homeScore, userHome, game.homeScore > game.awayScore)}
            </>
          );
          const cls = `relative flex min-w-[4.25rem] shrink-0 flex-col justify-center gap-0.5 border-r border-[var(--border)] px-2 py-1 ${tone} ${game.id === nextId ? 'ring-2 ring-inset ring-blue-600' : ''}`;
          const title = `${game.kind ? 'Postseason' : `Week ${game.week}`}: ${away.school} at ${home.school}`;
          return game.played
            ? <Link key={game.id} href={`/league/game/${game.id}`} title={title} className={`${cls} transition-all hover:brightness-95`}>{body}</Link>
            : <div key={game.id} title={title} className={cls}>{body}</div>;
        })}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-l border-[var(--border)] px-2 sm:px-3">
        {loading ? null : user ? (
          <>
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[9px] font-bold text-white">{user.email?.[0]?.toUpperCase() ?? '?'}</span>
            <button onClick={() => void signOut()} className="hidden text-[10px] text-[var(--text-sec)] hover:text-[var(--text)] sm:inline">Sign Out</button>
          </>
        ) : (
          <Link href="/login?mode=up" className="whitespace-nowrap rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-blue-700">Sign Up Free</Link>
        )}
      </div>
    </div>
  );
}
