'use client';

import { useMemo, useState } from 'react';
import { NewsCard } from '@/components/league/NewsCard';
import { border, card } from '@/components/league/parts';
import { newsPage } from '@/lib/league/news';
import { REGULAR_SEASON_WEEKS } from '@/lib/league/types';
import { useLeague } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const weekName = (week: number) => (week === 0 ? 'Preseason' : week <= REGULAR_SEASON_WEEKS ? `Week ${week}` : `Postseason ${week - REGULAR_SEASON_WEEKS}`);

/** Headlines and short recaps for a week of the season, or for the winter. */
export default function NewsPage() {
  const index = useLeague();
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const league = index?.league;
  const page = useMemo(() => (league ? newsPage(league, picked) : null), [league, picked]);
  if (!index || !league || !page) return null;
  const at = page.week === null ? -1 : page.weeks.indexOf(page.week);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">News</h1>
        <p className="text-sm text-[var(--text-sec)]">Headlines from around the country and a recap of your game, written after every week.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-bold">{page.title}</h2>
        {page.weeks.length > 1 && (
          <>
            <button className={btn} style={border} disabled={at <= 0} onClick={() => setPicked(page.weeks[at - 1])}>Earlier</button>
            <label className="sr-only" htmlFor="news-week">Week</label>
            <select id="news-week" className="rounded-lg border bg-[var(--surface)] px-2 py-1.5 text-xs font-semibold" style={border} value={page.week ?? 0} onChange={e => setPicked(Number(e.target.value))}>
              {page.weeks.map(w => <option key={w} value={w}>{weekName(w)}</option>)}
            </select>
            <button className={btn} style={border} disabled={at < 0 || at >= page.weeks.length - 1} onClick={() => setPicked(page.weeks[at + 1])}>Later</button>
          </>
        )}
      </div>
      {page.items.length ? (
        <ul className={`${card} divide-y`} style={border}>{page.items.map(item => <NewsCard key={item.id} item={item} />)}</ul>
      ) : <p className={`${card} p-4 text-sm text-[var(--text-sec)]`} style={border}>Nothing to report yet.</p>}
      {page.week === null && <p className="text-xs text-[var(--text-sec)]">Last season&apos;s weekly stories are gone once players start leaving. The scores stay on the Schedule page.</p>}
    </div>
  );
}
