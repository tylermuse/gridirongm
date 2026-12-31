'use client';

import type { Player, Position } from '@/types';
import { schemeFitColor, type SchemeFit } from '@/lib/engine/coaching';
import { potentialLabel } from '@/lib/engine/development';
import { ArcPills } from '@/components/game/ArcPills';
import type { Arc } from '@/lib/engine/playerArcs';
import {
  POS_GROUP_NAMES, acquiredText, contractSalaryLabel, cutCost, fullName, getGenericStat, getStatColumns, getStatValues,
  money, moodWord, ratingBg, ratingChange, ratingColor, signed,
} from './format';

export type RosterView = 'overview' | 'contracts' | 'development' | 'stats';
export const ROSTER_VIEWS: { key: RosterView; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'contracts', label: 'Contracts' },
  { key: 'development', label: 'Development' },
  { key: 'stats', label: 'Stats' },
];

export interface RosterRow {
  p: Player;
  /** Lineup spot (WR1) or place in his row (WR4); "IR" on injured reserve. */
  spot: string;
  starter: boolean;
  fit: SchemeFit;
  arcs: Arc[];
  allPro: boolean;
  /** Trade request / sit-out tags. */
  tags: { label: string; title: string }[];
}

const FIT_WORD: Record<string, string> = { great: 'Great', poor: 'Poor' };
export const fitWord = (fit: SchemeFit) => FIT_WORD[fit] ?? 'Neutral';
const FIT_ORDER = ['poor', 'neutral', 'great'];

interface Column {
  key: string;
  label: string;
  title?: string;
  left?: boolean;
  value: (r: RosterRow) => number | string;
  cell: (r: RosterRow) => React.ReactNode;
}

/** Young players' potential is only known as a tier, so sorting must not give the number away. */
const knownPotential = (p: Player) => (p.experience >= 3 ? p.potential : p.potential >= 90 ? 90 : p.potential >= 80 ? 80 : p.potential >= 65 ? 65 : p.potential >= 50 ? 50 : 0);
const expiring = (p: Player) => p.contract.yearsLeft <= 1;
const changeColor = (n: number) => (n > 0 ? 'text-green-600' : n < 0 ? 'text-red-600' : 'text-[var(--text-sec)]');

