'use client';

import Link from 'next/link';
import { border } from '@/components/league/parts';
import { KIND_LABEL, type NewsItem } from '@/lib/league/news';

/** One story: what kind it is, the headline, a sentence or two, and where to read more. */
export function NewsCard({ item }: { item: NewsItem }) {
  return (
    <li className="px-4 py-3" style={border}>
      <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>{KIND_LABEL[item.kind]}</p>
      <p className="mt-0.5 font-bold leading-snug">{item.headline}</p>
      {item.body && <p className="mt-1 text-sm text-[var(--text-sec)]">{item.body}</p>}
      <p className="mt-1 flex flex-wrap gap-x-4 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
        {item.gameId && <Link href={`/league/game/${item.gameId}`} className="hover:underline">Box score</Link>}
        {item.playerId && <Link href={`/league/player/${item.playerId}`} className="hover:underline">Player</Link>}
        {item.programId && <Link href={`/league/program/${item.programId}`} className="hover:underline">Program</Link>}
      </p>
    </li>
  );
}
