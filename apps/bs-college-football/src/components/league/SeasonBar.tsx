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

  return (
    <section className="mb-6 rounded-xl border bg-[var(--surface)] p-4" style={{ borderColor: 'var(--border)' }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-sec)]">{eyebrow}</p>
          <p className="truncate text-lg font-extrabold">{headline}</p>
          {lastText && !offseason && <p className="truncate text-sm text-[var(--text-sec)]">{lastText}</p>}
          {offseason && league.meta.phase === 'offseason' && <p className="text-sm text-[var(--text-sec)]">Next: {offseason}</p>}
          {result && (
            <p className="mt-1 text-sm" role="status" aria-live="polite">
              {result.text}{' '}
              <Link href={result.href} className="font-semibold underline">{result.link}</Link>
            </p>
          )}
          {preseason && league.history.length > 0 && <p className="text-sm text-[var(--text-sec)]">A new season. Check your depth chart before week 1.</p>}
        </div>
        {!done && !offseason && (
          <div className="flex flex-wrap gap-2">
            {next && (
              <Link href="/league/live" className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>
                Play live
              </Link>
            )}
            <button onClick={() => void sim()} disabled={simming}
              className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'var(--accent)' }}>
              {simming ? 'Simulating…' : 'Sim week'}
            </button>
            <button onClick={() => void sim(true)} disabled={simming}
              className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-60" style={{ borderColor: 'var(--border)' }}>
              Sim to end of season
            </button>
          </div>
        )}
        {offseason && (
          <button onClick={() => void advance()} disabled={simming}
            className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'var(--accent)' }}>
            {simming ? 'Working…' : 'Continue'}
          </button>
        )}
        {done && stage && (
          <button onClick={() => void advance()} disabled={simming}
            className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'var(--accent)' }}>
            {simming ? 'Simulating…' : 'Play next round'}
          </button>
        )}
      </div>
    </section>
  );
}
