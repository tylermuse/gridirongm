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

/** The score, the clock and the down. `at` is the last play shown; null before kickoff. */
export function Scoreboard({ home, away, at, final }: { home: Program; away: Program; at: PlayEvent | null; final: boolean }) {
  const offense = at?.possession === 'home' ? home : away, defense = at?.possession === 'home' ? away : home;
  const side = (p: Program, score: number, hasBall: boolean) => (
    <div className="flex min-w-0 items-center gap-2">
      <Badge program={p} size={36} />
      <span className="min-w-0 flex-1 truncate font-bold">{p.school}</span>
      {hasBall && !final && <span aria-label="has the ball" title="Has the ball" className="text-xs">🏈</span>}
      <span className="text-3xl font-extrabold tabular-nums">{score}</span>
    </div>
  );
  let status = 'Not started';
  if (final) status = at && at.quarter > 4 ? `Final (${periodText(at.quarter)})` : 'Final';
  else if (at) status = at.quarter > 4 ? periodText(at.quarter) : `${periodText(at.quarter)} · ${at.timeStr}`;
  const down = at && !final && at.down >= 1 && at.down <= 4
    ? `${ORDINALS[at.down - 1]} & ${at.yardsToGo <= 0 ? 'goal' : at.yardsToGo} at ${spotText(at.fieldPos, offense, defense)}`
    : '';
  return (
    <section className="rounded-xl border bg-[var(--surface)] p-4" style={{ borderColor: 'var(--border)' }}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-xs font-bold uppercase tracking-wide text-[var(--text-sec)]">
        <span>{status}</span>
        <span className="normal-case tracking-normal">{down}</span>
      </div>
      <div className="space-y-2">
        {side(away, at?.awayScore ?? 0, at?.possession === 'away')}
        {side(home, at?.homeScore ?? 0, at?.possession === 'home')}
      </div>
    </section>
  );
}
