'use client';

import { POSITIONS } from '@bs/sport-football/types';
import { useLeagueStore } from '@/lib/store/leagueStore';
import type { CollegePlayer } from '@/lib/league/types';

/** Your program's 85 players by position, in depth-chart order. */
export default function RosterPage() {
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  const program = league && index?.programsById.get(league.meta.userProgramId);
  if (!league || !index || !program) return null;
  const mine = index.rosterByProgram.get(program.id) ?? [];
  const real = mine.filter(p => p.real).length;

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Roster</h1>
      <p className="mt-1 text-sm text-[var(--text-sec)]">
        {mine.length} players, best first at each position. The top of each list dresses for games; an injured player sits out. {real} are from the real roster.
      </p>
      <div className="mt-6 space-y-6">
        {POSITIONS.map(position => {
          const players = program.depthChart[position].map(id => index.playersById.get(id)).filter((p): p is CollegePlayer => !!p);
          return (
            <section key={position}>
              <h2 className="mb-2 text-sm font-bold">{position} <span className="text-xs font-normal text-[var(--text-sec)]">{players.length}</span></h2>
              <div className="overflow-x-auto rounded-xl border bg-[var(--surface)]" style={{ borderColor: 'var(--border)' }}>
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[var(--text-sec)]">
                      <th className="px-3 py-2 font-semibold">Player</th>
                      <th className="px-3 py-2 font-semibold">Pos</th>
                      <th className="px-3 py-2 font-semibold">Class</th>
                      <th className="px-3 py-2 font-semibold">Ht / Wt</th>
                      <th className="px-3 py-2 font-semibold">From</th>
                      <th className="px-3 py-2 text-right font-semibold">Stars</th>
                      <th className="px-3 py-2 text-right font-semibold">OVR</th>
                      <th className="px-3 py-2 text-right font-semibold">POT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {players.map(p => (
                      <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                        <td className="px-3 py-2 font-semibold">
                          {p.firstName} {p.lastName}
                          {p.injury && p.injury.weeksLeft > 0 && (
                            <span className="ml-2 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--surface-2)', color: 'var(--red)' }}>
                              {p.injury.type} · out {p.injury.weeksLeft} wk
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-sec)]">{p.subPosition ?? p.position}</td>
                        <td className="px-3 py-2">{p.classYear}</td>
                        <td className="px-3 py-2 text-[var(--text-sec)]">{p.height} / {p.weight}</td>
                        <td className="px-3 py-2 text-[var(--text-sec)]">{p.homeState}</td>
                        <td className="px-3 py-2 text-right">{p.stars}</td>
                        <td className="px-3 py-2 text-right font-bold">{p.ratings.overall}</td>
                        <td className="px-3 py-2 text-right text-[var(--text-sec)]">{p.potential}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
