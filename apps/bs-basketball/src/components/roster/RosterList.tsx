'use client';

import { fmtMoney } from '@/lib/dashboard/summary';
import { potentialLabel } from '@/lib/ui/ratingColor';
import { contractYearsLeft } from '@/lib/roster/playerActions';
import { OvrChip, POT_TOOLTIP, contractInfo } from './RosterCells';
import { acquiredLabel, fitClass, fitText, fullName, lineText, notes, ratingChange, releaseCost, seasonTag, signed, type RosterRow } from './rosterRow';

export type RosterView = 'overview' | 'stats' | 'contracts' | 'development';
export const ROSTER_VIEWS: { key: RosterView; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'stats', label: 'Stats' },
  { key: 'contracts', label: 'Contracts' },
  { key: 'development', label: 'Development' },
];

const MUTED = 'text-[var(--text-sec)]';
const MOODS = ['Angry', 'Unhappy', 'Restless', 'Content', 'Happy', 'Thrilled'];
export const changeClass = (n: number) => (n > 0 ? 'text-green-600' : n < 0 ? 'text-red-600' : MUTED);

/** Look of a lineup spot: navy when he starts. */
export const spotClass = (starter: boolean) => starter
  ? 'bg-[var(--accent-alt)] border-[var(--accent-alt)] text-white'
  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-sec)]';

interface Column { key: string; label: string; title?: string; value: (r: RosterRow) => number | string; cell: (r: RosterRow) => React.ReactNode }

function columnsFor(view: RosterView, season: number): Column[] {
  const deal = (r: RosterRow) => contractInfo(r.p, season);
  const years = (r: RosterRow) => contractYearsLeft(r.p, season);
  const yearsCls = (r: RosterRow) => (years(r) <= 1 ? 'font-bold text-amber-600' : '');
  const age: Column = { key: 'age', label: 'Age', value: r => r.p.age, cell: r => r.p.age };
  const pot: Column = { key: 'pot', label: 'Potential', title: POT_TOOLTIP, value: r => r.p.development.potential, cell: r => <>{r.p.development.potential} <span className={MUTED}>{potentialLabel(r.p.development.potential)}</span></> };
  // A line from an earlier season is greyed and tagged so it can't pass for this year's.
  const stat = (key: string, label: string, get: (l: NonNullable<RosterRow['line']>) => number, digits = 1): Column => ({
    key, label, value: r => (r.line && !r.line.from ? get(r.line) : -1),
    cell: r => (r.line ? <span className={r.line.from ? MUTED : ''} title={r.line.from ? `No games this season. From ${r.line.from}.` : undefined}>{get(r.line).toFixed(digits)}</span> : <span className={MUTED}>–</span>),
  });
  if (view === 'stats') return [
    stat('pts', 'Points', l => l.pts), stat('reb', 'Rebounds', l => l.reb), stat('ast', 'Assists', l => l.ast), stat('per', 'PER', l => l.per),
    { ...stat('gp', 'Games', l => l.gp, 0), cell: r => (r.line ? <span className={r.line.from ? MUTED : ''}>{r.line.gp}{r.line.from ? ` in ${seasonTag(r.line.from)}` : ''}</span> : <span className={MUTED}>0</span>) },
  ];
  if (view === 'contracts') return [
    { key: 'salary', label: 'Salary', title: 'Average over the years left', value: r => deal(r)?.aav ?? 0, cell: r => { const d = deal(r); return d ? fmtMoney(d.aav) : '–'; } },
    { key: 'years', label: 'Years left', value: years, cell: r => <span className={yearsCls(r)}>{years(r)}</span> },
    { key: 'saves', label: 'Saves now', title: 'Cap room you gain this season if you release him', value: r => releaseCost(r.p, season).saves, cell: r => { const { saves } = releaseCost(r.p, season); return saves > 0 ? <span className="text-green-600">{fmtMoney(saves)}</span> : <span className={MUTED}>Nothing</span>; } },
    { key: 'owed', label: 'Dead cap', title: 'Guaranteed money left on your cap if you release him, over all his seasons', value: r => releaseCost(r.p, season).owed, cell: r => { const { owed } = releaseCost(r.p, season); return owed > 0 ? <span className={owed >= 10_000_000 ? 'text-red-600' : ''}>{fmtMoney(owed)}</span> : <span className={MUTED}>None</span>; } },
  ];
  if (view === 'development') return [
    age,
    { key: 'change', label: 'Change', title: 'Since last season', value: r => ratingChange(r.p), cell: r => <span className={`font-semibold ${changeClass(ratingChange(r.p))}`}>{signed(ratingChange(r.p))}</span> },
    pot,
    { key: 'fit', label: 'Fit', title: "How well he fits your head coach's scheme", value: r => r.fit?.delta ?? 0, cell: r => (r.fit ? <span className={fitClass(r.fit)}>{fitText(r.fit)}</span> : '–') },
    { key: 'acquired', label: 'Acquired', value: r => acquiredLabel(r.p), cell: r => <span className={MUTED}>{acquiredLabel(r.p)}</span> },
  ];
  return [
    age,
    pot,
    { key: 'line', label: 'Pts / Reb / Ast', value: r => (r.line && !r.line.from ? r.line.pts : -1), cell: r => <span className={!r.line || r.line.from ? MUTED : ''} title={r.line?.from ? `No games this season. From ${r.line.from}.` : undefined}>{lineText(r.line)}{r.line?.from ? ` ${seasonTag(r.line.from)}` : ''}</span> },
    { key: 'contract', label: 'Contract', value: r => deal(r)?.aav ?? 0, cell: r => { const d = deal(r); return d ? <>{fmtMoney(d.aav)}, <span className={yearsCls(r)}>{d.years} yr</span></> : <span className={MUTED}>–</span>; } },
    { key: 'mood', label: 'Mood', value: r => MOODS.indexOf(r.mood.label), cell: r => <span style={{ color: r.mood.color }}>{r.mood.label}</span> },
  ];
}

