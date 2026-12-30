'use client';

import { useMemo, useState } from 'react';
import { NewsCard } from '@/components/league/NewsCard';
import { border } from '@/components/league/parts';
import { newsPage, type NewsItem } from '@/lib/league/news';
import { REGULAR_SEASON_WEEKS } from '@/lib/league/types';
import { useLeague } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const weekName = (week: number) => (week === 0 ? 'Preseason' : week <= REGULAR_SEASON_WEEKS ? `Week ${week}` : `Postseason ${week - REGULAR_SEASON_WEEKS}`);

const FILTERS = [['all', 'All'], ['mine', 'My Team'], ['games', 'Games'], ['other', 'Around the Country']] as const;
type Filter = (typeof FILTERS)[number][0];
const GAME_KINDS = new Set(['yours', 'upset', 'ranked', 'rivalry', 'blowout', 'shootout', 'title', 'playoff', 'champion']);

/** Headlines and short recaps for a week of the season, or for the winter. */
export default function NewsPage() {
  const index = useLeague();
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const [filter, setFilter] = useState<Filter>('all');
  const league = index?.league;
  const page = useMemo(() => (league ? newsPage(league, picked) : null), [league, picked]);
  if (!index || !league || !page) return null;
  const at = page.week === null ? -1 : page.weeks.indexOf(page.week);
  const userId = index.user.id;
  const myGames = new Set((index.gamesByProgram.get(userId) ?? []).map(g => g.id));
  const mine = (item: NewsItem) => item.kind === 'yours' || item.programId === userId
    || (!!item.playerId && index.players.get(item.playerId)?.teamId === userId) || (!!item.gameId && myGames.has(item.gameId));
  const shown = page.items.filter(item => filter === 'all' || (filter === 'mine' ? mine(item) : GAME_KINDS.has(item.kind) === (filter === 'games')));
  const when = page.week === null ? `${league.meta.season} Offseason` : page.week === 0 ? 'Preseason' : `S${league.meta.season} Wk${page.week}`;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-2xl font-black">League News</h1>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="flex w-fit gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">
          {FILTERS.map(([key, label]) => (
            <button key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${filter === key ? 'bg-blue-600 text-white' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}>
              {label}
              {key === 'mine' && <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 text-[10px] text-blue-600">{page.items.filter(mine).length}</span>}
            </button>
          ))}
        </div>
        {page.weeks.length > 1 && (
          <div className="ml-auto flex items-center gap-2">
            <button className={btn} style={border} disabled={at <= 0} onClick={() => setPicked(page.weeks[at - 1])}>Earlier</button>
            <label className="sr-only" htmlFor="news-week">Week</label>
            <select id="news-week" className="rounded-lg border bg-[var(--surface)] px-2 py-1.5 text-xs font-semibold" style={border} value={page.week ?? 0} onChange={e => setPicked(Number(e.target.value))}>
              {page.weeks.map(w => <option key={w} value={w}>{weekName(w)}</option>)}
            </select>
            <button className={btn} style={border} disabled={at < 0 || at >= page.weeks.length - 1} onClick={() => setPicked(page.weeks[at + 1])}>Later</button>
          </div>
        )}
      </div>
      <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{page.title}</h2>
      {shown.length ? (
        <ul className="space-y-3">{shown.map(item => <NewsCard key={item.id} item={item} mine={mine(item)} when={when} />)}</ul>
      ) : (
        <div className="py-16 text-center text-[var(--text-sec)]">
          <div className="mb-2 text-3xl" aria-hidden="true">📰</div>
          <p className="text-sm">{page.items.length ? 'Nothing under this filter.' : 'Nothing to report yet.'}</p>
        </div>
      )}
      {page.week === null && <p className="mt-4 text-xs text-[var(--text-sec)]">Last season&apos;s weekly stories are gone once players start leaving. The scores stay on the Schedule page.</p>}
    </div>
  );
}
