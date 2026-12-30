'use client';

import { Badge, ProgramLink, border, card } from '@/components/league/parts';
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
    <div className="space-y-6">
      <h1 className="-mb-4 text-2xl font-extrabold tracking-tight">Standings</h1>
      <p className="text-sm text-[var(--text-sec)]">Ordered by conference record, then overall record, then point difference.</p>
      {conferences.map(conference => {
        const rows = index.league.programs.filter(p => p.conference === conference)
          .map(p => ({ p, s: (index.standings.get(p.id) ?? EMPTY) as Omit<Standing, 'programId' | 'season'> }))
          .sort((a, b) => pct(b.s.conferenceWins, b.s.conferenceLosses) - pct(a.s.conferenceWins, a.s.conferenceLosses)
            || pct(b.s.wins, b.s.losses) - pct(a.s.wins, a.s.losses)
            || (b.s.pointsFor - b.s.pointsAgainst) - (a.s.pointsFor - a.s.pointsAgainst)
            || a.p.school.localeCompare(b.p.school));
        return (
          <section key={conference}>
            <h2 className="mb-2 text-sm font-bold">{conference}</h2>
            <div className={`${card} overflow-x-auto`} style={border}>
              <table className="w-full min-w-[26rem] text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--text-sec)]">
                    <th className="px-3 py-2 font-semibold">Program</th>
                    <th className="px-3 py-2 text-right font-semibold">Conf</th>
                    <th className="px-3 py-2 text-right font-semibold">Overall</th>
                    <th className="px-3 py-2 text-right font-semibold">PF</th>
                    <th className="px-3 py-2 text-right font-semibold">PA</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, s }) => (
                    <tr key={p.id} className="border-t" style={{ ...border, background: p.id === index.user.id ? 'var(--accent-glow)' : undefined }}>
                      <td className="px-3 py-2"><span className="flex items-center gap-2"><Badge program={p} size={22} /><ProgramLink program={p} className="font-semibold" /></span></td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.conferenceWins}-{s.conferenceLosses}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{s.wins}-{s.losses}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text-sec)]">{s.pointsFor}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text-sec)]">{s.pointsAgainst}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
