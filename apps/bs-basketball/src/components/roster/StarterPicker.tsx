'use client';

import { OvrChip } from './RosterCells';
import { fullName, notes, type RosterRow } from './rosterRow';

/** "Who starts at PG?" The whole roster, natural fits first. One tap changes the lineup. */
export function StarterPicker({ slot, rows, readOnly, note, onStart, onDone }: {
  slot: string;
  rows: RosterRow[];
  readOnly: boolean;
  note: string | null;
  onStart: (id: string) => void;
  onDone?: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-bold leading-tight">Who starts at {slot}?</h3>
          <p className="text-xs text-[var(--text-sec)] mt-1">Natural {slot}s first, then everyone else by rating. Anyone can start anywhere.</p>
        </div>
        {onDone && <button onClick={onDone} className="shrink-0 h-11 sm:h-9 px-3 rounded-lg bg-[var(--surface-2)] text-sm font-semibold hover:bg-[var(--border)]">Done</button>}
      </div>
      {note && <p role="status" className="text-xs font-semibold rounded-lg px-3 py-2 bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]">{note}</p>}
      <ul className="border-b border-[var(--border)]">
        {rows.map(r => {
          const on = r.spot === slot;
          const n = notes(r).filter(t => !t.startsWith('Re-sign'));
          return (
            <li key={r.p.id} className="border-t border-[var(--border)]">
              <button
                onClick={() => onStart(r.p.id)}
                disabled={readOnly || on}
                aria-pressed={on}
                className={`w-full min-h-12 flex items-center gap-2.5 px-2 py-1.5 text-left ${on ? 'bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]' : 'enabled:hover:bg-[var(--surface-2)]'}`}
              >
                <OvrChip value={r.p.ratings.overall} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{fullName(r.p)}</span>
                  <span className="block text-xs text-[var(--text-sec)]">
                    {r.p.sportData.position}{r.fit && `, ${r.fit.tier} fit`}{!on && (r.starter ? `, starts at ${r.spot}` : r.spot === 'Out' ? ', not playing' : `, ${r.spot} man`)}
                    {n.length > 0 && <span className="text-red-600"> · {n.join(' · ')}</span>}
                  </span>
                </span>
                {(on || !readOnly) && <span className={`shrink-0 text-xs font-semibold ${on ? 'text-[var(--text-sec)]' : 'text-[var(--accent)]'}`}>{on ? 'Starting' : r.starter ? 'Swap' : 'Start'}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
