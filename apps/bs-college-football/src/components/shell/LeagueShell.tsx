'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { openFeedback } from '@bs/core/feedback/client';
import { APP_VERSION } from '@/lib/config';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { ScheduleTicker } from '@/components/league/ScheduleTicker';
import { SeasonBar } from '@/components/league/SeasonBar';
import { Badge } from '@/components/league/parts';
import { recordText, useLeagueStore } from '@/lib/store/leagueStore';
import type { LeaguePhase } from '@/lib/league/types';

/** Pages in the league, grouped as in BS Football's sidebar. The depth chart is a tab on Roster. */
const NAV_SECTIONS: { label: string; items: { href: string; label: string; icon: string }[] }[] = [
  {
    label: 'League',
    items: [
      { href: '/league', label: 'Dashboard', icon: '🏟️' },
      { href: '/league/schedule', label: 'Schedule', icon: '📅' },
      { href: '/league/standings', label: 'Standings', icon: '📊' },
      { href: '/league/rankings', label: 'Top 25', icon: '📈' },
      { href: '/league/playoff', label: 'Playoff', icon: '🏆' },
      { href: '/league/news', label: 'News', icon: '📰' },
      { href: '/league/awards', label: 'Awards', icon: '🏅' },
    ],
  },
  {
    label: 'Team',
    items: [
      { href: '/league/roster', label: 'Roster', icon: '👥' },
      { href: '/league/staff', label: 'Coaching Staff', icon: '🧑‍💼' },
      { href: '/league/nil', label: 'NIL Money', icon: '💰' },
    ],
  },
  {
    label: 'Players',
    items: [
      { href: '/league/recruits', label: 'Recruits', icon: '🔭' },
      { href: '/league/signing-day', label: 'Signing Day', icon: '✍️' },
      { href: '/league/portal', label: 'Transfer Portal', icon: '🔄' },
      { href: '/league/draft', label: 'Draft Class', icon: '🎯' },
    ],
  },
  {
    label: 'Other',
    items: [
      { href: '/league/offseason', label: 'Offseason', icon: '🗓️' },
      { href: '/league/settings', label: 'Settings', icon: '⚙️' },
    ],
  },
];

const PHASE_LABELS: Record<LeaguePhase, string> = {
  preseason: 'Preseason',
  regular: 'Regular Season',
  postseason: 'Postseason',
  offseason: 'Offseason',
  departures: 'Offseason',
  portal: 'Transfer Portal',
  development: 'Offseason',
  incoming: 'Signing Day',
};

const luminance = (hex: string) =>
  (0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)) / 255;

/**
 * The school's colour for the active menu item, as BS Football tints its menu
 * with the team's. A colour too pale to read on white (a yellow, a white)
 * gives way to the school's second colour, then to the plain text colour.
 */
function teamVars(primary: string, secondary: string): CSSProperties {
  const ink = luminance(primary) <= 0.6 ? primary : luminance(secondary) <= 0.6 ? secondary : '#1a2332';
  return { '--team-primary': ink, '--team-primary-light': `${ink}1a` } as CSSProperties;
}

