'use client';

import Link from 'next/link';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { POSITIONS, type Position } from '@bs/sport-football/types';
import { recordText, type LeagueView } from '@/lib/store/leagueStore';
import { ratingScale, type RatingScale } from '@/lib/league/standing';
import { CLASS_YEARS, classLabel, DRESSED_QUOTA, type CollegePlayer, type Game, type Program } from '@/lib/league/types';

export const card = 'rounded-xl border bg-[var(--surface)]';
export const border = { borderColor: 'var(--border)' };

/** Black or white, whichever reads on this colour. */
export function readableOn(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#111827' : '#ffffff';
}

/** A coloured tile with the abbreviation: a program's identity without a logo. `inverse` is for a tile that sits on the school's own colour. */
export function Badge({ program, size = 32, inverse = false }: { program: Program; size?: number; inverse?: boolean }) {
  const on = readableOn(program.primaryColor);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-md font-extrabold"
      style={{ width: size, height: size, fontSize: Math.max(7, size * 0.3), background: inverse ? on : program.primaryColor, color: inverse ? program.primaryColor : on, boxShadow: `inset 0 -${Math.max(2, Math.round(size / 11))}px 0 ${program.secondaryColor}` }}
    >
      {program.abbreviation}
    </span>
  );
}

/** BS Football's card: a white panel with a bold title and, optionally, a link at the right of it. */
export function Panel({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="text-lg font-bold text-[var(--text)]">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

const CHIP_TONES = {
  default: 'bg-[var(--surface-2)] text-[var(--text-sec)]',
  green: 'bg-green-100 text-green-600',
  red: 'bg-red-100 text-red-600',
  amber: 'bg-amber-100 text-amber-600',
  blue: 'bg-blue-100 text-blue-600',
};
/** BS Football's rounded label: a position, a record, a status. */
export function Chip({ tone = 'default', size = 'sm', children, className = '' }: { tone?: keyof typeof CHIP_TONES; size?: 'sm' | 'md'; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full font-semibold ${size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm'} ${CHIP_TONES[tone]} ${className}`}>{children}</span>;
}

/** The tab bar across related pages (Top 25 and Awards), as BS Football's Rankings pages have. */
export function HubTabs({ tabs, current }: { tabs: { href: string; label: string; icon: string }[]; current: string }) {
  return (
    <div className="mb-4 flex w-fit max-w-full overflow-x-auto rounded-lg bg-[var(--surface-2)] p-0.5">
      {tabs.map(t => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? 'page' : undefined}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-bold transition-colors ${t.href === current
            ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}>
          <span aria-hidden="true">{t.icon}</span> {t.label}
        </Link>
      ))}
    </div>
  );
}
export const RANKING_TABS = [
  { href: '/league/rankings', label: 'Top 25', icon: '📈' },
  { href: '/league/awards', label: 'Award Race', icon: '🎖️' },
];

const QUICK_NAV = [
  { href: '/league/roster', label: 'Roster' },
  { href: '/league/staff', label: 'Staff' },
  { href: '/league/nil', label: 'NIL Money' },
  { href: '/league/standings', label: 'Standings' },
  { href: '/league/recruits', label: 'Recruits' },
];
/** The row of small links above your team's pages, as in BS Football. */
export function QuickNav({ current }: { current: string }) {
  return (
    <div className="no-scrollbar -mt-2 mb-4 overflow-x-auto">
      <div className="flex gap-1 whitespace-nowrap">
        {QUICK_NAV.map(item => item.href === current
          ? <span key={item.href} className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-600">{item.label}</span>
          : <Link key={item.href} href={item.href} className="rounded-full px-3 py-1 text-xs font-medium text-[var(--text-sec)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]">{item.label}</Link>)}
      </div>
    </div>
  );
}

/** The switch at the right of a title between views of one subject (Standings and Schedule), as in BS Football. */
export function SegLinks({ items, current }: { items: { href: string; label: string }[]; current: string }) {
  return (
    <div className="flex rounded-lg bg-[var(--surface-2)] p-0.5">
      {items.map(item => (
        <Link key={item.href} href={item.href} aria-current={item.href === current ? 'page' : undefined}
          className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${item.href === current ? 'bg-blue-600 text-white' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}>
          {item.label}
        </Link>
      ))}
    </div>
  );
}
export const STANDINGS_TABS = [
  { href: '/league/standings', label: 'Standings' },
  { href: '/league/schedule', label: 'Schedule' },
];

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** "Hamstring · out 2 wk" beside a hurt player's name. Nothing when he is healthy. */
export function InjuryTag({ player }: { player: CollegePlayer }) {
  if (!player.injury || player.injury.weeksLeft <= 0) return null;
  return (
    <span className="ml-2 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--surface-2)', color: 'var(--red)' }}>
      {player.injury.type} · out {player.injury.weeksLeft} wk
    </span>
  );
}

export function ProgramLink({ program, className = '' }: { program: Program; className?: string }) {
  return <Link href={`/league/program/${program.id}`} className={`hover:underline ${className}`}>{program.school}</Link>;
}

/** One program's games: week, opponent, and the result or "Open week". */
export function ScheduleList({ index, programId }: { index: LeagueView; programId: string }) {
  const mine = index.gamesByProgram.get(programId) ?? [];
  const byWeek = new Map(mine.map(g => [g.week, g]));
  // The 14 weeks of the regular season, then only the postseason weeks this program played in.
  const weeks = [...Array.from({ length: 14 }, (_, i) => i + 1), ...mine.filter(g => g.week > 14).map(g => g.week)];
  return (
    <ul className={`${card} divide-y`} style={border}>
      {weeks.map(week => {
        const g = byWeek.get(week);
        if (!g) {
          return (
            <li key={week} className="flex items-center gap-3 px-3 py-2.5 text-sm text-[var(--text-sec)]" style={border}>
              <span className="w-14 shrink-0 text-xs font-semibold">Week {week}</span>Open week
            </li>
          );
        }
        const home = g.homeId === programId;
        const opponent = index.programs.get(home ? g.awayId : g.homeId)!;
        const us = home ? g.homeScore : g.awayScore, them = home ? g.awayScore : g.homeScore;
        return (
          <li key={week} className="flex items-center gap-3 px-3 py-2.5 text-sm" style={border}>
            <span className="w-14 shrink-0 text-xs font-semibold text-[var(--text-sec)]">{g.kind ? (g.kind === 'bowl' ? 'Bowl' : g.kind === 'title' ? 'Title' : `Rd ${g.round}`) : `Week ${week}`}</span>
            <span className="w-5 shrink-0 text-xs text-[var(--text-sec)]">{g.neutral ? 'vs' : home ? 'vs' : 'at'}</span>
            <Badge program={opponent} size={26} />
            <span className="min-w-0 flex-1 truncate">
              <ProgramLink program={opponent} className="font-semibold" />
              <span className="ml-2 hidden text-xs text-[var(--text-sec)] sm:inline">{recordText(index.standings.get(opponent.id))}{g.rivalry ? ' · rivalry' : g.conference ? '' : ' · non-conference'}</span>
            </span>
            {g.played ? (
              <Link href={`/league/game/${g.id}`} className="shrink-0 font-semibold hover:underline">
                <span style={{ color: us > them ? 'var(--green)' : 'var(--red)' }}>{us > them ? 'W' : 'L'}</span> {us}-{them}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** How many at each position start: the first names on the depth chart. */
export const STARTERS: Record<Position, number> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
export const DEPTH_LABELS = ['Starter', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
export const depthLabel = (i: number) => DEPTH_LABELS[i] ?? `${i + 1}th`;
const POSITION_NAMES: Record<Position, string> = {
  QB: 'Quarterbacks', RB: 'Running Backs', WR: 'Wide Receivers', TE: 'Tight Ends', OL: 'Offensive Line', DL: 'Defensive Line',
  LB: 'Linebackers', CB: 'Cornerbacks', S: 'Safeties', K: 'Kickers', P: 'Punters',
};

/**
 * BS Football's rating colours, placed on the college scale (ratings run lower
 * here): green for the country's best 1%, blue for the best 10%, amber for the
 * top half, red below it.
 */
export function ovrTone(scale: RatingScale, overall: number): { text: string; bg: string } {
  if (overall >= scale.top1) return { text: 'text-green-600', bg: 'bg-green-100' };
  if (overall >= scale.top10) return { text: 'text-blue-600', bg: 'bg-blue-100' };
  if (overall >= scale.median) return { text: 'text-amber-600', bg: 'bg-amber-50' };
  return { text: 'text-red-600', bg: 'bg-red-50' };
}

const pill = (on: boolean) =>
  `shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${on ? 'bg-blue-600 text-white' : 'text-[var(--text-sec)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'}`;

/** The title and the Roster / Depth Chart tabs above your team's pages, as in BS Football. */
export function TeamHeader({ program, tab, meta }: { program: Program; tab: 'roster' | 'depth'; meta?: ReactNode }) {
  return (
    <div className="mb-3 sm:mb-4">
      <QuickNav current="/league/roster" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">{program.school} {program.nickname} {tab === 'roster' ? 'Roster' : 'Depth Chart'}</h1>
        <div className="flex w-full gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 sm:w-auto">
          <Link href="/league/roster" aria-current={tab === 'roster' ? 'page' : undefined} className={`flex-1 text-center sm:flex-none ${pill(tab === 'roster')} px-3`}>Roster</Link>
          <Link href="/league/depth" aria-current={tab === 'depth' ? 'page' : undefined} className={`flex-1 text-center sm:flex-none ${pill(tab === 'depth')} px-3`}>Depth Chart</Link>
        </div>
      </div>
      {meta && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--text-sec)]">{meta}</div>}
    </div>
  );
}

/** How many players the program has at each position, over how many of them dress. */
export function RosterComposition({ program }: { program: Program }) {
  return (
    <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Roster Composition</div>
      <div className="grid grid-cols-6 gap-2 gap-y-3 sm:grid-cols-11">
        {POSITIONS.map(pos => {
          const count = program.depthChart[pos].length, dresses = DRESSED_QUOTA[pos];
          return (
            <div key={pos} className="text-center">
              <div className={`text-sm font-black ${count < dresses ? 'text-red-600' : count === dresses ? 'text-amber-600' : 'text-green-600'}`}>{count}</div>
              <div className="text-[10px] text-[var(--text-sec)]">{pos}</div>
              <div className="text-[10px] text-[var(--text-sec)]">{dresses} dress</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type SortKey = 'pos' | 'name' | 'class' | 'ovr' | 'pot' | 'stars';

/** A program's players in one table, as BS Football's roster: position filter, sortable columns, depth-chart order by default. */
export function RosterTables({ index, program }: { index: LeagueView; program: Program }) {
  const scale = useMemo(() => ratingScale(index.league.players), [index.league.players]);
  const [filter, setFilter] = useState<Position | 'ALL'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('pos');
  const [asc, setAsc] = useState(true);

  const rows = useMemo(() => {
    const list = POSITIONS.filter(pos => filter === 'ALL' || pos === filter).flatMap(pos =>
      program.depthChart[pos].map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p).map((player, depth) => ({ player, pos, depth })));
    if (sortKey === 'pos') return asc ? list : [...list].reverse();
    const value = (p: CollegePlayer): number | string =>
      sortKey === 'name' ? `${p.lastName} ${p.firstName}` : sortKey === 'class' ? CLASS_YEARS.indexOf(p.classYear) : sortKey === 'ovr' ? p.ratings.overall : sortKey === 'pot' ? p.potential : p.stars;
    return [...list].sort((a, b) => {
      const x = value(a.player), y = value(b.player);
      const d = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number);
      return asc ? d : -d;
    });
  }, [index.players, program.depthChart, filter, sortKey, asc]);

  const sortBy = (key: SortKey) => {
    if (key === sortKey) setAsc(v => !v);
    else { setSortKey(key); setAsc(key === 'pos' || key === 'name'); }
  };
  const th = 'py-2 px-2 text-xs font-bold uppercase tracking-wider';
  const sortTh = (k: SortKey, className: string, children: ReactNode) => (
    <th key={k} aria-sort={sortKey === k ? (asc ? 'ascending' : 'descending') : undefined} className={`${th} ${className} ${sortKey === k ? 'text-blue-600' : 'text-[var(--text-sec)]'}`}>
      <button onClick={() => sortBy(k)} className="uppercase tracking-wider transition-colors hover:text-[var(--text)]">
        {children}{sortKey === k ? (asc ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );

  return (
    <>
      <div className="no-scrollbar mb-3 flex flex-nowrap gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 sm:mb-4 sm:w-fit sm:flex-wrap" role="group" aria-label="Position">
        <button onClick={() => setFilter('ALL')} aria-pressed={filter === 'ALL'} className={pill(filter === 'ALL')}>ALL</button>
        {POSITIONS.map(pos => <button key={pos} onClick={() => setFilter(pos)} aria-pressed={filter === pos} className={pill(filter === pos)}>{pos}</button>)}
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="sticky-col w-full min-w-[700px] text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              {sortTh('name', 'w-56 pl-3 text-left', 'Name')}
              {sortTh('pos', 'w-12 text-center', 'Pos')}
              {sortTh('class', 'w-14 text-center', 'Class')}
              {sortTh('ovr', 'w-12 text-center', 'Ovr')}
              {sortTh('pot', 'w-12 text-center', 'Pot')}
              {sortTh('stars', 'w-20 text-center', 'Stars')}
              <th className={`${th} w-28 text-left text-[var(--text-sec)]`}>Ht / Wt</th>
              <th className={`${th} text-left text-[var(--text-sec)]`}>From</th>
              <th className={`${th} w-28 pr-3 text-center text-[var(--text-sec)]`}>Role</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ player: p, pos, depth }, i) => {
              const tone = ovrTone(scale, p.ratings.overall);
              const starter = depth < STARTERS[pos], dresses = depth < DRESSED_QUOTA[pos];
              const newGroup = sortKey === 'pos' && filter === 'ALL' && (i === 0 || rows[i - 1].pos !== pos);
              return (
                <Fragment key={p.id}>
                  {newGroup && (
                    <tr>
                      <td colSpan={9} className="bg-[var(--surface-2)]/50 px-3 pb-1 pt-3">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-sec)]">{POSITION_NAMES[pos]}</span>
                      </td>
                    </tr>
                  )}
                  <tr className={`border-t border-[var(--border)] transition-colors duration-150 hover:bg-[var(--surface-2)] ${dresses ? '' : 'opacity-70'}`}>
                    <td className="py-2 pl-3 pr-2">
                      <Link href={`/league/player/${p.id}`} className="font-semibold transition-colors hover:text-blue-600">{p.firstName} {p.lastName}</Link>
                      <InjuryTag player={p} />
                    </td>
                    <td className="px-2 py-2 text-center"><span className="text-xs font-bold">{p.subPosition ?? p.position}</span></td>
                    <td className="px-2 py-2 text-center tabular-nums">{classLabel(p.classYear)}</td>
                    <td className="px-2 py-2 text-center"><span className={`rounded px-1.5 py-0.5 text-sm font-black ${tone.text} ${tone.bg}`}>{p.ratings.overall}</span></td>
                    <td className={`px-2 py-2 text-center text-xs font-bold ${ovrTone(scale, p.potential).text}`}>{p.potential}</td>
                    <td className="px-2 py-2 text-center text-xs text-amber-500" aria-label={`${p.stars} stars`}>{'★'.repeat(p.stars)}</td>
                    <td className="px-2 py-2 text-xs tabular-nums text-[var(--text-sec)]">{p.height} / {p.weight}</td>
                    <td className="px-2 py-2 text-xs text-[var(--text-sec)]">{p.homeState}</td>
                    <td className="py-2 pl-2 pr-3 text-center">
                      <span className={`text-[10px] font-bold uppercase tracking-wide ${starter ? 'text-green-600' : 'text-[var(--text-sec)]'}`}>
                        {dresses ? depthLabel(depth) : 'Not dressed'}
                      </span>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * One game as BS Football's bracket card: the two teams over a hairline, the
 * winner in bold and the loser dimmed. Links to the box score once it has been
 * played. `seeds` adds each team's playoff seed.
 */
export function GameRow({ index, game, seeds }: { index: LeagueView; game: Game; seeds?: string[] }) {
  const home = index.programs.get(game.homeId)!, away = index.programs.get(game.awayId)!;
  const me = index.user.id;
  const side = (p: Program, score: number, won: boolean) => (
    <span className={`flex items-center gap-2 py-1.5 ${game.played && won ? 'font-semibold' : ''} ${game.played && !won ? 'opacity-40' : ''}`}>
      {seeds && <span className="w-5 shrink-0 text-right text-[10px] text-[var(--text-sec)]">{seeds.indexOf(p.id) + 1 || ''}</span>}
      <Badge program={p} size={20} />
      <span className={`min-w-0 flex-1 truncate text-xs ${p.id === me ? 'text-blue-600' : ''}`}>{p.school}</span>
      <span className="shrink-0 font-mono text-[9px] text-[var(--text-sec)]">{recordText(index.standings.get(p.id))}</span>
      {p.id === me && <span className="shrink-0 text-[9px] font-bold text-blue-600">YOU</span>}
      <span className="w-5 shrink-0 text-right font-mono text-sm font-bold">{game.played ? score : ''}</span>
    </span>
  );
  const body = (
    <>
      {side(away, game.awayScore, game.awayScore > game.homeScore)}
      <span className="block border-t border-[var(--border)]" />
      {side(home, game.homeScore, game.homeScore > game.awayScore)}
    </>
  );
  const cls = `block rounded-lg border bg-[var(--surface)] px-2 py-0.5 ${game.homeId === me || game.awayId === me ? 'border-blue-500/50' : 'border-[var(--border)]'}`;
  return game.played
    ? <Link href={`/league/game/${game.id}`} className={`${cls} transition-colors hover:border-blue-500`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}
