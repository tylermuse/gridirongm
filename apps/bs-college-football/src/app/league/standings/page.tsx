'use client';

import { Badge, ProgramLink, QuickNav, STANDINGS_TABS, SegLinks } from '@/components/league/parts';
import { useLeague } from '@/lib/store/leagueStore';
import type { Standing } from '@/lib/league/types';

const EMPTY = { wins: 0, losses: 0, conferenceWins: 0, conferenceLosses: 0, pointsFor: 0, pointsAgainst: 0 };
const pct = (w: number, l: number) => (w + l ? w / (w + l) : 0);

export default function StandingsPage() {
  const index = useLeague();
  if (!index) return null;
  const conferences = [...new Set(index.league.programs.map(p => p.conference))];
  // Your conference first, then the rest by size.
  const size = (c: string) => index.league.programs.filter(p => p.conference === c).length;
  conferences.sort((a, b) => Number(b === index.user.conference) - Number(a === index.user.conference) || size(b) - size(a) || a.localeCompare(b));

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-full">
          <QuickNav current="/league/standings" />
          <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Standings &amp; Schedule</h1>
        </div>
        <SegLinks items={STANDINGS_TABS} current="/league/standings" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {conferences.map(conference => {
        const rows = index.league.programs.filter(p => p.conference === conference)
          .map(p => ({ p, s: (index.standings.get(p.id) ?? EMPTY) as Omit<Standing, 'programId' | 'season'> }))
          .sort((a, b) => pct(b.s.conferenceWins, b.s.conferenceLosses) - pct(a.s.conferenceWins, a.s.conferenceLosses)
            || pct(b.s.wins, b.s.losses) - pct(a.s.wins, a.s.losses)
            || (b.s.pointsFor - b.s.pointsAgainst) - (a.s.pointsFor - a.s.pointsAgainst)
            || a.p.school.localeCompare(b.p.school));
        return (
          <section key={conference} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
            <h2 className={`mb-4 text-lg font-bold ${conference === index.user.conference ? 'text-blue-600' : ''}`}>{conference}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[26rem] text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--text-sec)]">
                    <th className="pb-2 pr-2 font-bold">Team</th>
                    <th className="px-2 pb-2 text-right font-bold">Conf</th>
                    <th className="px-2 pb-2 text-right font-bold">W</th>
                    <th className="px-2 pb-2 text-right font-bold">L</th>
                    <th className="px-2 pb-2 text-right font-bold">PCT</th>
                    <th className="px-2 pb-2 text-right font-bold">PF</th>
                    <th className="px-2 pb-2 text-right font-bold">PA</th>
                    <th className="pb-2 pl-2 text-right font-bold">Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, s }, i) => {
                    const diff = s.pointsFor - s.pointsAgainst;
                    return (
                      <tr key={p.id} className={`border-t border-[var(--border)] transition-colors hover:bg-[var(--surface-2)] ${p.id === index.user.id ? 'border-l-4 border-l-blue-600 bg-blue-50 font-semibold text-blue-600' : ''}`}>
                        <td className="py-1.5 pr-2">
                          <span className="flex items-center gap-2">
                            <span className="w-4 text-[10px] text-[var(--text-sec)]">{i + 1}</span>
                            <Badge program={p} size={22} />
                            <ProgramLink program={p} className={p.id === index.user.id ? 'text-blue-600' : ''} />
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{s.conferenceWins}-{s.conferenceLosses}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{s.wins}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{s.losses}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-xs">{pct(s.wins, s.losses).toFixed(3).replace(/^0/, '')}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{s.pointsFor}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{s.pointsAgainst}</td>
                        <td className={`py-1.5 pl-2 text-right tabular-nums ${diff > 0 ? 'text-green-600' : diff < 0 ? 'text-red-600' : ''}`}>{diff > 0 ? '+' : ''}{diff}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      </div>
      <p className="mt-3 text-xs text-[var(--text-sec)]">Ordered by conference record, then overall record, then point difference.</p>
    </div>
  );
}
