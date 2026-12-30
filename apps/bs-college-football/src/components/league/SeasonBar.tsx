'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MobileActionBar, type BarAction } from '@/components/shell/MobileActionBar';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { lastOffseasonResult, nextOffseasonLabel } from '@/lib/league/offseason';
import { nextPostseasonLabel } from '@/lib/league/postseason';
import { REGULAR_SEASON_WEEKS } from '@/lib/league/types';

/**
 * Where the season stands, the next game, and the buttons that move it on. Shown at the top of every league page.
 * `hideActions` leaves the buttons out: on the live game, "Sim Week" would play the game being watched.
 */
export function SeasonBar({ hideActions = false }: { hideActions?: boolean }) {
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  const sim = useLeagueStore(s => s.sim);
  const advance = useLeagueStore(s => s.advance);
  const simming = useLeagueStore(s => s.simming);
  const [pressed, setPressed] = useState<string | null>(null);
  if (!league || !index) return null;

  const me = league.meta.userProgramId;
  const standing = index.standingByProgram.get(me);
  const record = `${standing?.wins ?? 0}-${standing?.losses ?? 0}`;
  const done = league.meta.week >= REGULAR_SEASON_WEEKS;
  const nextWeek = league.meta.week + 1;
  const next = index.gamesByWeek.get(nextWeek)?.find(g => g.homeId === me || g.awayId === me);
  const last = [...(index.gamesByProgram.get(me) ?? [])].reverse().find(g => g.played);
  const name = (id: string) => index.programsById.get(id)?.school ?? '';

  let nextText = 'Open week';
  if (next) nextText = next.homeId === me ? `vs ${name(next.awayId)}` : `at ${name(next.homeId)}`;
  let lastText = '';
  if (last) {
    const home = last.homeId === me;
    const us = home ? last.homeScore : last.awayScore, them = home ? last.awayScore : last.homeScore;
    lastText = `Last game: ${us > them ? 'won' : 'lost'} ${us}-${them} ${home || last.neutral ? 'vs' : 'at'} ${name(home ? last.awayId : last.homeId)}`;
  }

  const stage = nextPostseasonLabel(league.meta);
  const champion = league.meta.postseason?.championId;
  const offseason = nextOffseasonLabel(league.meta);
  const result = offseason ? lastOffseasonResult(league) : null;
  const preseason = league.meta.week === 0 && league.meta.phase === 'preseason';
  const gamesLeft = (index.gamesByProgram.get(me) ?? []).filter(g => !g.played && !g.kind).length;

  // As BS Football's top bar: the phase on the left, a line of detail under it, the buttons on the right.
  let phase = `Week ${nextWeek} · Regular Season`;
  let phone = `Wk ${nextWeek}/${REGULAR_SEASON_WEEKS} · ${record}`;
  let banner = `Week ${nextWeek} of ${REGULAR_SEASON_WEEKS} · Record: ${record} · ${gamesLeft} game${gamesLeft === 1 ? '' : 's'} remaining · Next: ${nextText}`;
  if (offseason) {
    phase = `${league.meta.season} Offseason`;
    phone = `Offseason · Next: ${offseason}`;
    banner = league.meta.phase === 'offseason' && champion ? `${name(champion)} are national champions · Next: ${offseason}` : `Next: ${offseason}`;
  } else if (done) {
    phase = 'Postseason';
    phone = `Postseason · ${record}`;
    banner = `Record: ${record} · Next: ${stage ?? 'the postseason'}`;
  } else if (preseason && league.history.length > 0) {
    banner += ' · A new season. Check your depth chart before week 1.';
  } else if (lastText) {
    banner += ` · ${lastText}`;
  }

  const busy = (key: string) => simming && pressed === key;
  const run = (key: string, action: () => Promise<void>) => { setPressed(key); void action(); };
  const spinner = <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />;
  const button = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-40';
  const primary = `${button} bg-blue-600 text-white shadow-lg shadow-blue-600/20 hover:bg-blue-500`;
  const secondary = `${button} bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)]`;
  const liveDot = <span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white align-middle" />;

  // Phones: the same buttons, main one last (blue, under the thumb), in the bar at the bottom of the screen.
  const actions: BarAction[] = [];
  if (!hideActions) {
    if (!done && !offseason) {
      if (next) actions.push({ key: 'live', label: <>{liveDot}Live</>, variant: 'live', href: '/league/live', grow: 0.7 });
      actions.push(
        { key: 'season', label: 'Sim Season', variant: 'outline', onClick: () => run('season', () => sim(true)), busy: busy('season'), disabled: simming },
        { key: 'week', label: `Sim Wk ${nextWeek}`, variant: 'primary', onClick: () => run('week', () => sim()), busy: busy('week'), disabled: simming },
      );
    } else if (offseason) {
      actions.push({ key: 'advance', label: 'Continue', variant: 'primary', onClick: () => run('advance', advance), busy: busy('advance'), disabled: simming });
    } else if (stage) {
      actions.push({ key: 'advance', label: 'Play next round', variant: 'primary', onClick: () => run('advance', advance), busy: busy('advance'), disabled: simming });
    }
  }

  return (
    <>
      {/* The live game owns a phone's whole screen, so the bar is desktop-only there. */}
      <header className={`${hideActions ? 'hidden md:block' : ''} border-b border-[var(--border)] bg-[var(--surface)]`}>
        <div className="flex h-9 items-center justify-between gap-2 px-3 sm:h-14 md:px-6">
          <div className="flex min-w-0 items-center gap-2 text-sm text-[var(--text-sec)] sm:shrink-0">
            <span className="truncate text-xs font-semibold sm:hidden">{phone}</span>
            <span className="hidden sm:inline">{phase}</span>
          </div>
          {!hideActions && (
            <div className="hidden min-w-0 flex-wrap items-center justify-end gap-1 sm:flex md:gap-2">
              {!done && !offseason && (
                <>
                  {next && <Link href="/league/live" className={`${button} bg-red-600 text-white hover:bg-red-700`}>{liveDot}Watch Live</Link>}
                  <button onClick={() => run('week', () => sim())} disabled={simming} aria-busy={busy('week') || undefined} className={primary}>{busy('week') && spinner}Sim Week {nextWeek}</button>
                  <button onClick={() => run('season', () => sim(true))} disabled={simming} aria-busy={busy('season') || undefined} className={secondary}>{busy('season') && spinner}Sim Season</button>
                </>
              )}
              {offseason && <button onClick={() => run('advance', advance)} disabled={simming} aria-busy={busy('advance') || undefined} className={primary}>{busy('advance') && spinner}Continue</button>}
              {done && !offseason && stage && <button onClick={() => run('advance', advance)} disabled={simming} aria-busy={busy('advance') || undefined} className={primary}>{busy('advance') && spinner}Play next round</button>}
            </div>
          )}
        </div>
        <div className="hidden truncate border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--text-sec)] sm:block md:px-6">{banner}</div>
        {result && (
          <p className="border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--text)] md:px-6" role="status" aria-live="polite">
            {result.text}{' '}
            <Link href={result.href} className="font-semibold text-blue-600 hover:underline">{result.link}</Link>
          </p>
        )}
      </header>

      <MobileActionBar actions={actions} />
    </>
  );
}
