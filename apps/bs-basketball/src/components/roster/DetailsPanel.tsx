'use client';

import { useEffect } from 'react';
import { lockScroll } from '@/lib/ui/scrollLock';

/**
 * Where the player card and the "Who starts at …?" picker live. Wide windows:
 * a panel beside the list. Narrower: a drawer from the right, and on phones a
 * sheet from the bottom, opened by a tap and closed by Done, Escape or the backdrop.
 */
export function DetailsPanel({ docked, open, onClose, children }: {
  docked: boolean;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const overlay = !docked && open;
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const unlock = lockScroll();
    return () => {
      document.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [overlay, onClose]);

  if (docked) {
    return (
      <aside aria-label="Details" className="w-[340px] shrink-0 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 pb-20 sticky top-36 max-h-[calc(100vh-10rem)] overflow-y-auto">
        {children}
      </aside>
    );
  }
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Details"
        className="absolute inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[400px] sm:max-h-none sm:rounded-none bg-[var(--surface)] border-t sm:border-t-0 sm:border-l border-[var(--border)] shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] overflow-y-auto"
      >
        {children}
      </section>
    </div>
  );
}
