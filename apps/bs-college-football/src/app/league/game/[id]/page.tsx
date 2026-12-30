'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { PlayerStats } from '@bs/sport-football/types';
import { Badge, Panel, ProgramLink, border, card } from '@/components/league/parts';
import { useLeague, type LeagueView } from '@/lib/store/leagueStore';
import type { BoxScore, GameTeamLine, Program } from '@/lib/league/types';

const KIND = { pass: 'passing', rush: 'rushing', rec: 'receiving' } as const;
type Line = Partial<PlayerStats>;
type Column = [string, (s: Line) => number | string];
const n = (v: number | undefined) => v ?? 0;
const TABLES: { title: string; has: (s: Line) => boolean; sort: (s: Line) => number; columns: Column[] }[] = [
  { title: 'Passing', has: s => n(s.passAttempts) > 0, sort: s => n(s.passYards),
    columns: [['C/ATT', s => `${n(s.passCompletions)}/${n(s.passAttempts)}`], ['YDS', s => n(s.passYards)], ['TD', s => n(s.passTDs)], ['INT', s => n(s.interceptions)]] },
  { title: 'Rushing', has: s => n(s.rushAttempts) > 0, sort: s => n(s.rushYards),
    columns: [['CAR', s => n(s.rushAttempts)], ['YDS', s => n(s.rushYards)], ['TD', s => n(s.rushTDs)]] },
  { title: 'Receiving', has: s => n(s.receptions) > 0, sort: s => n(s.receivingYards),
    columns: [['REC', s => n(s.receptions)], ['YDS', s => n(s.receivingYards)], ['TD', s => n(s.receivingTDs)]] },
  { title: 'Defense', has: s => n(s.tackles) + n(s.sacks) + n(s.defensiveINTs) > 0, sort: s => n(s.tackles) + n(s.sacks) * 2 + n(s.defensiveINTs) * 3,
    columns: [['TKL', s => n(s.tackles)], ['SACK', s => n(s.sacks)], ['INT', s => n(s.defensiveINTs)]] },
];

function TeamTotals({ index, program, line }: { index: LeagueView; program: Program; line: GameTeamLine }) {
  return (
    <div className="text-sm">
      <h3 className="text-xs font-bold text-[var(--text-sec)]">{program.abbreviation}</h3>
      <ul className="mt-1.5 space-y-1">
        {line.leaders.map(([id, kind, yards, tds]) => {
          const p = index.players.get(id);
          return (
            <li key={kind}>
              {p ? <Link href={`/league/player/${id}`} className="font-semibold hover:text-blue-600">{p.firstName[0]}. {p.lastName}</Link> : 'A former player'}
              <span className="text-xs text-[var(--text-sec)]"> {p?.position} · {yards} {KIND[kind]} yards{tds ? `, ${tds} TD` : ''}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-[var(--text-sec)]">{line.passYards} passing yards · {line.rushYards} rushing yards · {line.interceptions} interceptions thrown</p>
    </div>
  );
}

function PlayerTables({ index, program, box }: { index: LeagueView; program: Program; box: BoxScore }) {
  const lines = Object.entries(box.playerStats).filter(([id]) => index.players.get(id)?.teamId === program.id);
  return (
    <div>
      <h3 className="mb-2 font-bold">{program.school}</h3>
      <div className="space-y-3">
        {TABLES.map(table => {
          const rows = lines.filter(([, s]) => table.has(s)).sort((a, b) => table.sort(b[1]) - table.sort(a[1])).slice(0, 8);
          if (!rows.length) return null;
          return (
            <div key={table.title} className={`${card} overflow-x-auto`} style={border}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
                    <th className="px-3 py-2 font-bold">{table.title}</th>
                    {table.columns.map(([label]) => <th key={label} className="px-3 py-2 text-right font-semibold">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([id, s]) => {
                    const p = index.players.get(id)!;
                    return (
                      <tr key={id} className="border-t" style={border}>
                        <td className="px-3 py-1.5"><Link href={`/league/player/${id}`} className="hover:underline">{p.firstName} {p.lastName}</Link></td>
                        {table.columns.map(([label, get]) => <td key={label} className="px-3 py-1.5 text-right tabular-nums">{get(s)}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function GamePage() {
  const { id } = useParams<{ id: string }>();
  const index = useLeague();
  if (!index) return null;
  const game = index.league.games.find(g => g.id === id);
  if (!game) return <p className="text-sm text-[var(--text-sec)]">That game is not in this league.</p>;
  const home = index.programs.get(game.homeId)!, away = index.programs.get(game.awayId)!;
  const box = index.league.boxScores.find(b => b.id === game.id);
  const side = (p: Program, score: number) => (
    <div className="flex w-28 flex-col items-center gap-1 text-center sm:w-40">
      <Badge program={p} size={44} />
      {game.played && <span className="text-3xl font-black leading-none tabular-nums sm:text-4xl">{score}</span>}
      <ProgramLink program={p} className="max-w-full truncate text-xs font-bold text-[var(--text-sec)]" />
    </div>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Panel className="text-center">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-sec)]">{game.played ? 'Final' : 'Not played yet'}</p>
        <div className="mt-2 flex items-center justify-center gap-4 sm:gap-8">
          {side(away, game.awayScore)}
          <span className="text-2xl font-black text-[var(--text-sec)]" aria-hidden="true">{game.played ? '\u2014' : '@'}</span>
          {side(home, game.homeScore)}
        </div>
        <p className="mt-3 text-xs text-[var(--text-sec)]">
          {game.kind ? game.label : `Week ${game.week} · ${game.conference ? 'Conference game' : 'Non-conference game'}`} · {game.neutral ? 'Neutral site' : `At ${home.school}`}
        </p>
      </Panel>

      {game.played && game.home && game.away && (
        <Panel>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-widest">Key Performers</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TeamTotals index={index} program={away} line={game.away} />
            <TeamTotals index={index} program={home} line={game.home} />
          </div>
        </Panel>
      )}

      {box ? (
        <>
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Scoring summary</h2>
            <ul className={`${card} divide-y text-sm`} style={border}>
              {box.scoringPlays.filter(s => s.points > 0).map((s, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2" style={border}>
                  <span className="w-16 shrink-0 text-xs text-[var(--text-sec)]">{s.quarter > 4 ? 'OT' : `Q${s.quarter}`} {s.timeLeft}</span>
                  <span className="w-12 shrink-0 text-xs font-bold">{index.programs.get(s.teamId)?.abbreviation}</span>
                  <span className="min-w-0 flex-1">{s.description}</span>
                  <span className="shrink-0 tabular-nums text-[var(--text-sec)]">{s.score[0]}-{s.score[1]}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="grid gap-6 md:grid-cols-2">
            <PlayerTables index={index} program={away} box={box} />
            <PlayerTables index={index} program={home} box={box} />
          </section>
        </>
      ) : game.played ? (
        <p className="text-sm text-[var(--text-sec)]">Full box scores are kept for your own games. Other games keep the score, team totals and leaders shown above.</p>
      ) : null}
      <div className="flex justify-center">
        <Link href="/league" className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700">Back to Dashboard</Link>
      </div>
    </div>
  );
}
