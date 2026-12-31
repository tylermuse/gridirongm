import Link from 'next/link';
import { JsonLd } from '@/components/content/ContentBits';
import { getPublishedPosts } from '@/lib/content/posts';
import { pricingHref } from '@bs/core/analytics/paywall';

/**
 * Server-rendered "what is BS Hoops" section for the homepage. Passed into the
 * client HomeApp as a slot and shown only on the pre-league splash (below the
 * team picker), so it's real crawlable HTML for search engines without adding
 * anything to the in-league dashboard.
 *
 * SEO: targets "NBA GM simulator", mirroring BS Football's homepage (which ranks
 * on page 1 for "NFL GM simulator" and is its biggest source of subscribers).
 * This section carries the splash's only <h1> (the client hero above uses an h2).
 * Keep copy factual — it must match the game (see src/lib/feedback/helpSheet.ts).
 */

const FEATURES: [string, string][] = [
  ['Real 2026-27 NBA rosters', 'New leagues start from the real 2026-27 NBA season by default, picking up at the current point of the season with real teams, rosters and records. Prefer a blank slate? Start a fictional league instead.'],
  ['Possession-by-possession sim', 'Every game is simulated one possession at a time — shot selection, turnovers, rebounds and fouls — and you can watch your own games live with a shot chart, win probability and game flow.'],
  ['A real soft cap', 'A $165M cap, a luxury tax, two aprons, Bird rights, the Mid-Level and Bi-Annual exceptions, and salary matching in trades. Every rung of the ladder removes a tool.'],
  ['Draft lottery & scouting', 'A 14-team lottery, scouting to reveal hidden potential, and boom-or-bust development that makes every class a gamble.'],
  ['Trades with pick protections', 'Deal players and picks with 29 AI front offices that value youth, contracts and fit differently depending on whether they are rebuilding or chasing a title.'],
  ['Seasons that carry forward', 'Players age and develop every offseason, ownership judges your results, and awards, records and franchise history accumulate over a long save.'],
];

const TOOLS: [string, string, string][] = [
  ['/trade-machine', 'NBA trade machine', 'Build a trade with real 2026-27 contracts and picks. It checks salary matching and the aprons, then gives an AI verdict.'],
  ['/mock-draft', '2027 NBA mock draft simulator', 'Draft for any team over two rounds: the new 16-team lottery, real traded picks and a board of real 2027 prospects.'],
  ['/mock-draft/2027', '2027 NBA mock draft', 'The projected first round with a reason for every pick, lottery odds for all 16 teams and a big board.'],
  ['/predictions', 'NBA playoff & title odds', 'Simulated play-in, playoff and championship odds for every team, updated through the season.'],
  ['/rosters/2026', '2026-27 NBA team rosters', 'Every team’s roster, payroll and ratings, with the deepest rotations, youngest rosters and most cap flexibility.'],
  ['/rosters/2026/players', '2026-27 NBA player ratings', 'Every player ranked by position, with a page for each: full ratings, contract, injury status and trade options.'],
  ['/rosters', 'Roster files & import', 'Download a weekly-updated NBA roster file for Basketball GM, or start a league from one.'],
  ['/glossary/nba-salary-cap-aprons', 'NBA salary cap aprons explained', 'How the tax line and the first and second aprons limit trades and signings.'],
];

