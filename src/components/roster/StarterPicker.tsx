'use client';

import { useState } from 'react';
import type { Player } from '@/types';
import { ratingBg, ratingColor, fullName } from './format';

export interface PickerOption {
  player: Player;
  /** Rating at the spot's position. */
  rating: number;
  detail: string;
  action: string;
  current?: boolean;
  onPick: () => void;
}

/** "Who starts at LG?" Everyone who can take the spot, best first. One tap changes the lineup. */
export function StarterPicker({ spot, options, switches, switchHelp, borrow, borrowPos, readOnly, note, onReset, onDone, doneLabel }: {
  spot: string;
  options: PickerOption[];
  /** Same position, different sub-position: starting them re-lists them first. */
  switches: PickerOption[];
  switchHelp: string;
  /** Players from other positions, worked out only when asked for. */
  borrow: () => PickerOption[];
  borrowPos: string;
  readOnly: boolean;
  note: string | null;
  onReset: () => void;
  onDone?: () => void;
  doneLabel: string;
}) {
  const [showBorrow, setShowBorrow] = useState(false);

  const row = (o: PickerOption) => (
    <li key={o.player.id} className="border-t border-[var(--border)]">
      <button
        onClick={o.onPick}
        disabled={readOnly || o.current}
        aria-pressed={!!o.current}
        className={`w-full min-h-12 flex items-center gap-2.5 px-2 py-1.5 text-left transition-colors ${o.current ? 'bg-blue-50 dark:bg-blue-950/40' : 'enabled:hover:bg-[var(--surface-2)]'}`}
      >
        <span className={`min-w-8 text-center text-sm font-bold rounded px-1 py-0.5 ${ratingBg(o.rating)} ${ratingColor(o.rating)}`}>{o.rating}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold truncate">{fullName(o.player)}</span>
          <span className="block text-xs text-[var(--text-sec)]">{o.detail}</span>
        </span>
        {(!readOnly || o.current) && (
          <span className={`shrink-0 text-xs font-semibold ${o.current ? 'text-[var(--text-sec)]' : 'text-blue-600 dark:text-blue-400'}`}>{o.current ? 'Starting' : o.action}</span>
        )}
      </button>
    </li>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-bold leading-tight">Who starts at {spot}?</h3>
          <p className="text-xs text-[var(--text-sec)] mt-1">Best first. Picking a current starter swaps the two.</p>
        </div>
        {onDone && (
          <button onClick={onDone} className="shrink-0 h-11 sm:h-9 px-3 rounded-lg bg-[var(--surface-2)] text-sm font-semibold hover:bg-[var(--border)]">{doneLabel}</button>
        )}
      </div>
      {note && <p role="status" className="text-xs font-semibold rounded-lg px-3 py-2 bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100">{note}</p>}
      {options.length > 0 ? <ul className="border-b border-[var(--border)]">{options.map(row)}</ul> : <p className="text-sm text-[var(--text-sec)]">Nobody on the roster can play here.</p>}

      {!readOnly && switches.length > 0 && (
        <div>
          <h4 className="text-xs font-bold">Listed at another spot</h4>
          <p className="text-xs text-[var(--text-sec)] mt-0.5 mb-1.5">{switchHelp}</p>
          <ul className="border-b border-[var(--border)]">{switches.map(row)}</ul>
        </div>
      )}

      {!readOnly && (
        <div className="space-y-2">
          <button onClick={() => setShowBorrow(v => !v)} aria-expanded={showBorrow} className="w-full h-11 sm:h-9 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)]">
            {showBorrow ? 'Hide other positions' : 'Use someone from another position'}
          </button>
          {showBorrow && (() => {
            const list = borrow();
            return list.length > 0 ? (
              <>
                <p className="text-xs text-[var(--text-sec)]">Rated at {borrowPos}. Only the depth chart changes: his listed position, contract and trade value stay the same.</p>
                <ul className="border-b border-[var(--border)]">{list.map(row)}</ul>
              </>
            ) : <p className="text-xs text-[var(--text-sec)]">Nobody from another position fits this spot.</p>;
          })()}
          <button onClick={onReset} className="w-full h-11 sm:h-9 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)]">
            Reset {borrowPos} to default order
          </button>
        </div>
      )}
    </div>
  );
}
