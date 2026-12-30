'use client';

import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import { Badge } from '@/components/league/parts';
import type { Program } from '@/lib/league/types';

const ORDINALS = ['1st', '2nd', '3rd', '4th'];

/** Where the ball is, in words: "own 25", "Boise State 12", "midfield". */
export function spotText(fieldPos: number, offense: Program, defense: Program): string {
  if (fieldPos === 50) return 'midfield';
  return fieldPos < 50 ? `${offense.abbreviation} ${fieldPos}` : `${defense.abbreviation} ${100 - fieldPos}`;
}

export function periodText(quarter: number): string {
  if (quarter <= 4) return `Q${quarter}`;
  return quarter === 5 ? 'OT' : `${quarter - 4}OT`;
}

/** A colour that reads on the page: a school's near-white or near-black primary gives way to its second colour. */
function ink(p: Program): string {
  const lum = (hex: string) => (0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)) / 255;
  return lum(p.primaryColor) > 0.75 ? p.secondaryColor : p.primaryColor;
}

/**
 * The score bug, laid out as BS Football's: away on the left, the clock in the
 * middle, home on the right, then the down and the last play. `at` is the last
 * play shown; null before kickoff.
 */
export function Scoreboard({ home, away, at, final, live, lastPlay }: { home: Program; away: Program; at: PlayEvent | null; final: boolean; live?: boolean; lastPlay?: string | null }) {
  const offense = at?.possession === 'home' ? home : away, defense = at?.possession === 'home' ? away : home;
  const showDown = !!at && !final && at.down >= 1 && at.down <= 4;
  const dot = (p: Program, on: boolean) => on && !final && <span aria-label="has the ball" title="Has the ball" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: ink(p) }} />;
  const score = (p: Program, n: number) => <span className="team-color-text text-2xl font-black tabular-nums" style={{ color: ink(p) }}>{n}</span>;
  const name = (p: Program) => <span className="hidden min-w-0 truncate text-sm font-bold sm:inline">{p.school}</span>;
  return (
    <div>
      <div className={`overflow-hidden border border-[var(--border)] bg-[var(--surface)] ${showDown || lastPlay ? 'rounded-t-xl' : 'rounded-xl'}`}>
        <div className="flex items-stretch">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-4 py-2.5">
            <Badge program={away} size={32} />
            {name(away)}
            {score(away, at?.awayScore ?? 0)}
            {dot(away, at?.possession === 'away')}
          </div>
          <div className="flex min-w-[90px] flex-col items-center justify-center border-x border-[var(--border)] px-4">
            {final ? (
              <span className="text-xs font-bold uppercase text-[var(--text-sec)]">{at && at.quarter > 4 ? `Final (${periodText(at.quarter)})` : 'Final'}</span>
            ) : at ? (
              <>
                <span className="text-[10px] font-bold uppercase text-[var(--text-sec)]">{periodText(at.quarter)}</span>
                {at.quarter <= 4 && <span className="font-mono text-sm font-bold tabular-nums">{at.timeStr}</span>}
              </>
            ) : <span className="text-[10px] font-bold uppercase text-[var(--text-sec)]">Not started</span>}
            {!final && live && (
              <span className="flex items-center gap-1 text-[9px] font-bold text-red-500"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />LIVE</span>
            )}
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5 px-4 py-2.5">
            {dot(home, at?.possession === 'home')}
            {score(home, at?.homeScore ?? 0)}
            {name(home)}
            <Badge program={home} size={32} />
          </div>
        </div>
      </div>
      {showDown && (
        <div className={`flex items-center gap-3 border-x border-[var(--border)] bg-[var(--surface-2)] px-4 py-1.5 text-xs ${lastPlay ? '' : 'rounded-b-xl border-b'}`}>
          <span className="font-bold">{ORDINALS[at.down - 1]} &amp; {at.yardsToGo <= 0 ? 'Goal' : at.yardsToGo}</span>
          <span className="text-[var(--text-sec)]">at</span>
          <span className="font-semibold">{spotText(at.fieldPos, offense, defense)}</span>
          <div className="relative ml-2 hidden h-1.5 w-24 overflow-hidden rounded-full bg-[var(--border)] sm:block" aria-hidden="true">
            <div className="absolute top-0 h-full w-1.5 -translate-x-1/2 rounded-full" style={{ left: `${at.possession === 'home' ? at.fieldPos : 100 - at.fieldPos}%`, backgroundColor: ink(offense) }} />
            <div className="absolute bottom-0 left-1/2 top-0 w-px bg-[var(--text-sec)] opacity-30" />
          </div>
        </div>
      )}
      {lastPlay && (
        <div className="rounded-b-xl border border-t-0 border-[var(--border)] bg-[var(--surface)] px-4 py-2">
          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-sec)]">{lastPlay}</p>
        </div>
      )}
    </div>
  );
}
