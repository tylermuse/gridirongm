'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { border, card } from '@/components/league/parts';
import {
  BOARD_MAX, COST, NIL_MARKET, PRIORITY_LABEL, VISITS_PER_GAME,
  autoRecruit, boardView, recruitAction, scoutingView, setAutoRecruit, type BoardRow, type RecruitAction,
} from '@/lib/league/recruiting';
import { PRIORITY_KEYS, type BoardEvent, type RecruitPriority } from '@/lib/league/types';
import { useLeagueStore, type LeagueView } from '@/lib/store/leagueStore';

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 || (n % 100 > 10 && n % 100 < 14) ? 0 : n % 10]}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const deltaColor = (n: number) => (n > 0 ? 'var(--positive, #15803d)' : n < 0 ? 'var(--negative, #b91c1c)' : 'var(--text-sec)');
const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function Delta({ event }: { event: BoardEvent }) {
  return (
    <span>
      {event.text}
      {event.delta !== 0 && <b className="ml-1 tabular-nums" style={{ color: deltaColor(event.delta) }}>{signed(event.delta)}</b>}
    </span>
  );
}

/** The coach's recruiting desk: who needs him this week, where he stands with each prospect, and what his last move did. */
export function Board({ index }: { index: LeagueView }) {
  const { league } = index;
  const commit = useLeagueStore(s => s.commit);
  const view = useMemo(() => boardView(league), [league]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const school = (id: string) => index.programs.get(id)?.school ?? id;
  const names = useMemo(() => new Map(league.recruits.map(r => [r.id, `${r.firstName} ${r.lastName}`])), [league.recruits]);
  const week = league.meta.week + 1;

  const save = async (patch: Parameters<typeof commit>[0]) => { setBusy(true); try { await commit(patch); } catch { /* the store shows the message */ } finally { setBusy(false); } };
  const act = async (action: RecruitAction) => {
    const result = recruitAction(useLeagueStore.getState().league ?? league, action);
    if ('error' in result) { setMessage(result.error); return; }
    setMessage(null);
    await save(result.patch);
  };

  const { board, rows } = view;
  const rowOf = (row: BoardRow) => (
    <Row key={row.recruit.id} row={row} open={openId === row.recruit.id} onToggle={() => setOpenId(openId === row.recruit.id ? null : row.recruit.id)}
      school={school} act={act} busy={busy} seed={league.meta.seed} points={board.points} done={board.done[row.recruit.id] ?? ''} homeGame={view.homeGame}
      history={board.log.filter(e => e.recruitId === row.recruit.id).slice(-6)} />
  );
  const thisWeek = board.log.filter(e => e.week === week);
  const lastWeek = board.log.filter(e => e.week === week - 1);
  const needs = rows.filter(r => r.flags.some(f => f !== 'Not worked this week')).length;

  if (!view.open) {
    return (
      <div className={`${card} p-4 text-sm`} style={border}>
        <p className="font-semibold">Recruiting is closed until next season.</p>
        <p className="mt-1 text-[var(--text-sec)]">
          {league.recruits.length
            ? `You have ${view.commits.length} ${view.commits.length === 1 ? 'commitment' : 'commitments'}. They sign, or flip, on signing day in the offseason.`
            : 'This class has signed. The next one arrives when the new season starts.'}
          {' '}<Link href="/league/signing-day" className="font-semibold underline">Signing day</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-center gap-x-5 gap-y-2 p-3 text-sm`} style={border}>
        <div><b className="text-lg tabular-nums">{board.points}</b> <span className="text-[var(--text-sec)]">of {view.weekly} points left this week</span></div>
        <div className="text-[var(--text-sec)]">Board <b className="text-[var(--text)] tabular-nums">{rows.length}</b> of {BOARD_MAX}</div>
        <div className="text-[var(--text-sec)]">Commitments <b className="text-[var(--text)] tabular-nums">{view.commits.length}</b>, room for <b className="text-[var(--text)] tabular-nums">{Math.max(0, view.room)}</b> more</div>
        <div className="text-[var(--text-sec)]">NIL left <b className="text-[var(--text)] tabular-nums">${Math.max(0, view.nilLeft).toLocaleString()}K</b></div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={board.auto} disabled={busy} onChange={e => save(setAutoRecruit(league, e.target.checked))} />
            Auto-recruit every week
          </label>
          <button className={btn} style={border} disabled={busy || board.points < COST.contact} onClick={() => save(autoRecruit(league))}>Auto-recruit this week</button>
        </div>
      </div>
      {message && <p role="alert" className="rounded-lg border px-3 py-2 text-sm" style={{ ...border, color: 'var(--negative, #b91c1c)' }}>{message}</p>}

      <p className="text-sm text-[var(--text-sec)]">
        {needs ? `${needs} of your ${rows.length} prospects need a look this week.` : rows.length ? 'Nobody on your board needs anything urgent this week.' : 'Your board is empty. Add prospects from "All prospects", or use "Auto-recruit this week".'}
        {view.homeGame ? ` You are at home this week: up to ${VISITS_PER_GAME} prospects can visit.` : ' No home game this week, so no visits.'}
      </p>

      <div className={card} style={border}>{rows.map(row => rowOf(row))}</div>

      <div className="grid gap-4 md:grid-cols-2">
        <Log title="This week" empty="Nothing yet. Your moves this week show here with what each one did." events={thisWeek} names={names} />
        <Log title="Last week" empty="Nothing happened with your board last week." events={lastWeek} names={names} />
      </div>

      <div>
        <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Committed to you ({view.commits.length})</h2>
        <p className="mb-2 text-xs text-[var(--text-sec)]">
          {view.commits.length ? 'A commitment is a promise, not a signature. Another program that has offered can still turn him before signing day, so keep in touch with the ones marked at risk.'
            : 'Nobody yet. A prospect can only commit to a program that has offered him.'}
        </p>
        {view.commits.length > 0 && <div className={card} style={border}>{view.commits.map(row => rowOf(row))}</div>}
      </div>

      {view.elsewhere.length > 0 && (
        <div>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Committed elsewhere ({view.elsewhere.length})</h2>
          <p className="mb-2 text-xs text-[var(--text-sec)]">Still listening to you. If you have offered and pass the school he chose, he flips.</p>
          <div className={card} style={border}>{view.elsewhere.map(row => rowOf(row))}</div>
        </div>
      )}
    </div>
  );
}

function Log({ title, empty, events, names }: { title: string; empty: string; events: BoardEvent[]; names: Map<string, string> }) {
  return (
    <div className={`${card} p-3`} style={border}>
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{title}</h2>
      {events.length ? (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
          {[...events].reverse().map((e, k) => <li key={k}><b>{names.get(e.recruitId) ?? 'A prospect'}</b>: <Delta event={e} /></li>)}
        </ul>
      ) : <p className="text-sm text-[var(--text-sec)]">{empty}</p>}
    </div>
  );
}

function Row({ row, open, onToggle, school, act, busy, seed, points, done, homeGame, history }: {
  row: BoardRow; open: boolean; onToggle: () => void; school: (id: string) => string; act: (a: RecruitAction) => void;
  busy: boolean; seed: number; points: number; done: string; homeGame: boolean; history: BoardEvent[];
}) {
  const { recruit: r, mine } = row;
  const [priority, setPriority] = useState<RecruitPriority>('prestige');
  const [nil, setNil] = useState(String(Math.max(NIL_MARKET[r.stars], (mine.n ?? 0) + 1)));
  const scout = scoutingView(seed, r, row.scoutLevel);
  const can = (cost: number) => !busy && points >= cost;
  const standing = row.group === 'mine' ? (row.leaderId === r.committedTo ? 'Committed to you' : `Committed to you · ${school(row.leaderId)} is next`)
    : row.group === 'elsewhere' ? `Committed to ${school(row.leaderId)} · you are ${ordinal(row.place)} of ${row.of}`
      : row.place === 1 ? (row.of === 1 ? 'Only you are on him' : `You lead ${row.of} programs`) : `${ordinal(row.place)} of ${row.of}, behind ${school(row.leaderId)}`;
  return (
    <div className="border-t first:border-t-0" style={border}>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]">
        <span className="min-w-[9rem] flex-1 font-semibold">{r.firstName} {r.lastName} <span className="font-normal text-[var(--text-sec)]">{r.position} · {'★'.repeat(r.stars)} · #{r.rank} · {r.homeState}</span></span>
        <span className="flex w-36 items-center gap-2" title="His interest in your program, 0 to 100">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"><span className="block h-full rounded-full" style={{ width: `${mine.i}%`, background: 'var(--accent)' }} /></span>
          <b className="w-7 text-right tabular-nums">{Math.round(mine.i)}</b>
        </span>
        <span className="w-full text-xs text-[var(--text-sec)] sm:w-56">{standing}{mine.o ? ' · offered' : ''}{mine.v ? ' · visited' : row.visitSet ? ' · visit set' : ''}</span>
        <span className="w-full text-xs sm:w-auto sm:flex-1">
          {row.flags.filter(f => f !== 'Not worked this week').map(f => <span key={f} className="mr-1.5 rounded-full border px-2 py-0.5 font-semibold" style={border}>{f}</span>)}
          {row.last && <span className="text-[var(--text-sec)]"><Delta event={row.last} /></span>}
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t px-3 py-3 text-sm" style={border}>
          <div className="flex flex-wrap gap-2">
            <button className={btn} style={border} disabled={!can(COST.contact) || done.includes('c')} onClick={() => act({ type: 'contact', recruitId: r.id })}>Contact ({COST.contact})</button>
            <button className={btn} style={border} disabled={!can(COST.offer) || !!mine.o} onClick={() => act({ type: 'offer', recruitId: r.id })}>{mine.o ? 'Offered' : `Offer (${COST.offer})`}</button>
            <button className={btn} style={border} disabled={!can(COST.visit) || !homeGame || !!mine.v || row.visitSet || row.group === 'mine'} onClick={() => act({ type: 'visit', recruitId: r.id })}>{mine.v ? 'Visited' : row.visitSet ? 'Visit set' : `Visit (${COST.visit})`}</button>
            <button className={btn} style={border} disabled={!can(COST.scout) || row.scoutLevel >= 3} onClick={() => act({ type: 'scout', recruitId: r.id })}>{row.scoutLevel >= 3 ? 'Fully scouted' : `Scout (${COST.scout})`}</button>
            <span className="flex items-center gap-1">
              <select aria-label="What to pitch" value={priority} onChange={e => setPriority(e.target.value as RecruitPriority)} className="rounded-lg border bg-[var(--surface)] px-1.5 py-1.5 text-xs" style={border}>
                {PRIORITY_KEYS.map(k => <option key={k} value={k}>{capital(PRIORITY_LABEL[k])}</option>)}
              </select>
              <button className={btn} style={border} disabled={!can(COST.pitch) || done.includes('p')} onClick={() => act({ type: 'pitch', recruitId: r.id, priority })}>Pitch ({COST.pitch})</button>
            </span>
            <span className="flex items-center gap-1">
              <span className="text-xs text-[var(--text-sec)]">$</span>
              <input aria-label="NIL offer in thousands of dollars a year" inputMode="numeric" value={nil} onChange={e => setNil(e.target.value.replace(/\D/g, ''))} className="w-16 rounded-lg border bg-[var(--surface)] px-1.5 py-1.5 text-xs tabular-nums" style={border} />
              <span className="text-xs text-[var(--text-sec)]">K</span>
              <button className={btn} style={border} disabled={!can(COST.nil) || !nil} onClick={() => act({ type: 'nil', recruitId: r.id, amount: Number(nil) })}>NIL offer ({COST.nil})</button>
            </span>
            {row.group !== 'mine' && <button className={`${btn} ml-auto`} style={border} disabled={busy} onClick={() => act({ type: 'remove', recruitId: r.id })}>Take off board</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Scouting</h3>
              {scout.overall ? (
                <>
                  <p>Overall {scout.overall[0] === scout.overall[1] ? scout.overall[0] : `${scout.overall[0]} to ${scout.overall[1]}`}, potential {scout.potential![0]} to {scout.potential![1]}</p>
                  <p className="text-[var(--text-sec)]">Cares most about: {scout.priorities.map(p => PRIORITY_LABEL[p.key]).join(', ')}</p>
                </>
              ) : <p className="text-[var(--text-sec)]">Not scouted. All you have is his stars and rank. Scouting shows his real ratings and what he cares about.</p>}
              <p className="text-[var(--text-sec)]">{r.height}, {r.weight} lb{mine.n ? ` · your NIL offer $${mine.n.toLocaleString()}K` : ''}</p>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">His schools</h3>
              <ol className="list-decimal pl-5">
                {[...r.considering].sort((a, b) => b.i - a.i || a.p.localeCompare(b.p)).slice(0, 6).map(s => <li key={s.p} className={s === mine ? 'font-bold' : ''}>{school(s.p)}{s.o ? '' : ' (no offer)'}</li>)}
              </ol>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">What has happened</h3>
              {history.length ? <ul>{[...history].reverse().map((e, k) => <li key={k}><span className="text-[var(--text-sec)]">Week {e.week}:</span> <Delta event={e} /></li>)}</ul> : <p className="text-[var(--text-sec)]">Nothing yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
