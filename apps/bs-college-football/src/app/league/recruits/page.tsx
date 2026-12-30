'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { POSITIONS } from '@bs/sport-football/types';
import { QuickNav, border, card } from '@/components/league/parts';
import { Board } from '@/components/recruiting/Board';
import { BOARD_MAX, recruitAction, recruitingIsOpen } from '@/lib/league/recruiting';
import { useLeagueStore } from '@/lib/store/leagueStore';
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
  const [tab, setTab] = useState<'board' | 'all'>('board');
  const [message, setMessage] = useState<string | null>(null);
  const recruits = index?.league.recruits;
  const states = useMemo(() => [...new Set((recruits ?? []).map(r => r.homeState))].sort(), [recruits]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (recruits ?? []).filter(r => (!position || r.position === position) && (!stars || r.stars === Number(stars)) && (!state || r.homeState === state)
      && (!q || `${r.firstName} ${r.lastName}`.toLowerCase().includes(q)));
  }, [recruits, position, stars, state, search]);
  if (!index || !recruits) return null;
  if (!recruits.length) {
    return (
      <>
        <QuickNav current="/league/recruits" />
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Recruits</h1>
        <p className={`${card} p-4 text-sm`} style={border}>
          This class has signed. See how it went on <Link href="/league/signing-day" className="font-semibold underline">Signing day</Link>. The next class arrives when the new season starts.
        </p>
      </>
    );
  }
  const home = index.user.state;
  const me = index.user.id;
  const open = recruitingIsOpen(index.league);
  const school = (id: string) => index.programs.get(id)?.school ?? id;
  const add = async (recruitId: string) => {
    const result = recruitAction(useLeagueStore.getState().league ?? index.league, { type: 'add', recruitId });
    if ('error' in result) { setMessage(result.error); return; }
    setMessage(null);
    try { await useLeagueStore.getState().commit(result.patch); } catch { /* the store shows the message */ }
  };
  const tabClass = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm font-semibold ${on ? 'text-white' : 'hover:bg-[var(--surface-2)]'}`;
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setShown(PAGE); };

  return (
    <>
      <QuickNav current="/league/recruits" />
      <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Recruits</h1>
      <p className="mb-4 text-sm text-[var(--text-sec)]">
        The high school class of {index.league.meta.season + 1}: {recruits.length.toLocaleString()} prospects. Stars and ranks are what scouts think,
        and scouts get some wrong. Work a board of up to {BOARD_MAX} with your weekly points; every other program is doing the same.
      </p>
      <div className="mb-4 flex gap-2">
        <button className={tabClass(tab === 'board')} style={{ ...border, background: tab === 'board' ? 'var(--accent)' : undefined }} onClick={() => setTab('board')}>My board</button>
        <button className={tabClass(tab === 'all')} style={{ ...border, background: tab === 'all' ? 'var(--accent)' : undefined }} onClick={() => setTab('all')}>All prospects</button>
      </div>
      {tab === 'board' ? <Board index={index} /> : (
      <>
      {message && <p role="alert" className="mb-3 rounded-lg border px-3 py-2 text-sm" style={{ ...border, color: 'var(--negative, #b91c1c)' }}>{message}</p>}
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
            <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
              <th className="px-3 py-2 font-bold">Rank</th>
              <th className="px-3 py-2 font-bold">Name</th>
              <th className="px-3 py-2 font-bold">Pos</th>
              <th className="px-3 py-2 font-bold">Stars</th>
              <th className="hidden px-3 py-2 font-bold sm:table-cell">Ht</th>
              <th className="hidden px-3 py-2 font-bold sm:table-cell">Wt</th>
              <th className="px-3 py-2 font-bold">Home</th>
              <th className="px-3 py-2 font-bold">Status</th>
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
                <td className="px-3 py-2 whitespace-nowrap text-xs">
                  {r.committedTo ? <span className={r.committedTo === me ? 'font-bold' : 'text-[var(--text-sec)]'}>Committed: {school(r.committedTo)}</span>
                    : r.considering.some(s => s.p === me) ? <span className="font-semibold">On your board</span>
                    : open ? <button onClick={() => add(r.id)} className="rounded-lg border px-2 py-1 font-semibold hover:bg-[var(--surface-2)]" style={border}>Add to board</button> : null}
                </td>
              </tr>
            ))}
            {!matches.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-[var(--text-sec)]">No prospects match.</td></tr>}
          </tbody>
        </table>
      </div>
      {matches.length > shown && (
        <button onClick={() => setShown(n => n + PAGE)} className="mt-3 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={border}>
          Show {Math.min(PAGE, matches.length - shown)} more
        </button>
      )}
      </>
      )}
    </>
  );
}