function columnsFor(view: RosterView, pos: Position | 'ALL'): Column[] {
  const age: Column = { key: 'age', label: 'Age', value: r => r.p.age, cell: r => r.p.age };
  const pot: Column = {
    key: 'pot', label: 'Potential', title: "His ceiling. Young players show as Elite, Above Average, Average, Below Average or Poor until they have 3 seasons in. A declining player's can be lower than his rating.",
    value: r => knownPotential(r.p), cell: r => <span className={r.p.experience < 3 ? 'text-[var(--text-sec)]' : ''}>{potentialLabel(r.p.potential, r.p.experience)}</span>,
  };
  if (view === 'contracts') return [
    { key: 'salary', label: 'Salary', value: r => r.p.contract.salary, cell: r => contractSalaryLabel(r.p.contract) },
    { key: 'years', label: 'Years left', value: r => r.p.contract.yearsLeft, cell: r => <span className={expiring(r.p) ? 'font-bold text-amber-600' : ''}>{r.p.contract.yearsLeft}</span> },
    { key: 'save', label: 'Save if cut', value: r => cutCost(r.p).save, cell: r => money(cutCost(r.p).save) },
    { key: 'dead', label: 'Dead cap', title: 'Left on your cap if you cut him', value: r => cutCost(r.p).dead, cell: r => { const d = cutCost(r.p).dead; return d > 0 ? <span className={d >= 2 ? 'text-red-600' : ''}>{money(d)}</span> : <span className="text-[var(--text-sec)]">None</span>; } },
  ];
  if (view === 'development') return [
    age,
    { key: 'change', label: 'Change', title: 'Since last season', value: r => ratingChange(r.p), cell: r => <span className={`font-semibold ${changeColor(ratingChange(r.p))}`}>{signed(ratingChange(r.p))}</span> },
    pot,
    { key: 'acquired', label: 'Acquired', value: r => acquiredText(r.p), cell: r => <span className="text-[var(--text-sec)]">{acquiredText(r.p)}</span> },
  ];
  if (view === 'stats') {
    const gp: Column = { key: 'gp', label: 'GP', title: 'Games played', value: r => r.p.stats.gamesPlayed, cell: r => r.p.stats.gamesPlayed };
    if (pos === 'ALL') return [gp, { key: 'stats', label: 'This season', left: true, value: () => 0, cell: r => getGenericStat(r.p) }];
    const [a, b] = getStatColumns(pos);
    const num = (i: 0 | 1) => (r: RosterRow) => parseFloat(getStatValues(r.p)[i].split(/[/ ]/)[0]) || 0;
    const main = (r: RosterRow) => { const y = getStatValues(r.p)[0].split('· ')[1]; return y ? parseFloat(y) || 0 : num(0)(r); };
    return [gp, ...(pos === 'P' ? [{ key: 'stats', label: 'This season', left: true, value: () => 0, cell: (r: RosterRow) => getGenericStat(r.p) }] : [
      { key: 'stat1', label: a, value: main, cell: (r: RosterRow) => getStatValues(r.p)[0] },
      { key: 'stat2', label: b, value: num(1), cell: (r: RosterRow) => getStatValues(r.p)[1] },
    ])];
  }
  return [
    age,
    pot,
    { key: 'fit', label: 'Fit', title: "How well he fits your coaches' scheme. Great: +2 in games. Poor: −1.", value: r => FIT_ORDER.indexOf(r.fit), cell: r => <span className={schemeFitColor(r.fit)}>{fitWord(r.fit)}</span> },
    { key: 'contract', label: 'Contract', value: r => r.p.contract.salary, cell: r => <>{contractSalaryLabel(r.p.contract)}, <span className={expiring(r.p) ? 'font-bold text-amber-600' : ''}>{r.p.contract.yearsLeft} yr</span></> },
    { key: 'mood', label: 'Mood', value: r => r.p.mood ?? 70, cell: r => { const m = moodWord(r.p); return <span className={m.color}>{m.label}</span>; } },
  ];
}

/** Second line of a phone row: the view's facts in one breath. */
function phoneLine(r: RosterRow, view: RosterView): React.ReactNode {
  const { p } = r;
  const deal = <>{contractSalaryLabel(p.contract)}, <span className={expiring(p) ? 'font-bold text-amber-600' : ''}>{p.contract.yearsLeft} yr</span></>;
  if (view === 'contracts') { const c = cutCost(p); return <>{deal} · cut saves {money(c.save)}{c.dead > 0 && `, ${money(c.dead)} dead`}</>; }
  if (view === 'development') return <>Age {p.age} · <span className={changeColor(ratingChange(p))}>{signed(ratingChange(p))}</span> · Potential {potentialLabel(p.potential, p.experience)}</>;
  if (view === 'stats') return p.stats.gamesPlayed > 0 ? getGenericStat(p) : 'No games yet';
  return <>Age {p.age} · {deal} · <span className={schemeFitColor(r.fit)}>{fitWord(r.fit)} fit</span></>;
}

export type RosterSort = { key: string; dir: 1 | -1 } | null;

/** The rows in the order the list shows them, so Previous / Next in the panel walks the same list. */
export function sortRows(rows: RosterRow[], view: RosterView, pos: Position | 'ALL', sort: RosterSort): RosterRow[] {
  if (!sort) return rows;
  const value: Column['value'] | undefined = sort.key === 'name' ? r => `${r.p.lastName} ${r.p.firstName}`
    : sort.key === 'ovr' ? r => r.p.ratings.overall
    : columnsFor(view, pos).find(c => c.key === sort.key)?.value;
  if (!value) return rows;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    return sort.dir * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y));
  });
}

