'use client';

import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import type { Program } from '@/lib/league/types';
import { periodText } from './Scoreboard';

/** The plays shown so far, newest first, in a card like BS Football's Play-by-Play tab. */
export function PlayFeed({ events, home, away }: { events: PlayEvent[]; home: Program; away: Program }) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="border-b border-[var(--border)] px-4 py-2">
        <h2 className="inline-block border-b-2 border-blue-600 pb-1 text-xs font-bold uppercase tracking-wider text-blue-600">Play-by-Play</h2>
      </div>
      {!events.length ? <p className="px-4 py-6 text-center text-sm text-[var(--text-sec)]">The play-by-play starts at kickoff.</p> : (
        <ol className="max-h-[28rem] divide-y divide-[var(--border)] overflow-y-auto text-sm">
          {[...events].reverse().map(e => (
            <li key={e.id} className={`flex gap-3 px-4 py-2 ${e.isScoring ? 'bg-green-500/10' : ''}`}>
              <span className="w-28 shrink-0 whitespace-nowrap text-[11px] tabular-nums text-[var(--text-sec)]">
                {periodText(e.quarter)}{e.quarter <= 4 ? ` ${e.timeStr}` : ''} · <span className="font-bold">{(e.possession === 'home' ? home : away).abbreviation}</span>
              </span>
              <span className={`min-w-0 flex-1 text-xs leading-relaxed ${e.isScoring ? 'font-semibold' : ''}`}>{e.description}</span>
              {e.isScoring && <span className="shrink-0 text-xs font-bold tabular-nums">{e.awayScore}-{e.homeScore}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