/**
 * The frame around every league page, laid out as BS Football's: a full-height
 * sidebar (a drawer on phones), then the season's scores, the bar that moves
 * the season on, and the page.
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
  if (!league || !index || !program) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-2xl font-black font-display tracking-tight">No league open</h1>
        <p className="mt-2 text-[var(--text-sec)]">Leagues are saved in the browser they were started in.</p>
        <Link href="/" className="mt-4 inline-block font-semibold text-blue-600 hover:underline">Pick a program or open a league</Link>
      </main>
    );
  }

  const week = Math.max(1, league.meta.week);
  const sidebar = (
    <aside className="flex h-[100dvh] w-[260px] min-w-[260px] shrink-0 flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] md:sticky md:top-0 md:overflow-visible">
      <div className="border-b border-[var(--border)] p-4">
        <Link href="/" className="block text-xl font-extrabold tracking-tight">
          <span className="text-blue-600">BS</span>
          <span className="text-[var(--text-sec)]"> College Football</span>
        </Link>
      </div>

      <div className="border-b border-[var(--border)] p-4">
        <div className="mb-1 flex items-center gap-2">
          <Badge program={program} size={36} />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold">{program.school}</div>
            <div className="truncate text-xs text-[var(--text-sec)]">{program.nickname}</div>
          </div>
        </div>
        <div className="mt-2 text-xs text-[var(--text-sec)]">{recordText(index.standingByProgram.get(program.id))}</div>
      </div>

      <div className="border-b border-[var(--border)] p-3 text-xs text-[var(--text-sec)]">
        Season {league.meta.season} · Week {week} · <span style={{ color: 'var(--team-primary)' }}>{PHASE_LABELS[league.meta.phase] ?? league.meta.phase}</span>
      </div>

      {/* Phones: the whole drawer scrolls, and the account and league controls come first, where a thumb finds them. */}
      <nav aria-label="League" className="order-1 flex-none p-2 md:order-none md:min-h-0 md:flex-1 md:overflow-y-auto">
        {NAV_SECTIONS.map(section => (
          <div key={section.label} className="mb-2">
            <div className="px-3 pb-1 pt-2 text-[9px] font-bold uppercase tracking-widest text-[var(--text-sec)]/50">{section.label}</div>
            {section.items.map(item => {
              const active = pathname === item.href || (item.href === '/league/roster' && pathname === '/league/depth');
              return (
                <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
                  className={`mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active
                    ? 'bg-[var(--team-primary-light)] text-[var(--team-primary)]'
                    : 'text-[var(--text-sec)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'}`}>
                  <span className="text-base" aria-hidden="true">{item.icon}</span>
                  <span className="flex-1">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="order-1 space-y-1 px-2 pb-2 md:order-none">
        <button onClick={() => { setOpen(false); openFeedback(); }}
          className="flex w-full items-center gap-3 rounded-lg bg-blue-600/10 px-3 py-2.5 text-left text-blue-700 transition-colors hover:bg-blue-600/20">
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-tight">Feedback &amp; questions</span>
            <span className="mt-0.5 block text-[11px] leading-tight text-blue-700/70">Report a bug, suggest an idea, ask</span>
          </span>
        </button>
      </div>

      {!authLoading && (
        <div className="border-b border-[var(--border)] p-3 md:border-b-0 md:border-t">
          {user ? (
            <>
              <div className="mb-2 flex items-center gap-2">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                  {user.email?.[0]?.toUpperCase() ?? '?'}
                </div>
                <div className="min-w-0 flex-1 truncate text-xs font-medium">{user.email}</div>
              </div>
              <button onClick={() => void signOut()}
                className="min-h-10 w-full rounded-lg bg-[var(--surface-2)] py-1 text-center text-sm text-[var(--text-sec)] transition-colors hover:text-[var(--text)] md:min-h-0 md:rounded md:text-[10px]">
                Sign Out
              </button>
            </>
          ) : (
            <Link href="/login?mode=up"
              className="flex min-h-10 w-full items-center justify-center rounded-lg bg-blue-600 py-2 text-sm font-bold text-white transition-colors hover:bg-blue-700 md:min-h-0">
              Sign Up Free
            </Link>
          )}
        </div>
      )}

      {/* Footer, as BS Football's: the saved leagues and a new one. Both are on the home page. */}
      <div className="border-b border-[var(--border)] p-3 md:border-b-0 md:border-t">
        <div className="flex gap-1">
          {[['/', 'Your Leagues'], ['/#pick', 'New League']].map(([href, label]) => (
            <Link key={label} href={href}
              className="flex min-h-10 flex-1 items-center justify-center rounded-lg bg-[var(--surface-2)] py-1.5 text-sm font-medium text-[var(--text-sec)] transition-colors hover:text-[var(--text)] md:min-h-0 md:text-xs">
              {label}
            </Link>
          ))}
        </div>
        <div className="hidden py-1 text-center text-[9px] text-[var(--text-sec)]/40 md:block">v{APP_VERSION}</div>
      </div>
    </aside>
  );

  return (
    <div className="flex min-h-screen" style={teamVars(program.primaryColor, program.secondaryColor)}>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setOpen(false)} />}

      {/* Always there on wide screens; a drawer on phones. */}
      <div className="hidden md:block">{sidebar}</div>
      <div role="dialog" aria-label="Menu" aria-hidden={!open}
        className={`fixed inset-y-0 left-0 z-50 transform transition-transform duration-200 ease-in-out md:hidden ${open ? 'translate-x-0' : 'invisible -translate-x-full'}`}>
        {sidebar}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* The scores (with the phone menu button) and the top bar stay at the top together. */}
        <div className="sticky top-0 z-20">
          <ScheduleTicker onMenuToggle={() => setOpen(!open)} menuOpen={open} />
          {/* On the live game the bar has no buttons: "Sim Week" would play the game being watched. */}
          <SeasonBar hideActions={pathname === '/league/live'} />
          {error && <p role="alert" className="bg-red-600 px-3 py-2 text-xs text-white sm:text-sm md:px-6">{error}</p>}
        </div>
        {/* Phones: clear the bottom action bar, whatever its height right now. */}
        <main className="flex-1 overflow-auto p-3 pb-[calc(var(--action-bar-h,0px)+1rem)] sm:pb-6 md:p-6">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