export function RosterList({ rows, view, pos, sort, onSort, selectedId, selectedSpot, canEdit, onOpen, onSpot, picking, picked, onTogglePick, groupNote, showRing }: {
  rows: RosterRow[];
  view: RosterView;
  pos: Position | 'ALL';
  sort: RosterSort;
  onSort: (s: RosterSort) => void;
  selectedId: string | null;
  selectedSpot: string | null;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onSpot: (r: RosterRow) => void;
  picking: boolean;
  picked: ReadonlySet<string>;
  onTogglePick: (id: string) => void;
  groupNote: (pos: Position) => string;
  showRing: boolean;
}) {
  const cols = columnsFor(view, pos);
  const sortBy = (key: string) => {
    const first = key === 'name' || key === 'acquired' ? 1 : -1;
    onSort(sort?.key !== key ? { key, dir: first } : sort.dir === first ? { key, dir: -first as 1 | -1 } : null);
  };
  const heading = (key: string, label: string, title?: string) => key === 'stats' ? label : (
    <button onClick={() => sortBy(key)} title={title} className={`font-semibold hover:text-[var(--text)] ${sort?.key === key ? 'text-blue-600 dark:text-blue-400' : ''}`}>
      {label}{sort?.key === key && <span aria-hidden> {sort.dir > 0 ? '↑' : '↓'}</span>}
    </button>
  );
  const sortState = (key: string) => (sort?.key === key ? (sort.dir > 0 ? 'ascending' as const : 'descending' as const) : undefined);
  const isOn = (r: RosterRow) => (selectedSpot ? r.spot === selectedSpot : r.p.id === selectedId);

  const spotButton = (r: RosterRow) => {
    const look = r.starter
      ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900 dark:border-slate-200'
      : 'bg-[var(--surface-2)] text-[var(--text-sec)] border-[var(--border)]';
    const cls = `inline-flex items-center justify-center gap-1 min-w-[50px] h-7 px-1.5 rounded-md border text-xs font-bold whitespace-nowrap ${look}`;
    if (!canEdit || r.p.onIR) return <span className={cls}>{r.spot}</span>;
    const label = r.starter ? `Change who starts at ${r.spot}` : `Move ${fullName(r.p)} in the depth chart`;
    return (
      <button onClick={() => onSpot(r)} aria-label={label} title={label} className="group h-11 sm:h-8 inline-flex items-center">
        <span className={`${cls} group-hover:ring-2 group-hover:ring-blue-400`}>
          {r.spot}
          <svg aria-hidden width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
        </span>
      </button>
    );
  };
  const rating = (p: Player) => <span className={`inline-block min-w-8 text-center rounded px-1 py-0.5 text-sm font-bold ${ratingBg(p.ratings.overall)} ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</span>;
  const extras = (r: RosterRow) => (
    <>
      {r.allPro && <span className="text-amber-600 text-xs" title="All-League selection">★</span>}
      {showRing && <span className="text-xs" title="Championship Ring">💍</span>}
      <ArcPills arcs={r.arcs} compact max={1} />
      {r.p.contract.contractYears?.some(y => y.proratedBonus > 0) && <span className="shrink-0 text-[9px] font-bold bg-amber-100 text-amber-700 px-1 rounded" title="Contract restructured">R</span>}
    </>
  );
  const troubles = (r: RosterRow) => {
    const { p } = r;
    const hurt = p.injury && p.injury.weeksLeft > 0;
    if (!hurt && r.tags.length === 0) return null;
    return (
      <span className="block text-xs text-red-600 truncate">
        {hurt && <>{p.injury!.type} ({p.injury!.weeksLeft}w){p.playingThroughInjury && <span className="font-bold text-amber-700"> · Playing through</span>}</>}
        {r.tags.map((t, i) => <span key={t.label} title={t.title}>{(hurt || i > 0) && ' · '}{t.label}</span>)}
      </span>
    );
  };
  const check = (p: Player) => (
    <label className="flex items-center justify-center w-9 h-11 sm:h-9 cursor-pointer">
      <input type="checkbox" checked={picked.has(p.id)} onChange={() => onTogglePick(p.id)} aria-label={`Select ${fullName(p)}`} className="w-4 h-4" />
    </label>
  );

  const groups: { key: string; title: string; note: string; rows: RosterRow[] }[] = [];
  if (sort) groups.push({ key: 'sorted', title: '', note: '', rows });
  else for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last?.key === r.p.position) last.rows.push(r);
    else groups.push({ key: r.p.position, title: POS_GROUP_NAMES[r.p.position], note: groupNote(r.p.position), rows: [r] });
  }
  const span = cols.length + 3 + (picking ? 1 : 0);

  return (
    <>
      <table className="hidden sm:table w-full min-w-[620px] text-sm tabular-nums">
        <thead className="sticky top-0 z-10 bg-[var(--surface)] shadow-[0_1px_0_var(--border)]">
          <tr className="text-xs text-[var(--text-sec)]">
            {picking && <th className="w-9"><span className="sr-only">Select</span></th>}
            <th scope="col" className="text-left font-semibold pl-3 pr-1 py-2 w-[74px]">Spot</th>
            <th scope="col" aria-sort={sortState('name')} className="text-left px-2 py-2">{heading('name', 'Player')}</th>
            <th scope="col" aria-sort={sortState('ovr')} className="text-left px-2 py-2 w-[74px]">{heading('ovr', 'OVR')}</th>
            {cols.map(c => <th key={c.key} scope="col" aria-sort={sortState(c.key)} className={`${c.left ? 'text-left' : 'text-right'} font-semibold px-2 last:pr-3 py-2 whitespace-nowrap`}>{heading(c.key, c.label, c.title)}</th>)}
          </tr>
        </thead>
        {groups.map(g => (
          <tbody key={g.key}>
            {g.title && (
              <tr className="bg-[var(--surface-2)]/60 border-t border-[var(--border)]">
                <th scope="colgroup" colSpan={span} className="text-left px-3 py-1.5 text-xs font-bold">{g.title} <span className="font-normal text-[var(--text-sec)]">{g.note}</span></th>
              </tr>
            )}
            {g.rows.map(r => {
              const change = ratingChange(r.p);
              return (
                <tr key={r.p.id} className={`border-t border-[var(--border)] ${isOn(r) ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-[var(--surface-2)]/60'}`}>
                  {picking && <td>{check(r.p)}</td>}
                  <td className="pl-3 pr-1 py-0.5">{spotButton(r)}</td>
                  <td className="px-2 max-w-0 w-[34%]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button onClick={() => onOpen(r.p.id)} className="flex-1 min-w-0 min-h-9 text-left hover:text-blue-600 dark:hover:text-blue-400">
                        <span className="block font-semibold truncate">{fullName(r.p)}</span>
                        {troubles(r)}
                      </button>
                      {extras(r)}
                    </div>
                  </td>
                  <td className="px-2 whitespace-nowrap">{rating(r.p)}{change !== 0 && <span className={`ml-1 text-xs font-semibold ${changeColor(change)}`}>{signed(change)}</span>}</td>
                  {cols.map(c => <td key={c.key} className={`${c.left ? 'text-left' : 'text-right'} px-2 last:pr-3 whitespace-nowrap`}>{c.cell(r)}</td>)}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>

      <div className="sm:hidden">
        {groups.map(g => (
          <section key={g.key} aria-label={g.title || 'Players'}>
            {g.title && <h3 className="px-3 py-1.5 text-xs font-bold bg-[var(--surface-2)]/60 border-t border-[var(--border)]">{g.title} <span className="font-normal text-[var(--text-sec)]">{g.note}</span></h3>}
            <ul>
              {g.rows.map(r => (
                <li key={r.p.id} className="flex items-center gap-2.5 px-3 border-t border-[var(--border)]">
                  {picking && check(r.p)}
                  {spotButton(r)}
                  <button onClick={() => onOpen(r.p.id)} className="flex-1 min-w-0 min-h-14 py-1.5 flex items-center gap-2.5 text-left">
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5"><span className="text-[15px] font-semibold truncate">{fullName(r.p)}</span>{extras(r)}</span>
                      <span className="block text-xs text-[var(--text-sec)] truncate mt-0.5">{phoneLine(r, view)}</span>
                      {troubles(r)}
                    </span>
                    {rating(r.p)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
