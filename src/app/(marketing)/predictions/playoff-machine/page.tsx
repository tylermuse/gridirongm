import Link from 'next/link';
import type { Metadata } from 'next';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { getNflOdds } from '@/lib/predictions/nflOdds';
import { teamSlug } from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';
import PlayoffMachine, { type PlayoffMachineTeam } from '@/components/predictions/PlayoffMachine';
import type { MachineGame } from '@/lib/predictions/playoffMachine';

/**
 * /predictions/playoff-machine — pick winners for the rest of the NFL season
 * and re-simulate playoff odds in the browser. Uses the same weekly build-time
 * data as /predictions (game win probabilities + team ratings from nflOdds.ts);
 * the simulation itself runs client-side (src/lib/predictions/playoffMachine.ts).
 * Scenarios are shareable: ?p=13BUF.14KC (week + winner), ?t=13BUF (ties) & ?team=buf.
 */

export const dynamic = 'force-static';

const URL = 'https://bs-football.com/predictions/playoff-machine';

export async function generateMetadata(): Promise<Metadata> {
  const odds = await getNflOdds();
  const title = `NFL Playoff Machine ${odds.season}: Pick the Winners, See Your Team's Playoff Odds`;
  const description = `Pick winners for the remaining ${odds.season} NFL games and instantly re-simulate every team's playoff, division, #1 seed and Super Bowl odds. Free, updated every week, shareable scenarios.`;
  return {
    title: `${title} | BS Football`,
    description,
    keywords: ['nfl playoff machine', 'nfl playoff simulator', 'nfl playoff scenarios', 'playoff picture simulator', 'can my team make the playoffs', `nfl playoff machine ${odds.season}`],
    alternates: { canonical: URL },
    openGraph: { title, description, url: URL, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

export default async function PlayoffMachinePage() {
  const odds = await getNflOdds();
  const look = new Map(getMockDraftData().teams.map((t) => [t.abbrev, t]));
  const teams: PlayoffMachineTeam[] = odds.teams.map((t) => ({
    abbrev: t.abbrev,
    city: t.city,
    name: t.name,
    conference: t.conference,
    division: t.division,
    rating: t.rating,
    slug: teamSlug(t),
    color: look.get(t.abbrev)?.colors[0] ?? '',
    color2: look.get(t.abbrev)?.colors[1] ?? '',
    logo: look.get(t.abbrev)?.imgURL ?? '',
  }));
  const games: MachineGame[] = (odds.games ?? []).map((g) => ({
    week: g.week, date: g.date, home: g.home, away: g.away, neutral: g.neutral,
    done: g.done, homePts: g.homePts, awayPts: g.awayPts, homeWinProb: g.homeWinProb,
  }));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'BS Football', item: 'https://bs-football.com' },
          { '@type': 'ListItem', position: 2, name: 'NFL Playoff Odds', item: 'https://bs-football.com/predictions' },
          { '@type': 'ListItem', position: 3, name: 'NFL Playoff Machine', item: URL },
        ],
      },
      {
        '@type': 'WebApplication',
        name: `NFL Playoff Machine ${odds.season}`,
        url: URL,
        applicationCategory: 'SportsApplication',
        operatingSystem: 'Any (web browser)',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        dateModified: odds.generatedAt,
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <article className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-12 sm:pt-4">
        {games.length ? (
          <PlayoffMachine teams={teams} games={games} season={odds.season} throughWeek={odds.week - 1} />
        ) : (
          <>
            <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 mb-2">NFL Playoff Machine {odds.season}</h1>
            <p className="text-gray-600">The schedule is updating. Check back shortly, or see the <Link href="/predictions" className="text-blue-600 hover:underline">current playoff odds</Link>.</p>
          </>
        )}

        <div className="mt-14 flex flex-wrap items-center gap-4 border-t border-gray-200 pt-6">
          <p className="text-gray-700 flex-1 min-w-64">
            <strong className="text-gray-900">Rather play it out yourself?</strong> Take over any team with its real roster and run the rest of the season in BS Football. Free, in your browser.
          </p>
          <Link href="/" className="h-10 inline-flex items-center px-5 bg-gray-900 text-white text-sm font-semibold hover:bg-gray-700">
            Play BS Football
          </Link>
        </div>

        <section className="mt-12 max-w-3xl prose prose-gray prose-p:text-gray-700 prose-li:text-gray-700 prose-headings:text-gray-900">
          <h2>How the playoff machine works</h2>
          <p>
            Every game left starts with the favorite picked. Tap the other team for an upset, tap <strong>Tie</strong> for a tie, or tap a picked team again to leave
            the game open. The playoff picture and standings show the season your picks produce, with the favorite winning anything you leave open, so every team
            reads <strong>In</strong>, <strong>Out</strong> or <strong>Bye</strong>.
          </p>
          <ul>
            <li><strong>Seeding</strong> follows the NFL format: four division winners and three wild cards per conference. The #1 seed gets a bye.</li>
            <li><strong>Tiebreakers</strong> follow the NFL procedure in order: head-to-head, division record, common games, conference record, strength of victory, then strength of schedule. The league&apos;s later steps use points scored, which a picked game doesn&apos;t have, so a tie that survives all of that goes to the stronger team.</li>
            <li><strong>Follow one team</strong> with the button at the top right (or tap any team) to see its seed, why it landed there, and every game it has left. <strong>Win out</strong> picks that team in all of them.</li>
            <li><strong>Odds</strong> appear when you leave games open. Open games are played out {(2000).toLocaleString('en-US')} times in your browser using the same win chances as our <Link href="/predictions">weekly NFL playoff odds</Link>, which come from BS Football&apos;s player ratings for each team&apos;s healthy starters blended with real point differential. The odds use a shorter tiebreaker list than the picture, so a razor-thin race can differ by a few points.</li>
          </ul>

          <h2>Frequently asked questions</h2>
          <h3>Can I share my scenario?</h3>
          <p>Yes. Your picks are saved in the page address as you go. Copy the address from your browser and anyone who opens it sees the same picks.</p>
          <h3>Why don&apos;t I see playoff percentages?</h3>
          <p>When every game is picked there is only one possible season, so each team is simply in or out. Switch <strong>Start from</strong> to <strong>No picks</strong>, or tap a picked team to leave that game open, and a playoff odds column appears in the standings.</p>
          <h3>What does &quot;What your picks change&quot; show?</h3>
          <p>It compares your scenario with every favorite winning. Each team listed moved: into the playoffs, out of them, or to a different seed.</p>
          <h3>How is this different from the playoff odds page?</h3>
          <p>
            The <Link href="/predictions">playoff odds page</Link> is our straight forecast with no picks, run 10,000 times. Each team also has its own page, like the{' '}
            <Link href={`/predictions/${teams[0]?.slug ?? ''}`}>{teams[0]?.city} {teams[0]?.name} playoff chances</Link>. The playoff machine starts from the same forecast and lets you change the results.
          </p>
        </section>

        <p className="mt-10 text-xs text-gray-400 max-w-3xl">
          BS Football is an independent simulation and is not affiliated with or endorsed by the National Football League. For fun, not betting advice.
        </p>
      </article>
    </>
  );
}
