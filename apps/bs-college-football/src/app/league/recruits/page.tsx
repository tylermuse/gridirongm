'use client';

import { useMemo, useState } from 'react';
import { POSITIONS } from '@bs/sport-football/types';
import { border, card } from '@/components/league/parts';
import { useLeague } from '@/lib/store/leagueStore';

const PAGE = 100;
const select = 'rounded-lg border bg-[var(--surface)] px-2 py-2 text-sm';

/** This year's high school class: what the public knows about each prospect. His real ratings and what he wants stay hidden. */
export default function RecruitsPage() {
  const index = useLeague();
  const [position, setPosition] = useState('');
  const [stars, setStars] = useState('');
  const [state, setState] = useState('');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const recruits = index?.league.recruits;
  const states = useMemo(() => [...new Set((recruits ?? []).map(r => r.homeState))].sort(), [recruits]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (recruits ?? []).filter(r => (!position || r.position === position) && (!stars || r.stars === Number(stars)) && (!state || r.homeState === state)
      && (!q || `${r.firstName} ${r.lastName}`.toLowerCase().includes(q)));
  }, [recruits, position, stars, state, search]);
  if (!index || !recruits) return null;
  const home = index.user.state;
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setShown(PAGE); };

  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight">Recruits</h1>
      <p className="mb-4 text-sm text-[var(--text-sec)]">
        The high school class of {index.league.meta.season + 1}: {recruits.length.toLocaleString()} prospects. Stars and ranks are what scouts think,
        and scouts get some wrong. Offers, visits and signing day are not in the game yet, so for now this is a list to look through.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select aria-label="Position" value={position} onChange={pick(setPosition)} className={select} style={border}>
          <option value="">All positions</option>
          {POSITIONS.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select aria-label="Stars" value={stars} onChange={pick(setStars)} className={select} style={border}>
          <option value="">All stars</option>
          {[5, 4, 3, 2].map(s => <option key={s} value={s}>{s} stars</option>)}
        </select>
        <select aria-label="Home state" value={state} onChange={pick(setState)} className={select} style={border}>
          <option value="">All states</option>
          {states.includes(home) && <option value={home}>{home} (your state)</option>}
          {states.filter(s => s !== home).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <input aria-label="Search by name" placeholder="Search by name" value={search} onChange={pick(setSearch)} className={`${select} min-w-0 flex-1`} style={border} />
      </div>
      <p className="mb-2 text-xs text-[var(--text-sec)]">{matches.length.toLocaleString()} {matches.length === 1 ? 'prospect' : 'prospects'}</p>
      <div className={`${card} overflow-x-auto`} style={border}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--text-sec)]">
              <th className="px-3 py-2 font-semibold">Rank</th>
              <th className="px-3 py-2 font-semibold">Name</th>
              <th className="px-3 py-2 font-semibold">Pos</th>
              <th className="px-3 py-2 font-semibold">Stars</th>
              <th className="hidden px-3 py-2 font-semibold sm:table-cell">Ht</th>
              <th className="hidden px-3 py-2 font-semibold sm:table-cell">Wt</th>
              <th className="px-3 py-2 font-semibold">Home</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(0, shown).map(r => (
              <tr key={r.id} className="border-t" style={border}>
                <td className="px-3 py-2 tabular-nums text-[var(--text-sec)]">{r.rank}</td>
                <td className="px-3 py-2 font-semibold">{r.firstName} {r.lastName}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.position} <span className="text-xs text-[var(--text-sec)]">#{r.positionRank}</span></td>
                <td className="px-3 py-2 whitespace-nowrap" aria-label={`${r.stars} stars`} style={{ color: 'var(--accent)' }}>{'★'.repeat(r.stars)}</td>
                <td className="hidden px-3 py-2 tabular-nums sm:table-cell">{r.height}</td>
                <td className="hidden px-3 py-2 tabular-nums sm:table-cell">{r.weight}</td>
                <td className="px-3 py-2">{r.homeState}</td>
              </tr>
            ))}
            {!matches.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-[var(--text-sec)]">No prospects match.</td></tr>}
          </tbody>
        </table>
      </div>
      {matches.length > shown && (
        <button onClick={() => setShown(n => n + PAGE)} className="mt-3 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={border}>
          Show {Math.min(PAGE, matches.length - shown)} more
        </button>
      )}
    </>
  );
}
