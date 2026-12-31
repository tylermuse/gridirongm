import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { getNflOdds, type NflGame, type NflOdds, type NflTeamOdds } from '@/lib/predictions/nflOdds';
import { teamSlug } from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';
import { Bar, Crumbs, Delta, Panel, SolidCta, Tag, TeamBadge, teamColor, textOn, type TeamLook } from '@/components/marketing/ToolUi';

/**
 * /predictions/[team] — one team's playoff, division and Super Bowl odds, its
 * division race and its remaining schedule with the model's win probability
 * for each game. Same build-time odds as /predictions (src/lib/predictions/nflOdds.ts),
 * rebuilt by the weekly deploy. Slug = nickname, as on /mock-draft/2027/[team].
 */

export const dynamic = 'force-static';
export const dynamicParams = false;

const BASE_URL = 'https://bs-football.com';
const ROSTER_FILE = 'FBGM_NFL_Roster_2026_Updated.json';

type Params = Promise<{ team: string }>;

export async function generateStaticParams() {
  const odds = await getNflOdds();
  return odds.teams.map((t) => ({ team: teamSlug(t) }));
}

async function load(slug: string) {
  const odds = await getNflOdds();
  const team = odds.teams.find((t) => teamSlug(t) === slug.toLowerCase());
  return { odds, team };
}

function pct(v: number): string {
  if (v >= 99.95) return '>99.9%';
  if (v > 0 && v < 0.1) return '<0.1%';
  return `${v.toFixed(1)}%`;
}

