'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { FINALIST, FIRST_TEAM, PLAYER_OF_THE_YEAR, SECOND_TEAM, awardRaces, type AwardRace } from '@/lib/league/awards';
import { Badge, HubTabs, Panel, ProgramLink, RANKING_TABS } from '@/components/league/parts';
import type { AwardRow } from '@/lib/league/types';
import { useLeague, type LeagueView } from '@/lib/store/leagueStore';

const RACE_EMOJI: Record<string, string> = { [PLAYER_OF_THE_YEAR]: '🏆', 'Best quarterback': '🎯', 'Best running back': '🏃', 'Best receiver': '🙌' };

/** The numbers behind a candidate's place, in his position's terms. */
function statLine({ player, stats: s }: AwardRace['entries'][number]): string {
  const n = (v: number | undefined) => v ?? 0;
  switch (player.position) {
    case 'QB': return `${n(s?.passYards).toLocaleString()} pass yds / ${n(s?.passTDs)} TD / ${n(s?.interceptions)} INT`;
    case 'RB': return `${n(s?.rushYards).toLocaleString()} rush yds / ${n(s?.rushTDs)} TD`;
    case 'WR': case 'TE': return `${n(s?.receptions)} rec / ${n(s?.receivingYards).toLocaleString()} yds / ${n(s?.receivingTDs)} TD`;
    case 'CB': case 'S': return `${n(s?.tackles)} tkl / ${n(s?.defensiveINTs)} INT / ${n(s?.passDeflections)} PD`;
    default: return `${n(s?.tackles)} tkl / ${n(s?.sacks)} sacks / ${n(s?.tacklesForLoss)} TFL`;
  }
}

/** One award's candidates, best first, each with a bar against the leader: BS Football's award race card. */
function RaceCard({ index, race }: { index: LeagueView; race: AwardRace }) {
  const title = <span className="flex items-center gap-2"><span aria-hidden="true">{RACE_EMOJI[race.title] ?? '🛡️'}</span> {race.title}</span>;
  if (!race.entries.length) {
    return <Panel title={title}><div className="py-6 text-center text-sm text-[var(--text-sec)]">No qualified candidates yet.</div></Panel>;
  }
  const scores = race.entries.map(e => e.score), top = Math.max(...scores), low = Math.min(...scores), range = top - low || 1;
  return (
    <Panel title={title} action={<span className="text-[10px] text-[var(--text-sec)]">{race.note}</span>}>
      <div className="space-y-1.5">
        {race.entries.map((e, i) => {
          const program = e.player.teamId ? index.programs.get(e.player.teamId) : undefined;
          return (
            <div key={e.player.id} className="flex min-w-0 items-center gap-2">
              <div className="w-5 shrink-0 text-right text-xs font-bold tabular-nums text-[var(--text-sec)]">{i + 1}</div>
              {program && <Badge program={program} size={32} />}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Link href={`/league/player/${e.player.id}`} className={`truncate text-sm font-bold transition-colors hover:text-blue-600 ${e.player.teamId === index.user.id ? 'text-blue-600' : ''}`}>{e.player.firstName} {e.player.lastName}</Link>
                  <span className="shrink-0 text-[10px] text-[var(--text-sec)]">{e.player.subPosition ?? e.player.position}</span>
                  {program && <span className="hidden shrink-0 text-[10px] text-[var(--text-sec)] sm:inline">{program.abbreviation}</span>}
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  <div className={`h-full rounded-full ${i === 0 ? 'bg-amber-500' : 'bg-blue-500/60'}`} style={{ width: `${Math.max(4, Math.round(((e.score - low) / range) * 100))}%` }} />
                </div>
                <div className="mt-0.5 truncate text-[10px] text-[var(--text-sec)]">{statLine(e)}</div>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function Winner({ index, row, showAward }: { index: LeagueView; row: AwardRow; showAward?: boolean }) {
  const p = index.players.get(row.playerId);
  const program = index.programs.get(row.programId);
  return (
    <li className={`flex flex-wrap items-baseline gap-x-2 border-t border-[var(--border)] py-2 text-sm first:border-t-0 ${row.programId === index.user.id ? 'text-blue-600' : ''}`}>
      {showAward && <span className="w-full text-xs text-[var(--text-sec)] sm:w-56">{row.award}</span>}
      {p ? <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link> : <span>A former player</span>}
      <span className="text-xs text-[var(--text-sec)]">{p?.subPosition ?? p?.position}</span>
      {program && <ProgramLink program={program} className="text-[var(--text-sec)]" />}
    </li>
  );
}

/** During the season, who is ahead for each award; after the national championship, who won. */
export default function AwardsPage() {
  const index = useLeague();
  const league = index?.league;
  const awards = league?.meta.postseason?.awards;
  const races = useMemo(() => (league && !awards ? awardRaces(league) : []), [league, awards]);
  if (!index || !league) return null;

  if (!awards) {
    const started = races.some(r => r.entries.length > 0);
    return (
      <div className="mx-auto max-w-6xl">
        <HubTabs tabs={RANKING_TABS} current="/league/awards" />
        <div className="mb-5">
          <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Award Race</h1>
          <p className="mt-1 text-xs text-[var(--text-sec)]">Season {league.meta.season} · Week {Math.max(1, league.meta.week)} · Live ranking; the leaders change after every week. Awards are handed out after the national championship.</p>
        </div>
        {started ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{races.map(race => <RaceCard key={race.title} index={index} race={race} />)}</div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
            <div className="mb-3 text-3xl" aria-hidden="true">🏆</div>
            <h3 className="mb-1 text-lg font-black">Award races begin once Week 1 games complete</h3>
            <p className="mx-auto max-w-md text-sm text-[var(--text-sec)]">Sim or play your first week and the rankings will fill in here.</p>
          </div>
        )}
      </div>
    );
  }

  const of = (award: string) => awards.filter(a => a.award === award);
  const teamAwards = new Set([PLAYER_OF_THE_YEAR, FINALIST, FIRST_TEAM, SECOND_TEAM]);
  const others = awards.filter(a => !teamAwards.has(a.award));
  const list = (title: string, rows: AwardRow[], showAward = false) => (
    <Panel title={title}>
      <ul>{rows.map((r, i) => <Winner key={`${r.award}${r.playerId}${i}`} index={index} row={r} showAward={showAward} />)}</ul>
    </Panel>
  );
  return (
    <div className="mx-auto max-w-6xl">
      <HubTabs tabs={RANKING_TABS} current="/league/awards" />
      <h1 className="mb-5 text-2xl font-black font-display tracking-tight leading-tight">{league.meta.season} Awards</h1>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {list(`🏆 ${PLAYER_OF_THE_YEAR}`, of(PLAYER_OF_THE_YEAR))}
          {list('Finalists', of(FINALIST))}
        </div>
        {list('Best at Each Position and in Each Conference', others, true)}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {list(FIRST_TEAM, of(FIRST_TEAM))}
          {list(SECOND_TEAM, of(SECOND_TEAM))}
        </div>
      </div>
    </div>
  );
}
