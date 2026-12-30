import Link from 'next/link';
import type { Metadata } from 'next';
import { POS_NAMES, SITE, getPlayers2026 } from '@/lib/content/rosters2026';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

/** /rosters/2026/players — the top players at every position, linking to each player page. */

export const dynamic = 'force-static';

const TOP_N = 30;
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const URL = `${SITE}/rosters/2026/players`;
const TITLE = '2026-27 NBA Player Ratings: Best Players at Every Position';
const DESCRIPTION = `BS Hoops ratings for every 2026-27 NBA player, ranked by position: the top ${TOP_N} point guards, shooting guards, small forwards, power forwards and centers, with contracts and a page for each player.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: ['nba player ratings 2026-27', 'nba player rankings by position', 'best point guards 2026', 'basketball gm ratings'],
  alternates: { canonical: URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL, images: [SHARE_IMAGE] },
};

export default function PlayersHub() {
  const all = getPlayers2026();

  return (
    <ContentFrame wide>
      <JsonLd
        data={breadcrumbJsonLd([
          { label: 'Home', url: `${SITE}/` },
          { label: '2026-27 Rosters', url: `${SITE}/rosters/2026` },
          { label: 'Player Ratings', url: URL },
        ])}
      />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: '2026-27 Rosters', href: '/rosters/2026' }, { label: 'Player Ratings' }]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={{ fontFamily: 'var(--font-display)' }}>2026-27 NBA Player Ratings</h1>
        <p className="text-lg text-[var(--text-sec)] leading-relaxed">
          The best players at every position by BS Hoops overall rating — {all.length.toLocaleString('en-US')} players across all 30 teams, from the same
          real-roster file you play with. Tap a player for his full ratings, contract and trade options.
        </p>
      </header>
      <div className="flex flex-wrap gap-2 mb-8">
        {POSITIONS.map(pos => (
          <a key={pos} href={`#${pos.toLowerCase()}`} className="text-sm px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:text-[var(--accent)]">
            {POS_NAMES[pos].many.replace(/^./, c => c.toUpperCase())}
          </a>
        ))}
      </div>

      {POSITIONS.map(pos => {
        const list = all.filter(p => p.pos === pos).sort((a, b) => a.posRank - b.posRank).slice(0, TOP_N);
        if (!list.length) return null;
        return (
          <section key={pos} id={pos.toLowerCase()} className="mt-10 scroll-mt-20">
            <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>
              Top {list.length} {POS_NAMES[pos].many}
            </h2>
            <ol className="grid sm:grid-cols-2 gap-x-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              {list.map(p => (
                <li key={p.slug} className="flex items-center gap-3 px-2 py-1.5 text-sm border-b border-[var(--border)]">
                  <span className="w-8 text-[var(--text-sec)] tabular-nums">#{p.posRank}</span>
                  <Link href={`/rosters/2026/players/${p.slug}`} className="flex-1 hover:underline" style={{ color: 'var(--accent)' }}>{p.name}</Link>
                  <span className="text-[var(--text-sec)] w-10">{p.team.abbrev}</span>
                  <span className="w-8 text-right font-bold tabular-nums">{p.ovr}</span>
                </li>
              ))}
            </ol>
          </section>
        );
      })}

      <p className="mt-10 text-sm text-[var(--text-sec)]">
        Looking for a specific team? Every player is on his <Link href="/rosters/2026" className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>team&apos;s 2026-27 roster page</Link>.
        For the top 60 in one pyramid, see the <Link href="/player-tiers" className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>player tiers</Link>.
      </p>

      <PlayCta
        title="Run any of these teams"
        body="Start from the real 2026-27 rosters, trade for the players you want and sim the season. Free, in your browser."
        secondary={{ label: 'NBA trade machine', href: '/trade-machine' }}
      />
    </ContentFrame>
  );
}
