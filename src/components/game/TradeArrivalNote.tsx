'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { TRADE_ARRIVAL_KEY } from '@/lib/tradeMachine/startInGame';
import { MOCK_ARRIVAL_KEY } from '@/lib/mockDraft/playInGame';

/** Hand-off pages that leave a one-time note for the roster: the trade machine and the mock draft's Play button. */
const KEYS = [TRADE_ARRIVAL_KEY, MOCK_ARRIVAL_KEY];

// The note is read from sessionStorage once per page load and held here, so it
// survives the storage key being cleared and re-renders of the roster.
let note: string | null | undefined;
const listeners = new Set<() => void>();

function current(): string | null {
  if (note === undefined) {
    try {
      note = KEYS.map((k) => sessionStorage.getItem(k)).find((v) => v) ?? null;
    } catch {
      note = null;
    }
  }
  return note;
}

function clear() {
  note = null;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * One-time note at the top of the roster for a player who just arrived from
 * the public trade machine (what the trade brought in) or a finished mock draft
 * (the class is queued). Written by /trade-machine/play or /mock-draft/play,
 * shown once, then gone.
 */
export function TradeArrivalNote() {
  // Server render and hydration see no note; it appears right after.
  const text = useSyncExternalStore(subscribe, current, () => null);

  useEffect(() => {
    try {
      KEYS.forEach((k) => sessionStorage.removeItem(k));
    } catch { /* nothing to clear */ }
    // Leaving the roster retires the note, so coming back does not show it again.
    return clear;
  }, []);

  if (!text) return null;
  // Amber when the hand-off half-worked (the trade or the mock class didn't carry over).
  const made = !/not carried over|couldn't be queued/.test(text);
  return (
    <div
      role="status"
      className={`mb-3 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${made ? 'border-green-600/40 bg-green-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}
    >
      <p className="min-w-0 flex-1 text-[var(--text)]">{text}</p>
      <button type="button" onClick={clear} className="shrink-0 font-semibold text-[var(--text-sec)] hover:text-[var(--text)]" aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