/** Second line of a phone row: the view's facts in one breath. */
function phoneLine(r: RosterRow, view: RosterView, season: number): React.ReactNode {
  const d = contractInfo(r.p, season);
  const deal = d ? <>{fmtMoney(d.aav)}, <span className={d.years <= 1 ? 'font-bold text-amber-600' : ''}>{d.years} yr</span></> : 'No deal';
  const pot = r.p.development.potential;
  if (view === 'stats') return <>{lineText(r.line)}{r.line && (r.line.from ? ` in ${seasonTag(r.line.from)}` : `, ${r.line.per.toFixed(1)} PER`)}</>;
  if (view === 'contracts') { const c = releaseCost(r.p, season); return <>{deal} · {c.owed > 0 ? `${fmtMoney(c.owed)} dead cap` : 'no dead cap'}</>; }
  if (view === 'development') return <>Age {r.p.age} · <span className={changeClass(ratingChange(r.p))}>{signed(ratingChange(r.p))}</span> · Potential {pot} {potentialLabel(pot)}</>;
  return <>{r.p.sportData.position} · {r.min ? `${r.min} min` : 'No minutes'} · {deal}</>;
}

export type RosterSort = { key: string; dir: 1 | -1 } | null;

/** The rows in the order the list shows them, so Previous / Next in the panel walks the same list. */
export function sortRows(rows: RosterRow[], view: RosterView, season: number, sort: RosterSort): RosterRow[] {
  if (!sort) return rows;
  const fixed: Record<string, Column['value']> = { name: r => `${r.p.lastName} ${r.p.firstName}`, min: r => r.min, ovr: r => r.p.ratings.overall };
  const value = fixed[sort.key] ?? columnsFor(view, season).find(c => c.key === sort.key)?.value;
  if (!value) return rows;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    return sort.dir * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y));
  });
}

