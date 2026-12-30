import Link from 'next/link';
import type { Metadata } from 'next';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { getNflOdds, type NflOdds, type NflTeamOdds } from '@/lib/predictions/nflOdds';
import { teamSlug } from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';
import { Bar, Crumbs, Delta, NOTES_PROSE, Panel, SolidCta, TeamBadge, teamColor, type TeamLook } from '@/components/marketing/ToolUi';

/**
 * /predictions — NFL playoff & Super Bowl odds from BS Football's season
 * simulator. Odds are computed at build time (see src/lib/predictions/nflOdds.ts);
 * a weekly Vercel Cron redeploys every Tuesday after Monday Night Football.
 */

export const dynamic = 'force-static';

const URL = 'https://bs-football.com/predictions';

function copy(odds: NflOdds) {
  const sims = odds.sims.toLocaleString('en-US');
  return {
    title: `NFL Playoff Odds ${odds.season}: We Simulated the Rest of the Season ${sims} Times`,
    description: `Week ${odds.week} NFL playoff, division and Super Bowl odds for every team, from ${sims} simulations of the remaining ${odds.season} schedule. Updated weekly.`,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const odds = await getNflOdds();
  const { title, description } = copy(odds);
  return {
    title: `NFL Playoff & Super Bowl Odds — Week ${odds.week}, ${odds.season} | BS Football`,
    description,
    keywords: ['nfl playoff odds', 'nfl playoff chances', 'super bowl odds', `nfl playoff odds week ${odds.week}`, 'nfl playoff predictions', 'nfl season simulator'],
    alternates: { canonical: URL },
    openGraph: { title, description, url: URL, images: [SHARE_IMAGE] },
  };
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', {
  timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric',
});

function pct(v: number): string {
  if (v >= 99.95) return '>99.9%';
  if (v > 0 && v < 0.1) return '<0.1%';
  return `${v.toFixed(1)}%`;
}

type Looks = Map<string, TeamLook>;

/** Seven teams per conference make the playoffs. */
const PLAYOFF_SPOTS = 7;

