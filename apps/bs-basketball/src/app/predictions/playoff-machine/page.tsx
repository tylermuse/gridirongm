import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content/rosters2026';
import { getNbaOdds, type NbaOdds } from '@/lib/predictions/nbaOdds';
import { ratingUncertainty } from '@/lib/predictions/gameModel';
import type { MachineTeam } from '@/lib/predictions/playoffMachine';
import { ARTICLE_PROSE, Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { PlayoffMachine } from './PlayoffMachine';

/**
 * /predictions/playoff-machine: set each conference's final standings, play the
 * play-in and pick every series through the Finals. The Hoops counterpart of BS
 * Football's /predictions/playoff-machine.
 *
 * Same build-time data as /predictions (getNbaOdds: projected standings and
 * team ratings), rebuilt by the weekly deploy. The bracket itself runs in the
 * browser (./PlayoffMachine.tsx on src/lib/predictions/playoffMachine.ts); the
 * heading, the first bracket, the how-it-works copy, the FAQ and the
 * structured data are all in the static HTML.
 *
 * A bracket is shareable through the query string (?e= ?w= ?p= ?team=), which
 * the canonical leaves out.
 */

export const dynamic = 'force-static';

const URL = `${SITE}/predictions/playoff-machine`;
const HUB_URL = `${SITE}/predictions`;

function copy(odds: NbaOdds) {
  return {
    title: `NBA Playoff Machine ${odds.season}: Bracket Predictor & Play-In Simulator`,
    description: `Free NBA playoff bracket predictor for ${odds.season}. Set the final standings, play the play-in tournament and pick every series to the NBA Finals, with win chances for each matchup and a one-click sim.`,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const odds = await getNbaOdds();
  const { title, description } = copy(odds);
  return {
    title,
    description,
    keywords: [
      'nba playoff machine',
      'nba playoff bracket predictor',
      'nba play-in simulator',
      'nba playoff simulator',
      'nba playoff bracket maker',
      'nba playoff picture',
      `nba playoff machine ${odds.season}`,
    ],
    alternates: { canonical: URL },
    openGraph: { title, description, url: URL, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', {
  timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric',
});

/** Questions and answers, shown on the page and sent as FAQPage structured data. */
function faq(odds: NbaOdds): [string, string][] {
  const sims = odds.sims.toLocaleString('en-US');
  return [
    [
      'How does the NBA playoff machine work?',
      'Each conference starts in our projected final standings. Move any team up or down to change the seeds, play the three play-in games, then pick the winner of every best-of-seven series through the NBA Finals. Each matchup shows both teams’ chance to win, and Sim the rest plays out anything you leave open.',
    ],
    [
      'How does the NBA play-in tournament work?',
      'The teams that finish 7th through 10th in each conference play for the last two playoff spots. The 7th-place team hosts the 8th, and the winner is the 7 seed. The 9th-place team hosts the 10th, and the loser is out. The loser of the first game then hosts the winner of the second, and the winner of that game is the 8 seed.',
    ],
    [
      'Where do the win chances come from?',
      'From the same team ratings as our weekly NBA playoff odds: every roster is run through the BS Hoops game engine, then blended with the team’s real point differential. Home court is worth about two and a half points a game. A play-in number is the chance to win that one game, and a series number is the chance to win the best of seven.',
    ],
    [
      'Can I put any team in the playoffs?',
      'Yes. Change a team’s place in the standings with the number beside its name or with the arrows, and the play-in and first-round matchups follow. Picks that no longer fit the new seeds are cleared.',
    ],
    [
      'Does the NBA reseed teams after each round?',
      'No. The bracket is fixed: the winner of 1 against 8 plays the winner of 4 against 5, and the winner of 3 against 6 plays the winner of 2 against 7. The team with the better seed has home court in each series.',
    ],
    [
      'Can I share my bracket?',
      'Yes. Your standings and picks are saved in the page address as you go. Use Copy link, or copy the address from your browser, and anyone who opens it sees the same bracket.',
    ],
    [
      'How is this different from the NBA playoff odds page?',
      `The playoff odds page is our forecast with no picks. It plays out the rest of the regular season and the playoffs ${sims} times, so the seeds change from one simulation to the next. The playoff machine holds the standings where you put them and lets you decide the games.`,
    ],
  ];
}

export default async function PlayoffMachinePage() {
  const odds = await getNbaOdds();
  const { description: DESCRIPTION } = copy(odds);
  const teams: MachineTeam[] = odds.teams.map(t => ({
    abbrev: t.abbrev,
    slug: t.slug,
    city: t.city,
    name: t.name,
    color: t.color,
    conference: t.conference,
    record: t.record,
    projectedWins: t.projectedWins,
    // Playoff games are simulated with the rating a team has once the regular season is over.
    rating: t.playoffRating ?? t.rating,
    ratingSd: t.ratingSd ?? ratingUncertainty(t.record.split('-').reduce((sum, n) => sum + (Number(n) || 0), 0)),
    playoffs: t.playoffs,
    champion: t.champion,
  }));
  const questions = faq(odds);
  const byCity = (c: 'East' | 'West') => odds.teams
    .filter(t => t.conference === c)
    .sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));

  return (
    <ContentFrame wide>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: `NBA Playoff Machine ${odds.season}`,
          alternateName: ['NBA Playoff Bracket Predictor', 'NBA Play-In Simulator'],
          url: URL,
          description: DESCRIPTION,
          applicationCategory: 'SportsApplication',
          operatingSystem: 'Any',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          dateModified: odds.generatedAt,
          publisher: { '@type': 'Organization', name: 'BS Hoops', url: SITE },
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: questions.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        }}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { label: 'Home', url: `${SITE}/` },
          { label: 'NBA Playoff Odds', url: HUB_URL },
          { label: 'NBA Playoff Machine', url: URL },
        ])}
      />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'NBA Playoff Odds', href: '/predictions' }, { label: 'Playoff Machine' }]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={{ fontFamily: 'var(--font-display)' }}>
          NBA Playoff Machine {odds.season}
        </h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">
          Set each conference&apos;s final standings, play the play-in tournament and pick every series through the NBA Finals. Each
          matchup shows both teams&apos; chance to win, from the same model as our{' '}
          <Link href="/predictions" className="font-semibold text-[var(--accent)] hover:underline">NBA playoff odds</Link>. One click sims
          whatever you leave open.
        </p>
        <p className="mt-2 text-sm text-[var(--text-sec)]">
          Standings start in our projected order, with results through {fmtDate(odds.resultsThrough)}. Updated every Monday.
        </p>
      </header>

      <PlayoffMachine teams={teams} season={odds.season} />

      <PlayCta
        title="Rather play the season than predict it?"
        body={`Take over any of the 30 teams with its real ${odds.season} roster, make the trades, and see whether your bracket holds up. Free, in your browser.`}
        secondary={{ label: 'NBA playoff odds for all 30 teams', href: '/predictions' }}
      />

      <section className={`mt-12 max-w-3xl ${ARTICLE_PROSE}`}>
        <h2>How to use the NBA playoff bracket predictor</h2>
        <ol>
          <li>
            <strong>Set the standings.</strong> Each conference starts in the order our <Link href="/predictions">weekly forecast</Link>{' '}
            projects. Use the number beside a team to choose its place, or the arrows to move it one spot.
          </li>
          <li>
            <strong>Play the play-in.</strong> Three games in each conference decide the 7 and 8 seeds. Our{' '}
            <Link href="/glossary/play-in-tournament">play-in tournament explainer</Link> covers the format.
          </li>
          <li>
            <strong>Pick every series.</strong> First round, semifinals, conference finals and the Finals. Tap a team to pick it, and tap
            it again to reopen that series.
          </li>
          <li>
            <strong>Or sim it.</strong> <em>Sim the rest</em> plays out everything you left open, one game at a time, so each series gets
            a length. <em>Pick favorites</em> gives every open game to the team the model favors.
          </li>
        </ol>

        <h2>The rules the bracket follows</h2>
        <ul>
          <li>
            <strong>Who gets in:</strong> the top six in each conference go straight to the first round. Places 7 through 10 play the
            play-in tournament for the last two spots.
          </li>
          <li>
            <strong>First round:</strong> 1 against 8, 4 against 5, 3 against 6 and 2 against 7. The bracket is fixed after that, with
            no reseeding.
          </li>
          <li>
            <strong>Series:</strong> best of seven, with the better seed at home for games 1, 2, 5 and 7.
          </li>
          <li>
            <strong>The Finals:</strong> the NBA gives home court to the team with the better record. The machine has seeds instead of
            records, so it goes to the better seed, and to the team projected for more wins when the seeds match.
          </li>
          <li>
            <strong>Win chances:</strong> each team&apos;s rating is the one it has when the regular season ends, after most current
            injuries have healed. Ratings and home court turn into a chance to win one game, and those into a
            series. No rating is exact, so the model allows for each team being better or worse than it looks, and a team you pick to
            win an upset gets some credit for it in the next round.
          </li>
          <li>
            <strong>Title chances:</strong> the table beside the Finals works out every way the open games can go, with your standings
            and picks held fixed. It is calculated rather than simulated, so it does not change when you reload.
          </li>
        </ul>
        <p>Results and schedule come from public NBA data; ratings come from BS Hoops. These are simulations for fun, not betting advice.</p>
      </section>

      <section className="mt-10 max-w-3xl">
        <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>NBA playoff machine FAQ</h2>
        <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {questions.map(([q, a]) => (
            <div key={q} className="py-4">
              <h3 className="font-bold mb-1">{q}</h3>
              <p className="text-[var(--text-sec)] leading-relaxed">{a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">Keep going</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            { href: '/predictions', label: `NBA playoff odds ${odds.season}`, note: 'Playoff, play-in and title odds for all 30 teams' },
            { href: '/glossary/play-in-tournament', label: 'The play-in tournament, explained', note: 'Who plays, who hosts and who goes home' },
            { href: '/trade-machine', label: 'NBA trade machine', note: 'Build a trade and see whether both teams say yes' },
          ].map(l => (
            <Link key={l.href} href={l.href} prefetch={false} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 hover:border-[var(--accent)] transition-colors">
              <span className="block font-bold">{l.label}</span>
              <span className="block text-sm text-[var(--text-sec)]">{l.note}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">Playoff chances for every team</h2>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {(['East', 'West'] as const).map(c => (
            <div key={c}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{`${c}ern Conference`}</h3>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {byCity(c).map(t => (
                  <li key={t.abbrev}>
                    <Link href={`/predictions/${t.slug}`} prefetch={false} className="hover:text-[var(--accent)] hover:underline">{t.city} {t.name}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </ContentFrame>
  );
}
