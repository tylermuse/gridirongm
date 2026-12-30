'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { openFeedback } from '@bs/core/feedback/client';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { SeasonBar } from '@/components/league/SeasonBar';
import { useLeagueStore } from '@/lib/store/leagueStore';

/** Pages in the league. Each step of the build adds its own here. */
const NAV: { href: string; label: string }[] = [
  { href: '/league', label: 'Dashboard' },
  { href: '/league/roster', label: 'Roster' },
  { href: '/league/depth', label: 'Depth chart' },
  { href: '/league/recruits', label: 'Recruits' },
  { href: '/league/signing-day', label: 'Signing day' },
  { href: '/league/portal', label: 'Transfer portal' },
  { href: '/league/nil', label: 'NIL money' },
  { href: '/league/staff', label: 'Coaching staff' },
  { href: '/league/schedule', label: 'Schedule' },
  { href: '/league/standings', label: 'Standings' },
  { href: '/league/rankings', label: 'Top 25' },
  { href: '/league/playoff', label: 'Playoff' },
  { href: '/league/news', label: 'News' },
  { href: '/league/awards', label: 'Awards' },
  { href: '/league/offseason', label: 'Offseason' },
  { href: '/league/draft', label: 'Draft class' },
];

function readableOn(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#111827' : '#ffffff';
}

/**
 * The frame around every league page: a sidebar on wide screens, a drawer on
 * phones. On a phone the account and league controls are at the top of the
 * drawer, where a thumb finds them, as in BS Football.
 */
export function LeagueShell({ children }: { children: ReactNode }) {
  const status = useLeagueStore(s => s.status);
  const load = useLeagueStore(s => s.load);
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  const error = useLeagueStore(s => s.error);
  const { user, loading: authLoading, signOut } = useSubscription();
  const pathname = usePathname();
  // The drawer remembers which page it was opened on, so going to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (on: boolean) => setOpenOn(on ? pathname : null);

  useEffect(() => { if (status === 'idle') void load(); }, [status, load]);

  const program = league && index?.programsById.get(league.meta.userProgramId);
  if (status === 'idle' || status === 'loading') {
    return <main className="mx-auto max-w-5xl px-4 py-10 text-sm text-[var(--text-sec)]">Loading your league…</main>;
  }
  if (!league || !program) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-2xl font-extrabold">No league open</h1>
        <p className="mt-2 text-[var(--text-sec)]">Leagues are saved in the browser they were started in.</p>
        <Link href="/" className="mt-4 inline-block font-semibold hover:underline" style={{ color: 'var(--accent)' }}>Pick a program or open a league</Link>
      </main>
    );
  }

  const account = authLoading ? null : user ? (
    <div className="text-sm">
      <p className="truncate text-[var(--text-sec)]">{user.email}</p>
      <button onClick={() => void signOut()} className="mt-1 font-semibold hover:underline">Sign out</button>
    </div>
  ) : (
    <Link href="/login?mode=up" className="block rounded-lg px-3 py-2.5 text-center text-sm font-semibold text-white" style={{ background: 'var(--accent)' }}>
      Sign Up Free
    </Link>
  );
  const leagueControls = (
    <div className="space-y-1 text-sm">
      <Link href="/" className="block rounded-lg px-3 py-2.5 font-semibold hover:bg-[var(--surface-2)]">Your leagues</Link>
      <button onClick={() => openFeedback()} className="block w-full rounded-lg px-3 py-2.5 text-left font-semibold hover:bg-[var(--surface-2)]">Feedback &amp; questions</button>
    </div>
  );
  const nav = (
    <nav aria-label="League" className="space-y-1">
      {NAV.map(item => {
        const active = pathname === item.href;
        return (
          <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
            className={`block rounded-lg px-3 py-2.5 text-sm font-semibold ${active ? 'text-white' : 'hover:bg-[var(--surface-2)]'}`}
            style={active ? { background: 'var(--accent)' } : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
  const programCard = (
    <div className="rounded-xl p-3" style={{ background: program.primaryColor, color: readableOn(program.primaryColor), boxShadow: `inset 0 -4px 0 ${program.secondaryColor}` }}>
      <p className="truncate text-base font-extrabold">{program.school}</p>
      <p className="truncate text-xs opacity-80">{program.nickname} · {league.meta.season} season</p>
    </div>
  );

  return (
    <div className="mx-auto flex max-w-6xl gap-6 px-4 pb-28 pt-4 md:pt-6">
      {/* Wide screens: a sidebar that stays put. */}
      <aside className="sticky top-20 hidden h-[calc(100vh-6rem)] w-56 shrink-0 flex-col gap-4 md:flex">
        {programCard}
        {nav}
        <div className="mt-auto space-y-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          {leagueControls}
          {/* Signed out, the one Sign Up Free button is in the top bar. */}
          {user && <div className="px-3">{account}</div>}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Phones: the program and a menu button. */}
        <div className="mb-4 flex items-center gap-3 md:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border bg-[var(--surface)]" style={{ borderColor: 'var(--border)' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="min-w-0 flex-1">{programCard}</div>
        </div>
        {error && <p className="mb-4 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-2)', color: 'var(--red)' }}>{error}</p>}
        {/* Not on the live game: "Sim week" would play the game being watched. */}
        {pathname !== '/league/live' && <SeasonBar />}
        {children}
      </div>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div role="dialog" aria-label="Menu" className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto bg-[var(--surface)] p-4 shadow-xl">
            <div className="space-y-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              {account}
              {leagueControls}
            </div>
            {nav}
          </div>
        </div>
      )}
    </div>
  );
}