/** Rounded for prose and titles: "91%", "<1%", ">99%". */
function pctShort(v: number): string {
  if (v >= 99.5) return '>99%';
  if (v > 0 && v < 0.5) return '<1%';
  return `${Math.round(v)}%`;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

const fmtLong = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' });

function changeText(v: number | null): string | null {
  if (v === null || Math.abs(v) < 0.5) return null;
  return `${v > 0 ? 'up' : 'down'} ${Math.abs(v).toFixed(1)} points from last week`;
}

/** One game from this team's side. */
interface TeamGame {
  game: NflGame;
  home: boolean;
  opponent: string;
  /** This team's win probability (remaining games only). */
  winProb: number | null;
  result: string | null;
}

function teamGames(odds: NflOdds, abbrev: string): TeamGame[] {
  return (odds.games ?? [])
    .filter((g) => g.home === abbrev || g.away === abbrev)
    .sort((a, b) => a.week - b.week)
    .map((g) => {
      const home = g.home === abbrev;
      const us = home ? g.homePts : g.awayPts;
      const them = home ? g.awayPts : g.homePts;
      return {
        game: g,
        home,
        opponent: home ? g.away : g.home,
        winProb: g.homeWinProb === null ? null : home ? g.homeWinProb : 1 - g.homeWinProb,
        result: g.done ? `${us > them ? 'W' : us < them ? 'L' : 'T'} ${us}-${them}` : null,
      };
    });
}

function title(team: NflTeamOdds, odds: NflOdds): string {
  return `${team.city} ${team.name} Playoff Chances ${odds.season}: ${pctShort(team.playoffs)} Entering Week ${odds.week}`;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { odds, team } = await load((await params).team);
  if (!team) return {};
  const t = title(team, odds);
  const description = `${team.city} ${team.name} (${team.record}) playoff odds: ${pct(team.playoffs)} to make the playoffs, ${pct(team.division_title)} to win the ${team.division}, ${pct(team.champion)} to win the Super Bowl. Projected ${team.projectedWins.toFixed(1)} wins, with win chances for every remaining game. Updated weekly.`;
  const url = `${BASE_URL}/predictions/${teamSlug(team)}`;
  return {
    title: `${t} | BS Football`,
    description,
    keywords: [
      `${team.name.toLowerCase()} playoff chances`,
      `${team.name.toLowerCase()} playoff odds`,
      `${team.city.toLowerCase()} ${team.name.toLowerCase()} playoff picture`,
      `${team.name.toLowerCase()} super bowl odds`,
    ],
    alternates: { canonical: url },
    openGraph: { title: t, description, url, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: t, description, images: [SHARE_IMAGE] },
  };
}

function StatCard({
  label, value, bar, lead, children,
}: {
  label: string;
  value: string;
  /** 0 to 100: draws a bar under the number. */
  bar?: number;
  /** The headline number on the page. */
  lead?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm ${lead ? 'border-blue-300 ring-1 ring-blue-100' : 'border-gray-200'}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${lead ? 'text-blue-700' : 'text-gray-900'}`}>{value}</div>
      {bar !== undefined && <Bar value={bar} className="mt-2" />}
      {children && <div className="mt-1.5">{children}</div>}
    </div>
  );
}

function probClass(p: number): string {
  if (p >= 0.65) return 'text-green-700';
  if (p >= 0.45) return 'text-gray-900';
  return 'text-red-700';
}

export default async function TeamPredictionsPage({ params }: { params: Params }) {
  const { odds, team } = await load((await params).team);
  if (!team) notFound();

  const slug = teamSlug(team);
  const name = `${team.city} ${team.name}`;
  const byAbbrev = new Map(odds.teams.map((t) => [t.abbrev, t]));
  // Logos and colours come from the same team list the mock draft uses.
  const looks = new Map<string, TeamLook>(getMockDraftData().teams.map((t) => [t.abbrev, { abbrev: t.abbrev, colors: t.colors, logo: t.imgURL }]));
  const look = looks.get(team.abbrev);
  const color = teamColor(look);
  const onColor = textOn(color);

  const conf = odds.teams.filter((t) => t.conference === team.conference).sort((a, b) => b.playoffs - a.playoffs);
  const confRank = conf.findIndex((t) => t.abbrev === team.abbrev) + 1;
  const division = odds.teams
    .filter((t) => t.division === team.division)
    .sort((a, b) => b.division_title - a.division_title || b.playoffs - a.playoffs);

  const games = teamGames(odds, team.abbrev);
  const remaining = games.filter((g) => g.winProb !== null);
  const played = games.filter((g) => g.result !== null);
  const toughest = [...remaining].sort((a, b) => a.winProb! - b.winProb!)[0];
  const easiest = [...remaining].sort((a, b) => b.winProb! - a.winProb!)[0];
  const expectedRemainingWins = remaining.reduce((s, g) => s + g.winProb!, 0);
  const lastWeek = changeText(team.playoffsChange);
  const confName = team.conference;

  const pageUrl = `${BASE_URL}/predictions/${slug}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'BS Football', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: 'NFL Playoff Odds', item: `${BASE_URL}/predictions` },
          { '@type': 'ListItem', position: 3, name: `${name} Playoff Chances`, item: pageUrl },
        ],
      },
      {
        '@type': 'Dataset',
        name: title(team, odds),
        url: pageUrl,
        dateModified: odds.generatedAt,
        creator: { '@type': 'Organization', name: 'BS Football', url: BASE_URL },
        isAccessibleForFree: true,
        variableMeasured: ['Playoff probability', 'Division title probability', 'Super Bowl probability', 'Projected wins', 'Game win probability'],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <article className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <Crumbs items={[{ label: 'Home', href: '/' }, { label: 'NFL Playoff Odds', href: '/predictions' }, { label: team.name }]} />

        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="flex items-center gap-4 px-5 py-5 sm:px-7 sm:py-6" style={{ backgroundColor: color, color: onColor }}>
            <TeamBadge team={look} size="lg" />
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
                Week {odds.week} · {team.division} · {team.record}
              </p>
              <h1 className="mt-1 text-2xl font-bold leading-tight sm:text-4xl">
                {name} Playoff Chances {odds.season}
              </h1>
            </div>
          </div>
          <div className="px-5 py-5 sm:px-7 sm:py-6">
            <p className="max-w-3xl text-lg leading-relaxed text-gray-700">
              Entering Week {odds.week}, the {team.name} ({team.record}) make the playoffs in{' '}
              <strong className="text-gray-900">{pct(team.playoffs)}</strong> of our {odds.sims.toLocaleString('en-US')} simulations of the
              rest of the {odds.season} season{lastWeek ? `, ${lastWeek}` : ''}. They win the {team.division} {pct(team.division_title)} of
              the time and the Super Bowl {pct(team.champion)}, and finish with {team.projectedWins.toFixed(1)} wins on average. That&apos;s the{' '}
              {ordinal(confRank)}-best playoff outlook in the {confName}.
            </p>
            <p className="mt-2 text-sm text-gray-500">
              Results through {fmtLong(odds.resultsThrough)} · {odds.remainingGames} games left league-wide · updated every Tuesday.
            </p>
          </div>
        </section>

        <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Make playoffs" value={pct(team.playoffs)} bar={team.playoffs} lead>
            {lastWeek && <span className="text-xs"><Delta value={team.playoffsChange} /> <span className="text-gray-500">this week</span></span>}
          </StatCard>
          <StatCard label={`Win ${team.division}`} value={pct(team.division_title)} bar={team.division_title} />
          <StatCard label="#1 seed" value={pct(team.topSeed)} bar={team.topSeed} />
          <StatCard label={`Win ${confName}`} value={pct(team.conference_title)} bar={team.conference_title} />
          <StatCard label="Win Super Bowl" value={pct(team.champion)} bar={team.champion} />
          <StatCard label="Projected wins" value={team.projectedWins.toFixed(1)}>
            <span className="text-xs text-gray-500">Now {team.record}</span>
          </StatCard>
        </section>

        <Panel title={`${team.division} race`} className="mt-6">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="py-2.5 pl-4 pr-3 text-left font-semibold sm:pl-5">Team</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Record</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Proj. W</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Win Div.</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Playoffs</th>
                  <th className="py-2.5 pl-3 pr-4 text-right font-semibold sm:pr-5">Win SB</th>
                </tr>
              </thead>
              <tbody>
                {division.map((t) => {
                  const me = t.abbrev === team.abbrev;
                  return (
                    <tr key={t.abbrev} className={`border-t border-gray-100 ${me ? 'bg-blue-50' : ''}`}>
                      <td className="whitespace-nowrap py-2.5 pl-4 pr-3 sm:pl-5">
                        <span className="flex items-center gap-2.5">
                          <TeamBadge team={looks.get(t.abbrev)} />
                          {me ? (
                            <span className="font-bold text-gray-900">{t.city} {t.name}</span>
                          ) : (
                            <Link href={`/predictions/${teamSlug(t)}`} className="font-semibold text-gray-900 hover:text-blue-600 hover:underline">
                              {t.city} {t.name}
                            </Link>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{t.record}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{t.projectedWins.toFixed(1)}</td>
                      <td className="px-3 py-2.5">
                        <span className="flex items-center gap-2">
                          <span className="w-14 shrink-0 text-right font-bold tabular-nums text-gray-900">{pct(t.division_title)}</span>
                          <Bar value={t.division_title} className="hidden w-24 sm:block" />
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{pct(t.playoffs)}</td>
                      <td className="py-2.5 pl-3 pr-4 text-right tabular-nums text-gray-700 sm:pr-5">{pct(t.champion)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        {games.length > 0 && (
          <Panel title={`${team.name} remaining schedule and win chances`} className="mt-6">
            <p className="border-b border-gray-200 px-4 py-3 text-sm text-gray-600 sm:px-5">
              {remaining.length > 0 ? (
                <>
                  The model gives the {team.name} about {expectedRemainingWins.toFixed(1)} more wins in their last {remaining.length}{' '}
                  {remaining.length === 1 ? 'game' : 'games'}.
                  {toughest && easiest && toughest !== easiest && (
                    <>
                      {' '}Toughest: {toughest.home ? 'vs' : 'at'} {byAbbrev.get(toughest.opponent)?.name ?? toughest.opponent} in Week{' '}
                      {toughest.game.week} ({pct(toughest.winProb! * 100)}). Most winnable: {easiest.home ? 'vs' : 'at'}{' '}
                      {byAbbrev.get(easiest.opponent)?.name ?? easiest.opponent} in Week {easiest.game.week} ({pct(easiest.winProb! * 100)}).
                    </>
                  )}
                </>
              ) : (
                <>The {team.name}&apos; regular season is complete.</>
              )}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3 text-left font-semibold sm:pl-5">Week</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Opponent</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Date</th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-semibold sm:pr-5">Result / win chance</th>
                  </tr>
                </thead>
                <tbody>
                  {games.map((g) => {
                    const opp = byAbbrev.get(g.opponent);
                    const outcome = g.result?.[0];
                    return (
                      <tr key={`${g.game.week}-${g.opponent}`} className="border-t border-gray-100">
                        <td className="py-2.5 pl-4 pr-3 tabular-nums text-gray-500 sm:pl-5">{g.game.week}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span className="flex items-center gap-2">
                            <span className="w-5 shrink-0 text-xs text-gray-400">{g.game.neutral ? 'vs' : g.home ? 'vs' : '@'}</span>
                            <TeamBadge team={looks.get(g.opponent)} />
                            {opp ? (
                              <Link href={`/predictions/${teamSlug(opp)}`} className={`font-semibold hover:underline ${g.result ? 'text-gray-600' : 'text-gray-900'}`}>
                                {opp.city} {opp.name}
                              </Link>
                            ) : (
                              g.opponent
                            )}
                            {g.game.neutral && <span className="text-xs text-gray-500">(neutral site)</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-gray-500">{fmtDay(g.game.date)}</td>
                        <td className="py-2.5 pl-3 pr-4 text-right sm:pr-5">
                          {g.result ? (
                            <span className="inline-flex items-center justify-end gap-2 tabular-nums text-gray-600">
                              <Tag tone={outcome === 'W' ? 'bg-emerald-100 text-emerald-800' : outcome === 'L' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}>{outcome}</Tag>
                              {g.result.slice(2)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-end gap-2">
                              <Bar value={g.winProb! * 100} tone={g.winProb! >= 0.65 ? 'bg-emerald-500' : g.winProb! >= 0.45 ? 'bg-blue-500' : 'bg-red-400'} className="hidden w-24 sm:block" />
                              <span className={`w-14 font-bold tabular-nums ${probClass(g.winProb!)}`}>{pct(g.winProb! * 100)}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {played.length > 0 && remaining.length > 0 && (
              <p className="border-t border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-500 sm:px-5">Win chances account for home field and current injuries.</p>
            )}
          </Panel>
        )}

        <div className="mt-6 space-y-3">
          <SolidCta
            title={`Think the ${team.name} deserve better odds?`}
            body={`Take over the ${team.name} at Week ${odds.week} with their real roster and run the rest of the season yourself. Free, in your browser.`}
            href={`/?roster=/rosters/${ROSTER_FILE}&startMode=regular&team=${team.abbrev}`}
            prefetch={false}
            label={`Take over the ${team.name} →`}
          />
          <SolidCta
            tone="light"
            title={`What do the ${team.name} need?`}
            body="Pick their remaining games, and everyone else's, in the playoff machine."
            href={`/predictions/playoff-machine?team=${team.abbrev.toLowerCase()}`}
            label="Run scenarios →"
          />
        </div>

        <Panel title={`More on the ${team.name}`} className="mt-6">
          <ul className="divide-y divide-gray-100 text-sm">
            {[
              { href: `/mock-draft/2027/${slug}`, label: `${name} 2027 mock draft`, note: 'Every pick, team needs and the prospects in range' },
              { href: `/trade-machine/${slug}`, label: `${name} trade machine`, note: 'Their most valuable trade chips and what each pick is worth' },
              { href: `/rosters/2026/${team.abbrev.toLowerCase()}`, label: `${name} 2026 roster`, note: 'With BS Football ratings' },
              { href: '/predictions', label: 'Playoff odds for all 32 teams', note: 'And how the model works' },
            ].map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="group flex items-center justify-between gap-4 px-4 py-3 hover:bg-gray-50 sm:px-5">
                  <span>
                    <span className="block font-semibold text-gray-900 group-hover:text-blue-600">{l.label}</span>
                    <span className="block text-gray-500">{l.note}</span>
                  </span>
                  <span className="text-gray-400" aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Playoff chances for every team" className="mt-6">
          <div className="grid gap-x-8 gap-y-5 px-4 py-4 sm:grid-cols-2 sm:px-5">
            {(['AFC', 'NFC'] as const).map((c) => (
              <div key={c}>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-500">{c}</h3>
                <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                  {odds.teams
                    .filter((t) => t.conference === c)
                    .sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name))
                    .map((t) => (
                      <li key={t.abbrev} className="flex items-center gap-2">
                        <TeamBadge team={looks.get(t.abbrev)} />
                        {t.abbrev === team.abbrev ? (
                          <span className="font-bold text-gray-900">{t.name}</span>
                        ) : (
                          <Link href={`/predictions/${teamSlug(t)}`} className="text-gray-800 hover:text-blue-600 hover:underline">
                            {t.name}
                          </Link>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </Panel>

        <p className="mt-6 text-xs text-gray-400 max-w-3xl">
          Simulations for fun, not betting advice. BS Football is an independent simulation and is not affiliated with or endorsed by
          the National Football League.
        </p>
      </article>
    </>
  );
}
