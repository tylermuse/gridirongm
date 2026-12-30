'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Badge, GameRow, InjuryTag, ProgramLink, border, card } from '@/components/league/parts';
import { headlines } from '@/lib/league/news';
import { useLeague } from '@/lib/store/leagueStore';
import { NewsCard } from '@/components/league/NewsCard';

/** The league's front page: what is next, the buttons that move the season on, and the last week's scores. */
export default function LeagueHomePage() {
  const index = useLeague();
  const top = useMemo(() => (index ? headlines(index.league, 3) : []), [index]);
  if (!index) return null;

  const { league, user } = index;
  const mine = index.gamesByProgram.get(user.id) ?? [];
  const last = [...mine].reverse().find(g => g.played);
  const lastWeek = index.gamesByWeek.get(league.meta.week) ?? [];
  const hurt = [...index.players.values()].filter(p => p.teamId === user.id && p.injury && p.injury.weeksLeft > 0);
  const conference = [...index.programs.values()].filter(p => p.conference === user.conference)
    .map(p => ({ p, s: index.standings.get(p.id) }))
    .sort((a, b) => (b.s?.conferenceWins ?? 0) - (a.s?.conferenceWins ?? 0) || (b.s?.wins ?? 0) - (a.s?.wins ?? 0) || a.p.school.localeCompare(b.p.school));

  return (
    <div className="space-y-6">
      {last && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Your last game <span className="font-normal text-[var(--text-sec)]">Week {last.week}</span></h2>
          <div className="max-w-sm"><GameRow index={index} game={last} /></div>
          <Link href={`/league/game/${last.id}`} className="mt-2 inline-block text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>Box score</Link>
        </section>
      )}

      {top.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Headlines</h2>
          <ul className={`${card} divide-y`} style={border}>{top.map(item => <NewsCard key={item.id} item={item} />)}</ul>
          <Link href="/league/news" className="mt-2 inline-block text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>All the news</Link>
        </section>
      )}

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{user.conference}</h2>
          <ol className={`${card} divide-y text-sm`} style={border}>
            {conference.map(({ p, s }, i) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2" style={{ ...border, background: p.id === user.id ? 'var(--accent-glow)' : undefined }}>
                <span className="w-5 text-xs text-[var(--text-sec)]">{i + 1}</span>
                <Badge program={p} size={22} />
                <ProgramLink program={p} className="min-w-0 flex-1 truncate font-semibold" />
                <span className="tabular-nums text-[var(--text-sec)]">{s?.conferenceWins ?? 0}-{s?.conferenceLosses ?? 0}</span>
                <span className="w-10 text-right font-semibold tabular-nums">{s?.wins ?? 0}-{s?.losses ?? 0}</span>
              </li>
            ))}
          </ol>
          <Link href="/league/standings" className="mt-2 inline-block text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>All standings</Link>
        </div>
        <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Injuries <span className="font-normal text-[var(--text-sec)]">{hurt.length}</span></h2>
          {hurt.length ? (
            <ul className={`${card} divide-y text-sm`} style={border}>
              {hurt.map(p => (
                <li key={p.id} className="px-3 py-2" style={border}>
                  <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                  <span className="ml-2 text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position}</span>
                  <InjuryTag player={p} />
                </li>
              ))}
            </ul>
          ) : <p className={`${card} px-3 py-4 text-sm text-[var(--text-sec)]`} style={border}>Everyone is healthy.</p>}
        </div>
      </section>

      {lastWeek.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Week {league.meta.week} scores <span className="font-normal text-[var(--text-sec)]">{lastWeek.length} games</span></h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lastWeek.map(g => <GameRow key={g.id} index={index} game={g} />)}
          </div>
        </section>
      )}

      {league.meta.week === 0 && (
        <p className={`${card} px-4 py-4 text-sm text-[var(--text-sec)]`} style={border}>
          The season has not started. Set your depth chart, look over the schedule, then press “Sim week” above.
        </p>
      )}
    </div>
  );
}
