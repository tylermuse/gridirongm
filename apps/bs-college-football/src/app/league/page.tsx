'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { POSITIONS } from '@bs/sport-football/types';
import { loadCurrentLeague } from '@/lib/league/session';
import type { CollegePlayer, LeagueState } from '@/lib/league/types';

/**
 * The open league: your program and its roster. Schedules, games and
 * everything else arrive in later items; this page exists so a created league
 * is something you can see.
 */
export default function LeaguePage() {
  // undefined = still loading, null = no league in this browser.
  const [league, setLeague] = useState<LeagueState | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    loadCurrentLeague()
      .then(l => { if (active) setLeague(l); })
      .catch(err => { console.error('[league] load failed', err); if (active) setLeague(null); });
    return () => { active = false; };
  }, []);

  const program = league?.programs.find(p => p.id === league.meta.userProgramId);
  const roster = useMemo(() => {
    if (!league || !program) return [];
    const byId = new Map(league.players.map(p => [p.id, p]));
    return POSITIONS.map(position => ({
      position,
      players: program.depthChart[position].map(id => byId.get(id)).filter((p): p is CollegePlayer => !!p),
    }));
  }, [league, program]);

  if (league === undefined) {
    return <main className="mx-auto max-w-5xl px-4 py-10 text-sm text-[var(--text-sec)]">Loading your league…</main>;
  }
  if (!league || !program) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-2xl font-extrabold">No league here yet</h1>
        <p className="mt-2 text-[var(--text-sec)]">Leagues are saved in the browser they were started in.</p>
        <Link href="/" className="mt-4 inline-block font-semibold hover:underline" style={{ color: 'var(--accent)' }}>Pick a program</Link>
      </main>
    );
  }

  const realCount = league.players.filter(p => p.teamId === program.id && p.real).length;
  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-8">
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-sec)]">{league.meta.season} season · Preseason</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{program.school} {program.nickname}</h1>
      <p className="mt-1 text-sm text-[var(--text-sec)]">
        {program.conference} · {roster.reduce((n, g) => n + g.players.length, 0)} players · {realCount} from the real roster
      </p>
      <p className="mt-4 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-2)' }}>
        Games are not built yet. This is your roster as the league begins, best player first at each position.
      </p>

      <div className="mt-6 space-y-6">
        {roster.map(group => (
          <section key={group.position}>
            <h2 className="mb-2 text-sm font-bold">{group.position} <span className="text-xs font-normal text-[var(--text-sec)]">{group.players.length}</span></h2>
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
                  {group.players.map(p => (
                    <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                      <td className="px-3 py-2 font-semibold">{p.firstName} {p.lastName}</td>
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
        ))}
      </div>
    </main>
  );
}
