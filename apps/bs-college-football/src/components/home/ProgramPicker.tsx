'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import { CONFERENCES, PROGRAMS, programById, type ProgramIdentity } from '@/lib/data/programs';
import { STORAGE_PREFIX } from '@/lib/config';

const PICK_KEY = `${STORAGE_PREFIX}program`;

/** Black or white, whichever reads better on the given background colour. */
function readableOn(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#111827' : '#ffffff';
}

/** A coloured tile with the abbreviation: the program's identity without any logo. */
function Badge({ program, size = 40 }: { program: ProgramIdentity; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-lg font-extrabold"
      style={{
        width: size, height: size, fontSize: size * 0.3,
        background: program.primaryColor, color: readableOn(program.primaryColor),
        boxShadow: `inset 0 -4px 0 ${program.secondaryColor}`,
      }}
    >
      {program.abbreviation}
    </span>
  );
}

// The pick lives in this browser until there is a league to hold it. Read through
// useSyncExternalStore so the server render (no pick) and the browser agree, and
// a pick made in another tab shows up here.
const PICK_EVENT = 'bs-college-program-pick';
function subscribeToPick(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(PICK_EVENT, onChange);
  return () => { window.removeEventListener('storage', onChange); window.removeEventListener(PICK_EVENT, onChange); };
}
function readPick(): string | null {
  try { return localStorage.getItem(PICK_KEY); } catch { return null; /* storage can be blocked */ }
}

export function ProgramPicker() {
  const [query, setQuery] = useState('');
  const [changing, setChanging] = useState(false);
  // If storage is blocked the pick still holds for this visit.
  const [sessionPick, setSessionPick] = useState<string | null>(null);
  const storedPick = useSyncExternalStore(subscribeToPick, readPick, () => null);
  const pickedId = sessionPick ?? storedPick;

  const pick = (id: string) => {
    setSessionPick(id);
    setChanging(false);
    setQuery('');
    try { localStorage.setItem(PICK_KEY, id); } catch { /* storage can be blocked */ }
    window.dispatchEvent(new Event(PICK_EVENT));
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (p: ProgramIdentity) =>
      !q || [p.school, p.nickname, p.abbreviation, p.conference, p.state].some(s => s.toLowerCase().includes(q));
    return CONFERENCES
      .map(conference => ({ conference, programs: PROGRAMS.filter(p => p.conference === conference && match(p)) }))
      .filter(g => g.programs.length > 0);
  }, [query]);
  const shown = groups.reduce((n, g) => n + g.programs.length, 0);

  const picked = pickedId ? programById(pickedId) : undefined;

  if (picked && !changing) {
    return (
      <section className="rounded-2xl border bg-[var(--surface)] p-5 sm:p-6" style={{ borderColor: 'var(--border)' }}>
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-sec)]">Your program</p>
        <div className="mt-3 flex items-center gap-4">
          <Badge program={picked} size={64} />
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-extrabold">{picked.school} {picked.nickname}</h2>
            <p className="text-sm text-[var(--text-sec)]">{picked.conference} · {picked.state}</p>
          </div>
        </div>
        <p className="mt-4 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-2)' }}>
          Starting a league is not built yet. Your pick is saved in this browser and will be waiting when it is.
        </p>
        <button onClick={() => setChanging(true)} className="mt-4 text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
          Change program
        </button>
      </section>
    );
  }

  return (
    <section>
      <div className="sticky top-14 z-10 -mx-4 bg-[var(--bg)] px-4 pb-3 pt-1">
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search schools"
          aria-label="Search schools"
          className="w-full rounded-xl border bg-[var(--surface)] px-4 py-3 text-base outline-none focus:border-[var(--accent)]"
          style={{ borderColor: 'var(--border)' }}
        />
        <p className="mt-2 text-xs text-[var(--text-sec)]">
          {shown === PROGRAMS.length ? `${PROGRAMS.length} programs` : `${shown} of ${PROGRAMS.length} programs`}
        </p>
      </div>

      {groups.length === 0 && (
        <p className="rounded-xl border bg-[var(--surface)] px-4 py-6 text-center text-sm text-[var(--text-sec)]" style={{ borderColor: 'var(--border)' }}>
          No program matches “{query.trim()}”.
        </p>
      )}

      <div className="space-y-6">
        {groups.map(group => (
          <div key={group.conference}>
            <h2 className="mb-2 flex items-baseline gap-2 text-sm font-bold">
              {group.conference}
              <span className="text-xs font-normal text-[var(--text-sec)]">{group.programs.length}</span>
            </h2>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {group.programs.map(p => (
                <li key={p.id}>
                  <button
                    onClick={() => pick(p.id)}
                    className="flex w-full items-center gap-3 rounded-xl border bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-2)]"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Badge program={p} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.school}</span>
                      <span className="block truncate text-xs text-[var(--text-sec)]">{p.nickname} · {p.state}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
