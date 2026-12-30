'use client';

import { useMemo } from 'react';
import { Badge, HubTabs, ProgramLink, RANKING_TABS, border, card } from '@/components/league/parts';
import { rankPrograms } from '@/lib/league/rankings';
import { recordText, useLeague } from '@/lib/store/leagueStore';

/** The Top 25: the poll early in the season, the committee's ranking from week 10, and the final ranking once the title games are played. */
export default function RankingsPage() {
  const index = useLeague();
  const ranking = useMemo(() => (index ? rankPrograms(index.league, { playersById: index.players }) : null), [index]);
  if (!index || !ranking) return null;
  const final = index.league.meta.postseason?.ranking;
  const order = final ?? ranking.order;
  const mine = order.indexOf(index.user.id) + 1;
  const title = final ? 'Final ranking' : ranking.kind === 'committee' ? 'Committee ranking' : index.league.meta.week === 0 ? 'Preseason Top 25' : 'Top 25';
  const note = final ? 'Set after the conference championships. The playoff field is seeded from it.'
    : ranking.kind === 'committee' ? 'From week 10 the committee ranks by record, strength of schedule and how well a team has played.'
    : 'Early in the season the ranking leans on each roster; by week 9 it is all results.';
  const rows = order.slice(0, 25).map(id => index.programs.get(id)!);
  return (
    <div className="mx-auto max-w-5xl">
      <HubTabs tabs={RANKING_TABS} current="/league/rankings" />
      <h1 className="text-2xl font-black font-display tracking-tight leading-tight">{title}</h1>
      <p className="mt-1 text-sm text-[var(--text-sec)]">{note} {index.user.school} is ranked {mine} of {order.length}.</p>
      <div className={`${card} mt-4 overflow-x-auto`} style={border}>
        <table className="w-full min-w-[22rem] text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
              <th className="px-3 py-2 font-bold">#</th>
              <th className="px-3 py-2 font-bold">Program</th>
              <th className="px-3 py-2 text-right font-bold">Record</th>
              <th className="px-3 py-2 text-right font-bold">Rating</th>
              <th className="px-3 py-2 text-right font-bold">Schedule</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id} className="border-t" style={{ ...border, background: p.id === index.user.id ? 'var(--accent-glow)' : undefined }}>
                <td className="px-3 py-2 font-bold tabular-nums">{i + 1}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2"><Badge program={p} size={22} /><ProgramLink program={p} className="font-semibold" />
                    <span className="hidden text-xs text-[var(--text-sec)] sm:inline">{p.conference}</span></span>
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{recordText(index.standings.get(p.id))}</td>
                <td className="px-3 py-2 text-right tabular-nums text-[var(--text-sec)]">{(ranking.power.get(p.id) ?? 0).toFixed(1)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-[var(--text-sec)]">{(ranking.schedule.get(p.id) ?? 0).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-[var(--text-sec)]">“Rating” is points better than an average team. “Schedule” is the average rating of the opponents played.</p>
    </div>
  );
}