export function RosterList({ rows, view, season, sort, onSort, selectedId, selectedSpot, canEdit, onOpen, onSpot }: {
  rows: RosterRow[];
  view: RosterView;
  season: number;
  sort: RosterSort;
  onSort: (s: RosterSort) => void;
  selectedId: string | null;
  selectedSpot: string | null;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onSpot: (r: RosterRow) => void;
}) {
  const cols = columnsFor(view, season);
  const sortBy = (key: string) => {
    const first = key === 'name' || key === 'acquired' ? 1 : -1;
    onSort(sort?.key !== key ? { key, dir: first } : sort.dir === first ? { key, dir: -first as 1 | -1 } : null);
  };
  const head = (key: string, label: string, cls: string, title?: string) => (
    <th key={key} scope="col" aria-sort={sort?.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined} className={`px-2 py-2 whitespace-nowrap ${cls}`}>
      <button onClick={() => sortBy(key)} title={title} className={`font-semibold hover:text-[var(--text)] ${sort?.key === key ? 'text-[var(--accent)]' : ''}`}>
        {label}{sort?.key === key && <span aria-hidden> {sort.dir > 0 ? '↑' : '↓'}</span>}
      </button>
    </th>
  );
  const isOn = (r: RosterRow) => (selectedSpot ? r.spot === selectedSpot : r.p.id === selectedId);
  const spot = (r: RosterRow) => {
    const chip = `inline-flex items-center justify-center gap-1 min-w-[50px] h-7 px-1.5 rounded-md border text-xs font-bold whitespace-nowrap ${spotClass(r.starter)}`;
    if (!canEdit) return <span className={chip}>{r.spot}</span>;
    const label = r.starter ? `Change who starts at ${r.spot}` : `Move ${fullName(r.p)} in the lineup`;
    return (
      <button onClick={() => onSpot(r)} aria-label={label} title={label} className="group h-11 sm:h-8 inline-flex items-center">
        <span className={`${chip} group-hover:ring-2 group-hover:ring-[var(--accent)]`}>
          {r.spot}
          <svg aria-hidden width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
        </span>
      </button>
    );
  };
  const note = (r: RosterRow) => {
    const n = notes(r);
    return n.length > 0 && <span className={`block text-xs truncate ${r.injury || r.suspendedGames || r.tradeRequest ? 'text-red-600' : 'text-amber-600'}`}>{n.join(' · ')}</span>;
  };

  const groups = sort
    ? [{ title: '', sub: '', rows }]
    : [
      { title: 'Starters', sub: '', rows: rows.filter(r => r.starter) },
      { title: 'Off the bench', sub: 'In the order they come in', rows: rows.filter(r => !r.starter && r.spot !== 'Out') },
      { title: 'Out of the rotation', sub: 'No minutes', rows: rows.filter(r => r.spot === 'Out') },
    ].filter(g => g.rows.length > 0);

  return (
    <>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full min-w-[660px] text-sm tabular-nums">
          <thead>
            <tr className={`text-xs ${MUTED}`}>
              <th scope="col" className="text-left font-semibold pl-3 pr-1 py-2 w-[72px]">Spot</th>
              {head('name', 'Player', 'text-left')}
              {head('min', 'Min', 'text-left w-[96px]', 'Projected minutes next game, from the lineup order')}
              {head('ovr', 'OVR', 'text-left w-[74px]')}
              {cols.map(c => head(c.key, c.label, 'text-right last:pr-3', c.title))}
            </tr>
          </thead>
          {groups.map(g => (
            <tbody key={g.title}>
              {g.title && (
                <tr className="bg-[var(--surface-2)]/60 border-t border-[var(--border)]">
                  <th scope="colgroup" colSpan={cols.length + 4} className="text-left px-3 py-1.5 text-xs font-bold">{g.title} <span className={`font-normal ${MUTED}`}>{g.sub}</span></th>
                </tr>
              )}
              {g.rows.map(r => {
                const change = ratingChange(r.p);
                return (
                  <tr key={r.p.id} className={`border-t border-[var(--border)] ${isOn(r) ? 'bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]' : 'hover:bg-[var(--surface-2)]/60'}`}>
                    <td className="pl-3 pr-1 py-1">{spot(r)}</td>
                    <td className="px-2 max-w-0 w-[30%]">
                      <button onClick={() => onOpen(r.p.id)} className="w-full min-h-9 text-left hover:text-[var(--accent)]">
                        <span className="block font-semibold truncate">{fullName(r.p)} <span className={`font-normal ${MUTED}`}>{r.p.sportData.position}</span></span>
                        {note(r)}
                      </button>
                    </td>
                    <td className="px-2">
                      <span className="flex items-center gap-2">
                        <span className={`w-5 text-right ${r.min ? '' : MUTED}`}>{r.min}</span>
                        <span aria-hidden className="flex-1 min-w-10 h-1.5 rounded-full bg-[var(--surface-2)]"><span className="block h-1.5 rounded-full bg-[var(--accent-alt)]" style={{ width: `${Math.min(100, (r.min / 40) * 100)}%` }} /></span>
                      </span>
                    </td>
                    <td className="px-2 whitespace-nowrap"><OvrChip value={r.p.ratings.overall} />{change !== 0 && <span className={`ml-1 text-xs font-semibold ${changeClass(change)}`}>{signed(change)}</span>}</td>
                    {cols.map(c => <td key={c.key} className="text-right px-2 last:pr-3 whitespace-nowrap">{c.cell(r)}</td>)}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>

      <div className="sm:hidden">
        {groups.map(g => (
          <section key={g.title} aria-label={g.title || 'Players'}>
            {g.title && <h3 className="px-3 py-1.5 text-xs font-bold bg-[var(--surface-2)]/60 border-t border-[var(--border)]">{g.title} <span className={`font-normal ${MUTED}`}>{g.sub}</span></h3>}
            <ul>
              {g.rows.map(r => (
                <li key={r.p.id} className="flex items-center gap-2.5 px-3 border-t border-[var(--border)]">
                  {spot(r)}
                  <button onClick={() => onOpen(r.p.id)} className="flex-1 min-w-0 min-h-14 py-1.5 flex items-center gap-2.5 text-left">
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold truncate">{fullName(r.p)}</span>
                      <span className={`block text-xs truncate mt-0.5 ${MUTED}`}>{phoneLine(r, view, season)}</span>
                      {note(r)}
                    </span>
                    <OvrChip value={r.p.ratings.overall} />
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