function ConferenceTable({ conference, teams, looks }: { conference: string; teams: NflTeamOdds[]; looks: Looks }) {
  const rows = [...teams].sort((a, b) => b.playoffs - a.playoffs || b.champion - a.champion);
  return (
    <Panel title={conference} aside="Sorted by playoff odds" className="mt-6">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="sticky left-0 bg-gray-50 py-2.5 pl-4 pr-3 text-left font-semibold sm:pl-5">Team</th>
              <th className="px-3 py-2.5 text-left font-semibold">Playoffs</th>
              <th className="px-3 py-2.5 text-right font-semibold">Win SB</th>
              <th className="px-3 py-2.5 text-right font-semibold" title="Average final wins across all simulations">Proj. W</th>
              <th className="px-3 py-2.5 text-right font-semibold">Win Div.</th>
              <th className="px-3 py-2.5 text-right font-semibold">#1 Seed</th>
              <th className="px-3 py-2.5 text-right font-semibold">Win Conf.</th>
              <th className="py-2.5 pl-3 pr-4 text-right font-semibold sm:pr-5" title="Change in playoff odds since last week's results, in percentage points">Wk Δ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => {
              const inField = i < PLAYOFF_SPOTS;
              const faded = t.playoffs < 1;
              return (
                <tr key={t.abbrev} className={`group ${i === PLAYOFF_SPOTS ? 'border-t-2 border-dashed border-gray-300' : 'border-t border-gray-100'}`}>
                  <td className="sticky left-0 bg-white py-2.5 pl-4 pr-3 sm:pl-5">
                    <Link href={`/predictions/${teamSlug(t)}`} className="flex items-center gap-2.5">
                      <span className={`w-4 shrink-0 text-right text-xs tabular-nums ${inField ? 'font-bold text-gray-900' : 'text-gray-400'}`}>{i + 1}</span>
                      <TeamBadge team={looks.get(t.abbrev)} />
                      <span className="min-w-0">
                        <span className={`block whitespace-nowrap font-semibold group-hover:text-blue-600 ${faded ? 'text-gray-500' : 'text-gray-900'}`}>
                          <span className="hidden sm:inline">{t.city} </span>{t.name}
                        </span>
                        <span className="block whitespace-nowrap text-xs text-gray-500">{t.record}<span className="hidden sm:inline"> · {t.division}</span></span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2">
                      <span className={`w-14 shrink-0 text-right font-bold tabular-nums ${faded ? 'text-gray-400' : 'text-gray-900'}`}>{pct(t.playoffs)}</span>
                      <Bar value={t.playoffs} tone={t.playoffs >= 50 ? 'bg-blue-600' : 'bg-blue-300'} className="hidden w-20 sm:block lg:w-28" />
                    </span>
                  </td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${t.champion >= 5 ? 'font-bold text-blue-700' : t.champion >= 0.5 ? 'text-gray-800' : 'text-gray-400'}`}>{pct(t.champion)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-gray-800">{t.projectedWins.toFixed(1)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${t.division_title >= 50 ? 'font-semibold text-gray-900' : t.division_title >= 1 ? 'text-gray-700' : 'text-gray-400'}`}>{pct(t.division_title)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${t.topSeed >= 1 ? 'text-gray-700' : 'text-gray-400'}`}>{pct(t.topSeed)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${t.conference_title >= 1 ? 'text-gray-700' : 'text-gray-400'}`}>{pct(t.conference_title)}</td>
                  <td className="py-2.5 pl-3 pr-4 text-right text-xs sm:pr-5"><Delta value={t.playoffsChange} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-500 sm:px-5">
        The dashed line is the playoff cut: the top {PLAYOFF_SPOTS} by odds are in the field today.
      </p>
    </Panel>
  );
}

export default async function PredictionsPage() {
  const odds = await getNflOdds();
  const { title: TITLE, description: DESCRIPTION } = copy(odds);
  const favorites = [...odds.teams].sort((a, b) => b.champion - a.champion).slice(0, 5);
  const afc = odds.teams.filter(t => t.conference === 'AFC');
  const nfc = odds.teams.filter(t => t.conference === 'NFC');
  // Logos and colours come from the same team list the mock draft uses.
  const looks: Looks = new Map(getMockDraftData().teams.map((t) => [t.abbrev, { abbrev: t.abbrev, colors: t.colors, logo: t.imgURL }]));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: TITLE,
    description: DESCRIPTION,
    url: URL,
    dateModified: odds.generatedAt,
    creator: { '@type': 'Organization', name: 'BS Football', url: 'https://bs-football.com' },
    isAccessibleForFree: true,
    variableMeasured: ['Playoff probability', 'Division title probability', 'Super Bowl probability', 'Projected wins'],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <article className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <Crumbs items={[{ label: 'Home', href: '/' }, { label: 'NFL Playoff Odds' }]} />

        <header className="mb-6">
          <p className="mb-3 inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-blue-700">
            Week {odds.week} · updated every Tuesday
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 leading-tight">{TITLE}</h1>
          <p className="mt-3 text-gray-600">
            Odds entering <strong className="text-gray-900">Week {odds.week}</strong> · results through {fmtDate(odds.resultsThrough)} ·{' '}
            {odds.completedGames} games played, {odds.remainingGames} to go. New odds every Tuesday.
          </p>
        </header>

        <section>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-500">Super Bowl favorites</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {favorites.map((t, i) => {
              const look = looks.get(t.abbrev);
              return (
                <Link
                  key={t.abbrev}
                  href={`/predictions/${teamSlug(t)}`}
                  className={`group overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition-colors hover:border-blue-400 ${i === 4 ? 'hidden sm:block' : ''}`}
                >
                  <span className="block h-1.5" style={{ backgroundColor: teamColor(look) }} aria-hidden="true" />
                  <span className="block p-4">
                    <span className="flex items-center gap-2.5">
                      <TeamBadge team={look} size="md" />
                      <span className="min-w-0">
                        <span className="block truncate font-bold leading-tight text-gray-900 group-hover:text-blue-600">{t.name}</span>
                        <span className="block text-xs text-gray-500">#{i + 1} · {t.record}</span>
                      </span>
                    </span>
                    <span className="mt-3 block text-3xl font-bold tabular-nums text-gray-900">{pct(t.champion)}</span>
                    <span className="block text-xs text-gray-500">to win the Super Bowl</span>
                    <Bar value={(t.champion / Math.max(favorites[0].champion, 1)) * 100} className="mt-2.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="mt-6">
          <SolidCta
            title="Try the NFL Playoff Machine"
            body="Pick winners for the games left and watch every team's odds change."
            href="/predictions/playoff-machine"
            label="Pick games →"
          />
        </div>

        <ConferenceTable conference="AFC" teams={afc} looks={looks} />
        <ConferenceTable conference="NFC" teams={nfc} looks={looks} />

        <div className="mt-6">
          <SolidCta
            tone="light"
            title="Think your team deserves better odds?"
            body="Take over any NFL team with its real roster and run the rest of the season yourself. Free, in your browser."
            href="/"
            label="Take over a team →"
          />
        </div>

        <Panel className="mt-6">
          <div className={`px-5 py-6 sm:px-8 sm:py-8 ${NOTES_PROSE}`}>
          <h2>How these odds work</h2>
          <p>
            Every week we take the real {odds.season} standings and the remaining schedule, then play out the rest of the season{' '}
            {odds.sims.toLocaleString('en-US')} times. Each percentage is the share of those simulated seasons in which a team reached
            that milestone. Projected wins are the average final win total across all of them.
          </p>
          <ul>
            <li><strong>Team strength</strong> starts from BS Football&apos;s player ratings for each team&apos;s healthy starters, using the current NFL rosters and injury report that power the game. Injured players return as their injuries run out.</li>
            <li><strong>Real results count more as the season goes on.</strong> Each team&apos;s rating is blended with its actual point differential per game; by midseason the results carry most of the weight.</li>
            <li><strong>Home field</strong> is worth about two points. International and other neutral-site games get none.</li>
            <li><strong>Playoffs</strong> follow the NFL format: four division winners and three wild cards per conference, a bye for each #1 seed, and reseeding after the wild-card round.</li>
            <li><strong>Tiebreakers are simplified:</strong> win percentage, then head-to-head, division record (for division rivals), conference record, then a coin flip. The NFL&apos;s full procedure has more steps, so very close races can differ slightly.</li>
          </ul>
          <p>Results and schedule come from public NFL data; ratings come from BS Football. These are simulations for fun, not betting advice.</p>

          <h2>Frequently asked questions</h2>
          <h3>How often are the odds updated?</h3>
          <p>Every Tuesday morning, after Monday Night Football, using the latest rosters and injury report in the game.</p>
          <h3>Why do my team&apos;s odds differ from other sites?</h3>
          <p>Every model rates teams differently. Ours starts from BS Football&apos;s player ratings and leans more on real results as the season goes on. Other sites use betting markets, Elo, or play-by-play efficiency.</p>
          <h3>Can I simulate the season myself?</h3>
          <p>Yes. In BS Football you can take over any team with its current roster, make trades and signings, and sim or play out the rest of the season. <Link href="/">Start a league</Link>.</p>
          </div>
        </Panel>

        <p className="mt-6 text-xs text-gray-400 max-w-3xl">
          BS Football is an independent simulation and is not affiliated with or endorsed by the National Football League.
        </p>
      </article>
    </>
  );
}
