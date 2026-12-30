'use client';

import Link from 'next/link';
import { POSITIONS } from '@bs/sport-football/types';
import { recordText, type LeagueView } from '@/lib/store/leagueStore';
import { classLabel, type CollegePlayer, type Game, type Program } from '@/lib/league/types';

export const card = 'rounded-xl border bg-[var(--surface)]';
export const border = { borderColor: 'var(--border)' };

function readableOn(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#111827' : '#ffffff';
}

/** A coloured tile with the abbreviation: a program's identity without a logo. */
export function Badge({ program, size = 32 }: { program: Program; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-md font-extrabold"
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.3), background: program.primaryColor, color: readableOn(program.primaryColor), boxShadow: `inset 0 -3px 0 ${program.secondaryColor}` }}
    >
      {program.abbreviation}
    </span>
  );
}

/** "Hamstring · out 2 wk" beside a hurt player's name. Nothing when he is healthy. */
export function InjuryTag({ player }: { player: CollegePlayer }) {
  if (!player.injury || player.injury.weeksLeft <= 0) return null;
  return (
    <span className="ml-2 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--surface-2)', color: 'var(--red)' }}>
      {player.injury.type} · out {player.injury.weeksLeft} wk
    </span>
  );
}

export function ProgramLink({ program, className = '' }: { program: Program; className?: string }) {
  return <Link href={`/league/program/${program.id}`} className={`hover:underline ${className}`}>{program.school}</Link>;
}

/** One program's games: week, opponent, and the result or "Open week". */
export function ScheduleList({ index, programId }: { index: LeagueView; programId: string }) {
  const mine = index.gamesByProgram.get(programId) ?? [];
  const byWeek = new Map(mine.map(g => [g.week, g]));
  // The 14 weeks of the regular season, then only the postseason weeks this program played in.
  const weeks = [...Array.from({ length: 14 }, (_, i) => i + 1), ...mine.filter(g => g.week > 14).map(g => g.week)];
  return (
    <ul className={`${card} divide-y`} style={border}>
      {weeks.map(week => {
        const g = byWeek.get(week);
        if (!g) {
          return (
            <li key={week} className="flex items-center gap-3 px-3 py-2.5 text-sm text-[var(--text-sec)]" style={border}>
              <span className="w-14 shrink-0 text-xs font-semibold">Week {week}</span>Open week
            </li>
          );
        }
        const home = g.homeId === programId;
        const opponent = index.programs.get(home ? g.awayId : g.homeId)!;
        const us = home ? g.homeScore : g.awayScore, them = home ? g.awayScore : g.homeScore;
        return (
          <li key={week} className="flex items-center gap-3 px-3 py-2.5 text-sm" style={border}>
            <span className="w-14 shrink-0 text-xs font-semibold text-[var(--text-sec)]">{g.kind ? (g.kind === 'bowl' ? 'Bowl' : g.kind === 'title' ? 'Title' : `Rd ${g.round}`) : `Week ${week}`}</span>
            <span className="w-5 shrink-0 text-xs text-[var(--text-sec)]">{g.neutral ? 'vs' : home ? 'vs' : 'at'}</span>
            <Badge program={opponent} size={26} />
            <span className="min-w-0 flex-1 truncate">
              <ProgramLink program={opponent} className="font-semibold" />
              <span className="ml-2 hidden text-xs text-[var(--text-sec)] sm:inline">{recordText(index.standings.get(opponent.id))}{g.rivalry ? ' · rivalry' : g.conference ? '' : ' · non-conference'}</span>
            </span>
            {g.played ? (
              <Link href={`/league/game/${g.id}`} className="shrink-0 font-semibold hover:underline">
                <span style={{ color: us > them ? 'var(--green)' : 'var(--red)' }}>{us > them ? 'W' : 'L'}</span> {us}-{them}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** A program's 85 players by position, in depth-chart order. */
export function RosterTables({ index, program }: { index: LeagueView; program: Program }) {
  return (
    <div className="space-y-6">
      {POSITIONS.map(position => {
        const players = program.depthChart[position].map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p);
        return (
          <section key={position}>
            <h3 className="mb-2 text-sm font-bold">{position} <span className="text-xs font-normal text-[var(--text-sec)]">{players.length}</span></h3>
            <div className={`${card} overflow-x-auto`} style={border}>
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
                    <tr key={p.id} className="border-t" style={border}>
                      <td className="px-3 py-2 font-semibold">
                        <Link href={`/league/player/${p.id}`} className="hover:underline">{p.firstName} {p.lastName}</Link>
                        <InjuryTag player={p} />
                      </td>
                      <td className="px-3 py-2 text-[var(--text-sec)]">{p.subPosition ?? p.position}</td>
                      <td className="px-3 py-2">{classLabel(p.classYear)}</td>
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
  );
}

/** "Away 21, Home 35" with badges, linking to the box score when the game has been played. */
export function GameRow({ index, game }: { index: LeagueView; game: Game }) {
  const home = index.programs.get(game.homeId)!, away = index.programs.get(game.awayId)!;
  const side = (p: Program, score: number, won: boolean) => (
    <span className={`flex min-w-0 items-center gap-2 ${game.played && !won ? 'text-[var(--text-sec)]' : ''}`}>
      <Badge program={p} size={24} /><span className="truncate font-semibold">{p.school}</span>
      {game.played && <span className="ml-auto font-bold tabular-nums">{score}</span>}
    </span>
  );
  const body = (
    <span className="grid gap-1">
      {side(away, game.awayScore, game.awayScore > game.homeScore)}
      {side(home, game.homeScore, game.homeScore > game.awayScore)}
    </span>
  );
  return game.played
    ? <Link href={`/league/game/${game.id}`} className={`${card} block p-3 text-sm hover:bg-[var(--surface-2)]`} style={border}>{body}</Link>
    : <div className={`${card} p-3 text-sm`} style={border}>{body}</div>;
}