const FAQ: [string, string][] = [
  ['What is an NBA GM simulator?', 'An NBA GM simulator puts you in charge of a pro basketball franchise’s front office. Instead of playing the games yourself, you make the decisions a general manager makes: drafting, scouting, trading, signing free agents, managing the salary cap and setting the rotation — then simulate the games to see how your roster performs over many seasons.'],
  ['Is BS Hoops free?', 'Yes. The whole GM game is free to play in your browser, with no download and no account needed to start. An optional Premium subscription adds extras such as more scout points and free-agent intel reports, Team Spotlight episodes and Court Cam, a live 3D view of your games. One subscription covers both BS Hoops and BS Football.'],
  ['Can I play with real NBA teams and players?', 'Yes. By default a new league starts from the real 2026-27 NBA season with real teams, rosters and records, picking up at the current point of the season. You can also start a fictional league with made-up players.'],
  ['Does it work on my phone?', 'Yes. BS Hoops runs in any modern browser on desktop, tablet or phone. Sign in and turn on Cloud Saves in Settings to sync your leagues across devices.'],
  ['How is BS Hoops different from Basketball GM or NBA 2K MyLeague?', 'Basketball GM is a deep, free, open-source browser sim. BS Hoops is also free in the browser and puts its effort into watching your games live, a detailed NBA-style cap with aprons and exceptions, and protected draft picks. NBA 2K’s MyLeague needs a console or PC and a paid game.'],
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

const pill =
  'text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] hover:text-[var(--accent)]';

export default function HomeIntro() {
  const posts = getPublishedPosts().slice(0, 3);
  return (
    <section aria-labelledby="home-intro-title" className="w-full border-t border-[var(--border)] bg-[var(--surface)] mt-4">
      <JsonLd data={faqJsonLd} />
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-12">
        <h1 id="home-intro-title" className="text-3xl sm:text-4xl font-black tracking-tight mb-3" style={{ fontFamily: 'var(--font-display)' }}>
          BS Hoops: a free NBA GM simulator you play in your browser
        </h1>
        <p className="text-[var(--text-sec)] text-base sm:text-lg leading-relaxed max-w-3xl mb-4">
          BS Hoops is a browser-based NBA GM simulator. You take over a franchise as its general manager — draft prospects, trade
          for stars, sign free agents under a realistic soft cap, set your rotation, and sim season after season chasing a banner.
          It is free, runs on desktop and mobile, and needs no download or account to start.
        </p>
        <p className="text-[var(--text-sec)] text-base sm:text-lg leading-relaxed max-w-3xl mb-8">
          New leagues start from the real 2026-27 NBA season by default, with real rosters and records, so you can take over your
          favorite team mid-season and try to do better than its real front office.
        </p>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-10">
          {FEATURES.map(([title, body]) => (
            <div key={title} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <h3 className="font-bold mb-1.5">{title}</h3>
              <p className="text-sm text-[var(--text-sec)] leading-relaxed">{body}</p>
            </div>
          ))}
        </div>

        <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>Free NBA tools</h2>
        <div className="grid gap-4 sm:grid-cols-2 mb-10">
          {TOOLS.map(([href, title, body]) => (
            <Link key={href} href={href} className="block rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 hover:border-[var(--accent)] transition-colors">
              <h3 className="font-bold text-[var(--accent)] mb-1">{title}</h3>
              <p className="text-sm text-[var(--text-sec)] leading-relaxed">{body}</p>
            </Link>
          ))}
        </div>

        <div className="grid gap-8 md:grid-cols-2 mb-10">
          <div>
            <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>How to start</h2>
            <ol className="list-decimal pl-5 space-y-2 text-[15px] leading-relaxed">
              <li><strong>Pick a team</strong> above. The real 2026-27 NBA season is the default; choose &ldquo;Fictional league&rdquo; for made-up players.</li>
              <li><strong>Check your cap sheet</strong> in Finances — are you under the cap, in the tax, or past an apron?</li>
              <li><strong>Set your rotation</strong>: five starters, then your best five reserves in bench slots one through five.</li>
              <li><strong>Sim, adjust, decide</strong> — buyer or seller by the trade deadline, then the lottery, draft and free agency.</li>
            </ol>
          </div>
          <div>
            <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>Strategy guides</h2>
            <ul className="space-y-2">
              {posts.map(p => (
                <li key={p.slug}>
                  <Link href={`/blog/${p.slug}`} className="font-semibold hover:text-[var(--accent)]">{p.title}</Link>
                </li>
              ))}
            </ul>
            <Link href="/blog" className="inline-block mt-3 text-sm font-semibold text-[var(--accent)] hover:underline">All guides →</Link>
          </div>
        </div>

        <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>NBA GM simulator FAQ</h2>
        <div className="max-w-3xl mb-10 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-4">
              <h3 className="font-semibold mb-1">{q}</h3>
              <p className="text-sm text-[var(--text-sec)] leading-relaxed">{a}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            ['/vs/basketball-gm', 'BS Hoops vs Basketball GM'],
            ['/vs/nba-2k-myleague', 'BS Hoops vs NBA 2K MyLeague'],
            ['/best/basketball-gm-games', 'Best basketball GM games'],
            ['/glossary/basketball-gm-simulator', 'What is a basketball GM simulator?'],
            ['/blog', 'Strategy blog'],
            [pricingHref('home_intro'), 'Pricing & Premium'],
            ['/about', 'About BS Hoops'],
          ].map(([href, label]) => (
            <Link key={href} href={href} className={pill}>{label}</Link>
          ))}
        </div>
      </div>
    </section>
  );
}
