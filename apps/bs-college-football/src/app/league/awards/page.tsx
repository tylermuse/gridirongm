'use client';

import Link from 'next/link';
import { FINALIST, FIRST_TEAM, PLAYER_OF_THE_YEAR, SECOND_TEAM } from '@/lib/league/awards';
import { ProgramLink, border, card } from '@/components/league/parts';
import type { AwardRow } from '@/lib/league/types';
import { useLeague, type LeagueView } from '@/lib/store/leagueStore';

function Winner({ index, row, showAward }: { index: LeagueView; row: AwardRow; showAward?: boolean }) {
  const p = index.players.get(row.playerId);
  const program = index.programs.get(row.programId);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 px-3 py-2 text-sm" style={{ ...border, background: row.programId === index.user.id ? 'var(--accent-glow)' : undefined }}>
      {showAward && <span className="w-full text-xs text-[var(--text-sec)] sm:w-56">{row.award}</span>}
      {p ? <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link> : <span>A former player</span>}
      <span className="text-xs text-[var(--text-sec)]">{p?.subPosition ?? p?.position}</span>
      {program && <ProgramLink program={program} className="text-[var(--text-sec)]" />}
    </li>
  );
}

/** The season's awards, handed out after the national championship. */
export default function AwardsPage() {
  const index = useLeague();
  if (!index) return null;
  const awards = index.league.meta.postseason?.awards;
  if (!awards) {
    return (
      <>
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Awards</h1>
        <p className={`${card} mt-4 px-4 py-4 text-sm text-[var(--text-sec)]`} style={border}>Awards are handed out after the national championship.</p>
      </>
    );
  }
  const of = (award: string) => awards.filter(a => a.award === award);
  const teamAwards = new Set([PLAYER_OF_THE_YEAR, FINALIST, FIRST_TEAM, SECOND_TEAM]);
  const others = awards.filter(a => !teamAwards.has(a.award));
  const list = (title: string, rows: AwardRow[], showAward = false) => (
    <section>
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{title}</h2>
      <ul className={`${card} divide-y`} style={border}>{rows.map((r, i) => <Winner key={`${r.award}${r.playerId}${i}`} index={index} row={r} showAward={showAward} />)}</ul>
    </section>
  );
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black font-display tracking-tight leading-tight">{index.league.meta.season} awards</h1>
      {list(PLAYER_OF_THE_YEAR, of(PLAYER_OF_THE_YEAR))}
      {list('Finalists', of(FINALIST))}
      {list('Best at each position and in each conference', others, true)}
      <div className="grid gap-6 lg:grid-cols-2">
        {list(FIRST_TEAM, of(FIRST_TEAM))}
        {list(SECOND_TEAM, of(SECOND_TEAM))}
      </div>
    </div>
  );
}
