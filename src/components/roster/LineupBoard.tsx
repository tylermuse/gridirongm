'use client';

import type { Player } from '@/types';
import type { LineupSlot } from '@/lib/engine/lineup';
import { ratingBg, ratingColor, shortName } from './format';

export interface BoardSpot {
  slot: LineupSlot;
  player?: Player;
  next?: Player;
}

/** The formation as spots you press. Wide: laid out like the field. Phone: a list. */
export function LineupBoard({ spots, selected, onPick }: {
  spots: BoardSpot[];
  selected: string | null;
  onPick: (spot: string) => void;
}) {
  const at = (pos: string) => spots.filter(s => s.slot.pos === pos);
  const cb = at('CB');
  const units: { title: string; lines: BoardSpot[][] }[] = [
    { title: 'Defense', lines: [at('S'), [...cb.slice(0, 1), ...at('LB'), ...cb.slice(1)], at('DL')] },
    { title: 'Offense', lines: [[...at('OL'), ...at('TE')], [...at('WR').slice(0, 1), ...at('QB'), ...at('WR').slice(1)], at('RB')] },
    { title: 'Special Teams', lines: [[...at('K'), ...at('P')]] },
  ];
  const out = (p?: Player) => !!p?.injury && p.injury.weeksLeft > 0 && !p.playingThroughInjury;
  const below = (s: BoardSpot) => out(s.player)
    ? <span className="text-red-600 font-semibold">Hurt, {s.player!.injury!.weeksLeft}w</span>
    : s.next ? <>Next: {s.next.lastName} {s.next.ratings.overall}</> : 'No backup';
  const rating = (p?: Player) => (
    <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${p ? `${ratingBg(p.ratings.overall)} ${ratingColor(p.ratings.overall)}` : 'text-red-600'}`}>{p?.ratings.overall ?? '–'}</span>
  );

  return (
    <div className="space-y-4">
      {units.map(u => (
        <section key={u.title} aria-label={u.title}>
          <h3 className="text-sm font-bold mb-2">{u.title}</h3>
          <div className="hidden sm:flex flex-col gap-2">
            {u.lines.filter(l => l.length > 0).map((line, i) => (
              <div key={i} className="flex justify-center gap-2">
                {line.map(s => (
                  <button
                    key={s.slot.label}
                    onClick={() => onPick(s.slot.label)}
                    aria-pressed={selected === s.slot.label}
                    className={`flex-[0_1_132px] min-w-0 text-left rounded-lg border px-2 py-1.5 transition-colors ${
                      selected === s.slot.label ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="flex items-center justify-between text-xs font-bold text-[var(--text-sec)]">{s.slot.label}{rating(s.player)}</span>
                    <span className="block text-sm font-semibold truncate mt-1">{s.player ? shortName(s.player) : 'Empty'}</span>
                    <span className="block text-xs text-[var(--text-sec)] truncate">{below(s)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <ul className="sm:hidden border-b border-[var(--border)]">
            {u.lines.flat().map(s => (
              <li key={s.slot.label} className="border-t border-[var(--border)]">
                <button onClick={() => onPick(s.slot.label)} className="w-full min-h-14 flex items-center gap-3 py-1.5 text-left">
                  <span className="w-11 shrink-0 text-center rounded bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 text-xs font-bold py-1">{s.slot.label}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">{s.player ? `${s.player.firstName} ${s.player.lastName}` : 'Empty'}</span>
                    <span className="block text-xs text-[var(--text-sec)] truncate">{below(s)}</span>
                  </span>
                  {rating(s.player)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
