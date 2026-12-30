'use client';

import Link from 'next/link';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { lastOffseasonResult, nextOffseasonLabel } from '@/lib/league/offseason';
import { nextPostseasonLabel } from '@/lib/league/postseason';
import { REGULAR_SEASON_WEEKS } from '@/lib/league/types';

/** Where the season stands, the next game, and the buttons that move it on. Shown at the top of every league page. */
export function SeasonBar() {
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  const sim = useLeagueStore(s => s.sim);
  const advance = useLeagueStore(s => s.advance);
  const simming = useLeagueStore(s => s.simming);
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
  let eyebrow = `Week ${nextWeek} of ${REGULAR_SEASON_WEEKS} · ${record}`;
  let headline = nextText;
  if (offseason) {
    eyebrow = `${league.meta.season} offseason`;
    headline = league.meta.phase === 'offseason' && champion ? `${name(champion)} are national champions` : `Next: ${offseason}`;
  } else if (done) {
    eyebrow = `Postseason · ${record}`;
    headline = `Next: ${stage ?? 'the postseason'}`;
  }

  const primary = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg shadow-blue-600/20 transition-all duration-150 hover:bg-blue-500 active:scale-95 disabled:pointer-events-none disabled:opacity-40';
  const secondary = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition-all duration-150 hover:bg-[var(--border)] active:scale-95 disabled:pointer-events-none disabled:opacity-40';
  let detail = '';
  if (offseason && league.meta.phase === 'offseason') detail = `Next: ${offseason}`;
  else if (preseason && league.history.length > 0) detail = 'A new season. Check your depth chart before week 1.';
  else if (lastText && !offseason) detail = lastText;

  // Laid out as BS Football's top bar: where the season stands on the left, the buttons that move it on the right.
  return (
    <header className="border-b border-[var(--border)] bg-[var(--surface)]">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 md:px-6">
        <div className="min-w-0 text-sm text-[var(--text-sec)]">
          <p className="truncate">{eyebrow} · <span className="font-semibold text-[var(--text)]">{headline}</span></p>
          {detail && <p className="hidden truncate text-xs sm:block">{detail}</p>}
          {result && (
            <p className="text-xs text-[var(--text)]" role="status" aria-live="polite">
              {result.text}{' '}
              <Link href={result.href} className="font-semibold text-blue-600 hover:underline">{result.link}</Link>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1 md:gap-2">
          {!done && !offseason && (
            <>
              {next && (
                <Link href="/league/live" className={`${primary} !bg-red-600 !shadow-none hover:!bg-red-700`}>
                  <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
                  Play live
                </Link>
              )}
              <button onClick={() => void sim()} disabled={simming} className={primary}>{simming ? 'Simulating…' : 'Sim week'}</button>
              <button onClick={() => void sim(true)} disabled={simming} className={secondary}>Sim to end of season</button>
            </>
          )}
          {offseason && <button onClick={() => void advance()} disabled={simming} className={primary}>{simming ? 'Working…' : 'Continue'}</button>}
          {done && stage && <button onClick={() => void advance()} disabled={simming} className={primary}>{simming ? 'Simulating…' : 'Play next round'}</button>}
        </div>
      </div>
    </header>
  );
}
