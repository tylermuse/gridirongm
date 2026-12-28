import Link from 'next/link';
import { pricingHref } from '@bs/core/analytics/paywall';

/**
 * Server-rendered content section for the homepage. Renders real, crawlable
 * HTML below the interactive game (which is client-rendered). This is what
 * gives "/" genuine content for search engines, without changing the player
 * experience above it.
 *
 * SEO: the homepage ranks on page 1 for "NFL GM simulator" and gets ~93% of
 * BS Football's Google-referred signups, so this section carries the page's
 * only <h1> (the client hero above uses an h2) and leads with that term.
 * Keep copy factual — it must match the game (see src/lib/feedback/helpSheet.ts).
 */

const FEATURES: [string, string][] = [
  ['Real 2026 NFL rosters', 'Start a league from the real 2026 NFL season, picking up at the current week with real rosters, injuries, contracts and head coaches — refreshed every week. Prefer a blank slate? Start a fictional league instead.'],
  ['Deep scouting & the draft', 'A three-tier scouting system means prospects carry real uncertainty. Spend scout points to unlock full reports, then live with your picks as they develop or bust over the years. Real 2027 and 2028 draft classes are built in.'],
  ['A real salary cap', 'A hard cap with dead-cap penalties makes every contract a trade-off. Overpay a free agent and feel it for seasons; cheap rookie deals are your most valuable assets.'],
  ['Trades & free agency', 'Negotiate with 31 AI front offices, work the trade market, and rebuild through free agency — each team runs its own strategy, so the league keeps evolving around you.'],
  ['Live 3D game sim', 'Sim a full season in minutes, follow drive-by-drive play-by-play with full box scores, or watch your games play out snap by snap in live 3D.'],
  ['Multi-season dynasty', 'Player development, aging curves, awards, and full franchise history carry forward. Win now or tank and rebuild — the long game is the point.'],
];

const TOOLS: [string, string, string][] = [
  ['/mock-draft', '2027 NFL mock draft simulator', 'Run a full 2027 mock draft with real prospects, make the picks for your team, then play the season with the class you drafted.'],
  ['/trade-machine', 'NFL trade machine', 'Build a trade between any NFL teams, see how both sides grade it, and start a league with the deal already done.'],
  ['/predictions', 'NFL playoff odds', 'Simulated playoff, division and Super Bowl odds for every team, updated through the season.'],
  ['/predictions/playoff-machine', 'NFL playoff machine', 'Pick the winners of the remaining games and watch every team’s playoff odds re-simulate.'],
  ['/rosters/2026', '2026 NFL team rosters', 'Browse every team’s 2026 roster, ratings and depth chart.'],
  ['/rosters', 'Roster files & eras', 'Download weekly-updated NFL roster files for Football GM, or start a historical era.'],
];

const FAQ: [string, string][] = [
  ['What is an NFL GM simulator?', 'An NFL GM simulator puts you in charge of a pro football franchise’s front office. Instead of controlling players on the field, you make the decisions a general manager makes: drafting, scouting, signing free agents, managing the salary cap, making trades and hiring coaches — then simulate the games to see how your roster performs over many seasons.'],
  ['Is BS Football free?', 'Yes. The whole GM game is free to play in your browser, with no download and no account needed to start. An optional Premium subscription removes ads and adds extras like more scout points and free-agent scout reports, AI-written recaps and unlimited live 3D games.'],
  ['Can I play with real NFL teams and players?', 'Yes. By default a new league starts from the real 2026 NFL season with current rosters, injuries, contracts and head coaches, updated weekly. You can also start a fictional league or a historical era.'],
  ['Does it work on my phone?', 'Yes. BS Football runs in any modern browser on desktop, tablet or phone. Sign in to sync your leagues across devices with cloud saves.'],
  ['How is BS Football different from Madden franchise mode or Football GM?', 'BS Football is a pure front-office game that runs in a browser, with real 2026 NFL rosters updated every week and games you can watch in live 3D. Madden’s franchise mode needs a console and a paid game; Football GM is a great open-source sim but uses fictional players by default and has no 3D game view.'],
];

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ.map(([q, a]) => ({
    '@type': 'Question',
    name: q,
    acceptedAnswer: { '@type': 'Answer', text: a },
  })),
};

const gameJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'VideoGame',
  name: 'BS Football',
  alternateName: 'BS Football NFL GM Simulator',
  url: 'https://bs-football.com/',
  description:
    'A free, browser-based NFL GM simulator. Draft, trade, manage the salary cap and build a dynasty with real 2026 NFL rosters, and watch games in live 3D.',
  genre: ['Sports', 'Simulation', 'Sports management'],
  gamePlatform: ['Web browser', 'Desktop', 'Mobile'],
  applicationCategory: 'GameApplication',
  operatingSystem: 'Any (web browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  publisher: { '@type': 'Organization', name: 'BS Sports GM LLC' },
};

const pill =
  'px-4 py-2 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:border-blue-300 hover:text-blue-700 transition-colors';

export default function HomeIntro() {
  return (
    <section className="border-t border-gray-200 bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(gameJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-3">
          BS Football: a free NFL GM simulator you play in your browser
        </h1>
        <p className="text-lg text-gray-700 leading-relaxed max-w-3xl mb-4">
          BS Football is a browser-based NFL GM simulator. You take over a franchise as its general
          manager — draft rookies, scout prospects, negotiate contracts under a real salary cap, make trades,
          and sim season after season chasing a Super Bowl and building a dynasty. It is free, runs on
          desktop and mobile, and needs no download. You can be running your team in about a minute.
        </p>
        <p className="text-lg text-gray-700 leading-relaxed max-w-3xl mb-8">
          New leagues start from the real 2026 NFL season by default, with this week&apos;s rosters,
          injuries and contracts, so you can take over your favorite team mid-season and try to do better
          than its real front office.
        </p>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 mb-12">
          {FEATURES.map(([title, body]) => (
            <div key={title} className="rounded-xl border border-gray-200 p-5">
              <h3 className="font-bold text-gray-900 mb-2">{title}</h3>
              <p className="text-sm text-gray-600 leading-relaxed">{body}</p>
            </div>
          ))}
        </div>

        <h2 className="text-xl font-bold text-gray-900 mb-4">Free NFL tools</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-12">
          {TOOLS.map(([href, title, body]) => (
            <Link
              key={href}
              href={href}
              className="block rounded-xl border border-gray-200 p-5 hover:border-blue-300 transition-colors"
            >
              <h3 className="font-bold text-blue-700 mb-1">{title}</h3>
              <p className="text-sm text-gray-600 leading-relaxed">{body}</p>
            </Link>
          ))}
        </div>

        <h2 className="text-xl font-bold text-gray-900 mb-4">NFL GM simulator FAQ</h2>
        <div className="max-w-3xl mb-12 divide-y divide-gray-100 border-y border-gray-100">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-4">
              <h3 className="font-semibold text-gray-900 mb-1">{q}</h3>
              <p className="text-sm text-gray-600 leading-relaxed">{a}</p>
            </div>
          ))}
        </div>

        <h2 className="text-xl font-bold text-gray-900 mb-4">Explore BS Football</h2>
        <div className="flex flex-wrap gap-3">
          <Link href="/blog" className={pill}>Strategy guides &amp; blog</Link>
          <Link href="/vs/madden-franchise-mode" className={pill}>BS Football vs Madden franchise mode</Link>
          <Link href="/vs/football-gm" className={pill}>BS Football vs Football GM</Link>
          <Link href="/best/football-gm-games" className={pill}>Best football GM games</Link>
          <Link href={pricingHref('home_intro')} className={pill}>Pricing &amp; Premium</Link>
          <Link href="/about" className={pill}>About</Link>
        </div>

        <div className="mt-10 pt-6 border-t border-gray-100 flex flex-wrap gap-x-6 gap-y-2">
          {[
            ['About', '/about'], ['Contact', '/contact'], ['Privacy Policy', '/privacy'],
            ['Terms of Service', '/terms'], ['Blog', '/blog'], ['Team Rosters', '/rosters/2026'],
          ].map(([label, href]) => (
            <Link key={href} href={href} className="text-sm text-gray-500 hover:text-gray-700 transition-colors">
              {label}
            </Link>
          ))}
        </div>
        <p className="mt-6 text-xs text-gray-400">
          &copy; {new Date().getFullYear()} BS Sports GM LLC. BS Football is an independent football simulation
          and is not affiliated with or endorsed by the National Football League.
        </p>
      </div>
    </section>
  );
}
