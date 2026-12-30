'use client';

import Link from 'next/link';
import { Chip } from '@/components/league/parts';
import { KIND_LABEL, type NewsItem, type NewsKind } from '@/lib/league/news';

/** Each kind of story's tag: an icon, and the colours of the tag and the card's left edge. As BS Football's news badges. */
const TONE = {
  blue: { edge: 'border-l-blue-500', tag: 'bg-blue-100 text-blue-700' },
  red: { edge: 'border-l-red-500', tag: 'bg-red-100 text-red-700' },
  amber: { edge: 'border-l-amber-500', tag: 'bg-amber-100 text-amber-700' },
  green: { edge: 'border-l-green-500', tag: 'bg-green-100 text-green-700' },
  purple: { edge: 'border-l-purple-500', tag: 'bg-purple-100 text-purple-700' },
  slate: { edge: 'border-l-slate-400', tag: 'bg-slate-100 text-slate-700' },
};
const BADGE: Record<NewsKind, { icon: string; tone: keyof typeof TONE }> = {
  yours: { icon: '🏈', tone: 'blue' }, upset: { icon: '😱', tone: 'red' }, ranked: { icon: '📈', tone: 'purple' }, rivalry: { icon: '⚔️', tone: 'amber' },
  star: { icon: '⭐', tone: 'amber' }, blowout: { icon: '💥', tone: 'red' }, shootout: { icon: '🎆', tone: 'purple' }, unbeaten: { icon: '🔥', tone: 'green' },
  recruiting: { icon: '⭐', tone: 'green' }, title: { icon: '🏆', tone: 'amber' }, playoff: { icon: '🏆', tone: 'purple' }, champion: { icon: '👑', tone: 'amber' },
  award: { icon: '🎖️', tone: 'amber' }, coach: { icon: '🎓', tone: 'slate' }, portal: { icon: '🔄', tone: 'blue' }, signing: { icon: '✍️', tone: 'green' }, preseason: { icon: '📋', tone: 'slate' },
};

/** One story: what kind it is, the headline, a sentence or two, and where to read more. */
export function NewsCard({ item, mine, when }: { item: NewsItem; mine?: boolean; when?: string }) {
  const badge = BADGE[item.kind], tone = TONE[badge.tone];
  return (
    <li className={`rounded-xl border border-l-[3px] p-4 ${tone.edge} ${mine ? 'border-b-blue-500/40 border-r-blue-500/40 border-t-blue-500/40 bg-blue-500/5' : 'border-b-[var(--border)] border-r-[var(--border)] border-t-[var(--border)] bg-[var(--surface)]'}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tone.tag}`}><span aria-hidden="true">{badge.icon}</span>{KIND_LABEL[item.kind]}</span>
        {mine && <Chip tone="blue" size="sm">Your Team</Chip>}
        {when && <span className="ml-auto shrink-0 text-xs text-[var(--text-sec)]">{when}</span>}
      </div>
      <p className="text-sm">{item.headline}</p>
      {item.body && <p className="mt-2 text-xs leading-relaxed text-[var(--text-sec)]">{item.body}</p>}
      {(item.gameId || item.playerId || item.programId) && (
        <p className="mt-2 flex flex-wrap gap-x-4 text-xs font-semibold text-blue-600">
          {item.gameId && <Link href={`/league/game/${item.gameId}`} className="hover:underline">Box score</Link>}
          {item.playerId && <Link href={`/league/player/${item.playerId}`} className="hover:underline">Player</Link>}
          {item.programId && <Link href={`/league/program/${item.programId}`} className="hover:underline">Program</Link>}
        </p>
      )}
    </li>
  );
}
