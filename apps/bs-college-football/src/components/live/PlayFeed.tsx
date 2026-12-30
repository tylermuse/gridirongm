'use client';

import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import type { Program } from '@/lib/league/types';
import { periodText } from './Scoreboard';

/** The plays shown so far, newest first. */
export function PlayFeed({ events, home, away }: { events: PlayEvent[]; home: Program; away: Program }) {
  if (!events.length) return <p className="text-sm text-[var(--text-sec)]">The play-by-play starts at kickoff.</p>;
  return (
    <ol className="max-h-[28rem] divide-y overflow-y-auto rounded-xl border bg-[var(--surface)] text-sm" style={{ borderColor: 'var(--border)' }}>
      {[...events].reverse().map(e => (
        <li key={e.id} className="flex gap-3 px-3 py-2" style={{ borderColor: 'var(--border)' }}>
          <span className="w-20 shrink-0 text-xs tabular-nums text-[var(--text-sec)]">
            {periodText(e.quarter)}{e.quarter <= 4 ? ` ${e.timeStr}` : ''} · {(e.possession === 'home' ? home : away).abbreviation}
          </span>
          <span className={`min-w-0 flex-1 ${e.isScoring ? 'font-semibold' : ''}`}>{e.description}</span>
          {e.isScoring && <span className="shrink-0 tabular-nums text-[var(--text-sec)]">{e.awayScore}-{e.homeScore}</span>}
        </li>
      ))}
    </ol>
  );
}
