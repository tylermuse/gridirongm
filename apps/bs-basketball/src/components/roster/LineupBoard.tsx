'use client';

import { useState } from 'react';
import type { BasketballPosition } from '@bs/sport-basketball';
import { OvrChip } from './RosterCells';
import { fullName, notes, type RosterRow } from './rosterRow';

const TITLES: Record<BasketballPosition, string> = { PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward', C: 'Center' };
const MUTED = 'text-[var(--text-sec)]';

/** The five spots with who is behind each starter, then the bench in order. Press a spot, or drag one player onto another. */
export function LineupBoard({ spots, bench, misfits, selected, canEdit, onPick, onOpen, onMove, onDropSpot, onDropBench }: {
  spots: { slot: BasketballPosition; row?: RosterRow; behind: RosterRow[] }[];
  bench: RosterRow[];
  /** Starters outside their position group. */
  misfits: ReadonlySet<string>;
  selected: string | null;
  canEdit: boolean;
  onPick: (slot: BasketballPosition) => void;
  onOpen: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onDropSpot: (id: string, slot: number) => void;
  onDropBench: (id: string, targetId: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drag = (id: string | undefined, key: string, drop: (id: string) => void) => (canEdit ? {
    draggable: !!id,
    onDragStart: (e: React.DragEvent) => { if (!id) return; e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; setDragging(id); },
    onDragEnd: () => { setDragging(null); setOver(null); },
    onDragOver: (e: React.DragEvent) => { if (dragging && dragging !== id) { e.preventDefault(); if (over !== key) setOver(key); } },
    onDragLeave: () => setOver(o => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (dragging) drop(dragging); setDragging(null); setOver(null); },
  } : {});
  const ring = (key: string) => (over === key ? 'ring-2 ring-[var(--accent)]' : '');
  const step = 'h-11 sm:h-8 px-2.5 rounded-md border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:pointer-events-none';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-2.5 gap-y-5">
        {spots.map(({ slot, row, behind }, i) => {
          const off = !!row && misfits.has(row.p.id);
          const n = row ? notes(row) : [];
          return (
            <section key={slot} aria-label={TITLES[slot]} className="min-w-0 space-y-2">
              <h3 className="text-sm font-bold">{TITLES[slot]}</h3>
              <button
                onClick={() => onPick(slot)}
                aria-pressed={selected === slot}
                {...drag(row?.p.id, slot, id => onDropSpot(id, i))}
                className={`w-full text-left rounded-xl border p-2.5 transition-colors ${ring(slot)} ${dragging === row?.p.id && dragging ? 'opacity-40' : ''} ${selected === slot ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}
              >
                {row ? (
                  <>
                    <span className="flex items-center justify-between gap-1"><OvrChip value={row.p.ratings.overall} className="text-base!" /><span className={`text-xs tabular-nums ${MUTED}`}>{row.min} min</span></span>
                    <span className="block text-sm font-semibold leading-snug mt-2">{fullName(row.p)}</span>
                    <span className={`block text-xs mt-0.5 ${off ? 'text-amber-600' : MUTED}`}>{off ? `Out of position, ${row.p.sportData.position}` : row.p.sportData.position === slot ? `Natural ${slot}` : `Plays ${row.p.sportData.position}`}</span>
                    {n.length > 0 && <span className="block text-xs text-red-600 mt-0.5">{n.join(' · ')}</span>}
                  </>
                ) : <span className="block text-sm font-semibold text-red-600 py-4">Empty</span>}
              </button>
              <div>
                <p className={`text-xs ${MUTED} mb-0.5`}>{behind.length > 0 ? 'Behind him' : `No other ${slot}`}</p>
                {behind.map(b => (
                  <button key={b.p.id} onClick={() => onOpen(b.p.id)} className="w-full min-h-10 sm:min-h-8 flex items-center gap-1.5 border-t border-[var(--border)] text-[13px] text-left hover:text-[var(--accent)]">
                    <span className="flex-1 min-w-0 truncate">{fullName(b.p)}</span>
                    <strong className="tabular-nums">{b.p.ratings.overall}</strong>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <section aria-label="Bench">
        <h3 className="text-sm font-bold">Bench, in the order they come in</h3>
        <p className={`text-xs ${MUTED} mt-0.5 mb-1.5`}>The first five get minutes.{canEdit && ' You can also drag one player onto another.'}</p>
        <ol>
          {bench.map((r, i) => {
            const n = notes(r);
            return (
              <li
                key={r.p.id}
                {...drag(r.p.id, r.p.id, id => onDropBench(id, r.p.id))}
                className={`flex items-center gap-2.5 min-h-12 sm:min-h-11 border-t border-[var(--border)] ${canEdit ? 'sm:cursor-grab' : ''} ${ring(r.p.id)} ${dragging === r.p.id ? 'opacity-40' : ''}`}
              >
                <span className={`w-5 shrink-0 text-xs tabular-nums ${MUTED}`}>{i + 6}</span>
                <button onClick={() => onOpen(r.p.id)} className="flex-1 min-w-0 py-1 text-left hover:text-[var(--accent)]">
                  <span className="block text-sm font-semibold truncate">{fullName(r.p)} <span className={`font-normal ${MUTED}`}>{r.p.sportData.position}</span></span>
                  <span className={`block text-xs truncate ${n.length > 0 ? 'text-red-600' : MUTED}`}>{r.min ? `${r.min} min` : 'No minutes'}{n.length > 0 && ` · ${n.join(' · ')}`}</span>
                </button>
                <OvrChip value={r.p.ratings.overall} />
                {canEdit && (
                  <span className="flex gap-1">
                    <button className={step} disabled={i === 0} onClick={() => onMove(r.p.id, -1)} aria-label={`Move ${fullName(r.p)} up`}>Up</button>
                    <button className={step} disabled={i === bench.length - 1} onClick={() => onMove(r.p.id, 1)} aria-label={`Move ${fullName(r.p)} down`}>Down</button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
