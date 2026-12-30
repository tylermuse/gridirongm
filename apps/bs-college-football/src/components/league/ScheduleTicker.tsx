'use client';

import Link from 'next/link';
import { openFeedback } from '@bs/core/feedback/client';
import { Badge } from '@/components/league/parts';
import type { Program } from '@/lib/league/types';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { useLeagueStore } from '@/lib/store/leagueStore';

/**
 * Your season across the top of every league page, one tile a game, as in
 * BS Football: both schools' marks and the score, green for a win, red for a
 * loss, a ring on the game up next. A played game opens its box score. Phones
 * get the menu button at the left and the feedback button at the right.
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
      <button onClick={onMenuToggle} aria-label="Toggle menu" aria-expanded={menuOpen}
        className="flex shrink-0 items-center justify-center border-r border-[var(--border)] bg-[var(--surface)] px-3 transition-colors hover:bg-[var(--surface-2)] md:hidden">
        <svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <line x1="3" y1="5" x2="17" y2="5" /><line x1="3" y1="10" x2="17" y2="10" /><line x1="3" y1="15" x2="17" y2="15" />
        </svg>
      </button>
      <div className="hidden shrink-0 items-center gap-2 border-r border-[var(--border)] pl-3 pr-3 text-xs text-[var(--text-sec)] sm:flex">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" /> W</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" /> L</span>
      </div>

      <div className="no-scrollbar flex min-w-0 flex-1 snap-x snap-mandatory overflow-x-auto sm:snap-none">
        {games.map(game => {
          const home = index.programsById.get(game.homeId), away = index.programsById.get(game.awayId);
          if (!home || !away) return null;
          const userHome = game.homeId === me;
          const us = userHome ? game.homeScore : game.awayScore, them = userHome ? game.awayScore : game.homeScore;
          const won = us > them;
          const tone = !game.played ? 'bg-[var(--surface)]' : won ? 'bg-green-100 ticker-win' : 'bg-red-100 ticker-loss';
          const row = (program: Program, score: number, mine: boolean, winner: boolean) => (
            <span className={`flex w-full items-center justify-between gap-1 ${game.played && !winner ? 'opacity-50' : ''}`}>
              <span className="flex items-center gap-1">
                <Badge program={program} size={20} />
                <span className={`text-[10px] font-bold ${mine ? 'text-blue-600' : ''}`}>{program.abbreviation}</span>
              </span>
              <span className="font-mono text-[10px] font-bold">{game.played ? score : ''}</span>
            </span>
          );
          const body = (
            <>
              {game.played && (
                <span className={`absolute right-0 top-0 rounded-bl px-0.5 text-[8px] font-black ${won ? 'bg-green-200 text-green-700' : 'bg-red-200 text-red-700'}`}>{won ? 'W' : 'L'}</span>
              )}
              {row(away, game.awayScore, !userHome, game.awayScore > game.homeScore)}
              {row(home, game.homeScore, userHome, game.homeScore > game.awayScore)}
            </>
          );
          const cls = `relative flex min-w-[72px] shrink-0 snap-center flex-col items-center gap-px border-r border-[var(--border)] px-2 py-1 font-bold last:border-r-0 ${tone} ${game.id === nextId ? 'ring-2 ring-inset ring-blue-500' : ''}`;
          const title = `${game.kind ? 'Postseason' : `Week ${game.week}`}: ${away.school} at ${home.school}`;
          return game.played
            ? <Link key={game.id} href={`/league/game/${game.id}`} title={title} className={`${cls} transition-all hover:brightness-95`}>{body}</Link>
            : <div key={game.id} title={title} className={cls}>{body}</div>;
        })}
      </div>

      {/* Right-edge fade: a hint on phones that the strip scrolls. */}
      <div className="relative w-0 shrink-0 sm:hidden" aria-hidden="true">
        <div className="pointer-events-none absolute bottom-0 right-0 top-0 z-10 w-6 bg-gradient-to-l from-[var(--bg)] to-transparent" />
      </div>

      <div className="flex shrink-0 items-center gap-2 border-l border-[var(--border)] px-2 sm:px-3">
        {loading ? null : user ? (
          <>
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[9px] font-bold text-white">{user.email?.[0]?.toUpperCase() ?? '?'}</span>
            <button onClick={() => void signOut()} className="hidden whitespace-nowrap text-[9px] text-[var(--text-sec)] transition-colors hover:text-[var(--text)] sm:inline">Sign Out</button>
          </>
        ) : (
          <>
            <Link href="/login" className="hidden items-center whitespace-nowrap px-2 py-1.5 text-xs font-semibold text-[var(--text)] transition-colors hover:text-blue-600 sm:inline-flex">Sign In</Link>
            <Link href="/login?mode=up" className="inline-flex items-center whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700">
              Sign Up<span className="hidden sm:inline">&nbsp;Free</span>
            </Link>
          </>
        )}
      </div>
      {/* Phones: one tap to the feedback form (the sidebar's entry is inside the drawer). */}
      <button onClick={() => openFeedback()} aria-label="Feedback & questions" title="Feedback & questions"
        className="flex w-11 shrink-0 items-center justify-center border-l border-[var(--border)] bg-[var(--surface)] text-blue-600 transition-colors hover:bg-[var(--surface-2)] md:hidden">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <path d="M12 7v3M12 13h.01" />
        </svg>
      </button>
    </div>
  );
}
