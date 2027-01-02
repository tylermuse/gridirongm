import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SITE, getTeam2026 } from '@/lib/content/rosters2026';
import { getNbaOdds, type NbaOdds, type NbaTeamOdds } from '@/lib/predictions/nbaOdds';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

/**
 * /predictions/[team]: one team's playoff, play-in, conference and title odds,
 * its conference race and what the model is working from. The Hoops port of BS
 * Football's /predictions/[team]. Same build-time odds as the /predictions hub
 * (src/lib/predictions/nbaOdds.ts), rebuilt by the weekly deploy. The slug is
 * the lower-case abbreviation, as on /rosters/2026/[team] and /trade-machine/[team].
 */

export const dynamic = 'force-static';
export const dynamicParams = false;

interface Props {
  params: Promise<{ team: string }>;
}

export async function generateStaticParams() {
  const odds = await getNbaOdds();
  return odds.teams.map(t => ({ team: t.slug }));
}

async function load(slug: string): Promise<{ odds: NbaOdds; team: NbaTeamOdds | undefined }> {
  const odds = await getNbaOdds();
  return { odds, team: odds.teams.find(t => t.slug === slug.toLowerCase()) };
}

function pct(v: number): string {
  if (v >= 99.95) return '>99.9%';
  if (v > 0 && v < 0.1) return '<0.1%';
  return `${v.toFixed(1)}%`;
}

/** Rounded for titles: "91%", "<1%", ">99%". */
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

const fmtLong = (iso: string) => new Date(iso).toLocaleDateString('en-US', {
  timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric',
});

function changeText(v: number | null): string | null {
  if (v === null || Math.abs(v) < 0.5) return null;
  return `${v > 0 ? 'up' : 'down'} ${Math.abs(v).toFixed(1)} points from a week ago`;
}

function signed(v: number): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

/** Accent tint that deepens with probability (same scale as the hub's tables). */
function shade(v: number): React.CSSProperties | undefined {
  if (v < 10) return { color: 'var(--text-sec)' };
  const mix = v >= 75 ? 22 : v >= 40 ? 13 : 6;
  return { background: `color-mix(in srgb, var(--accent) ${mix}%, transparent)` };
}

const fullName = (t: NbaTeamOdds) => `${t.city} ${t.name}`;

/** Roster-file injury label as prose: "Groin Soreness (day-to-day)" -> "groin soreness". */
function injuryLabel(raw: string | null): string {
  const label = (raw ?? '').replace(/\s*\([^)]*\)\s*/g, ' ').trim().toLowerCase();
  return label || 'out';
}

function titleFor(team: NbaTeamOdds, odds: NbaOdds): string {
  return `${fullName(team)} Playoff Chances ${odds.season}: ${pctShort(team.playoffs)} Playoff Odds`;
}

function descriptionFor(team: NbaTeamOdds, odds: NbaOdds): string {
  return `${fullName(team)} (${team.record}) playoff odds: ${pct(team.playoffs)} to make the playoffs, ${pct(team.top6)} top six, ${pct(team.playIn)} play-in, ${pct(team.champion)} to win the title. Projected ${team.projectedWins.toFixed(1)} wins from ${odds.sims.toLocaleString('en-US')} simulations. Updated weekly.`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { odds, team } = await load((await params).team);
  if (!team) return {};
  const title = titleFor(team, odds);
  const description = descriptionFor(team, odds);
  const url = `${SITE}/predictions/${team.slug}`;
  const nick = team.name.toLowerCase();
  return {
    title,
    description,
    keywords: [
      `${nick} playoff chances`,
      `${nick} playoff odds`,
      `${nick} play-in odds`,
      `${nick} championship odds`,
      `${team.city.toLowerCase()} ${nick} playoff picture`,
    ],
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

function StatCard({
  label, value, sub, lead,
}: {
  label: string;
  value: string;
  sub?: string;
  /** The headline number on the page. */
  lead?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border bg-[var(--surface)] px-4 py-3 ${lead ? 'col-span-2' : ''}`}
      style={{ borderColor: lead ? 'var(--accent)' : 'var(--border)' }}
    >
      <div className="text-xs uppercase tracking-wide text-[var(--text-sec)]">{label}</div>
      <div
        className={`${lead ? 'text-4xl' : 'text-2xl'} font-black tabular-nums`}
        style={{ fontFamily: 'var(--font-display)', color: lead ? 'var(--accent)' : undefined }}
      >
        {value}
      </div>
      {sub && <div className="text-xs text-[var(--text-sec)]">{sub}</div>}
    </div>
  );
}

const TH = 'text-right font-semibold px-3 py-2.5 whitespace-nowrap';
const TD = 'px-3 py-2.5 text-right tabular-nums';

export default async function TeamPredictionsPage({ params }: Props) {
  const { odds, team } = await load((await params).team);
  if (!team) notFound();

  const name = team.name;
  const full = fullName(team);
  const confName = `${team.conference}ern Conference`;
  const url = `${SITE}/predictions/${team.slug}`;
  const hubUrl = `${SITE}/predictions`;
  const sims = odds.sims.toLocaleString('en-US');

  const conf = odds.teams.filter(t => t.conference === team.conference);
  // Same order as the hub's tables, so "projected 4th" matches what the hub shows.
  const race = [...conf].sort((a, b) => b.projectedWins - a.projectedWins || b.champion - a.champion);
  const projectedFinish = race.findIndex(t => t.abbrev === team.abbrev) + 1;
  const playoffRank = [...conf].sort((a, b) => b.playoffs - a.playoffs).findIndex(t => t.abbrev === team.abbrev) + 1;
  const ratingRank = [...odds.teams].sort((a, b) => b.rating - a.rating).findIndex(t => t.abbrev === team.abbrev) + 1;
  const missAll = Math.max(0, 100 - team.top6 - team.playIn);
  const lastWeek = changeText(team.playoffsChange);

  // The roster the model is built on; absent only if the roster file could not be read.
  const roster = getTeam2026(team.slug);
  const leaders = roster ? roster.players.slice(0, 3) : [];
  const hurt = roster
    ? [...roster.players].sort((a, b) => b.ovr - a.ovr).slice(0, 10).filter(p => p.injuryGames > 0)
    : [];

  const faq: [string, string][] = [
    [
      `What are the chances the ${name} make the playoffs?`,
      `${pct(team.playoffs)} as of ${fmtLong(odds.resultsThrough)}. That counts a top-six finish in the ${team.conference} (${pct(team.top6)}) plus the seasons in which they win their way through the play-in.`,
    ],
    [
      `Will the ${name} be in the play-in tournament?`,
      `The ${name} finish 7th through 10th in the ${team.conference}, the play-in spots, in ${pct(team.playIn)} of our simulations. They avoid it with a top-six finish in ${pct(team.top6)} and finish 11th or lower in ${pct(missAll)}.`,
    ],
    [
      `What are the title odds for the ${name}?`,
      `The ${name} win the championship in ${pct(team.champion)} of simulations and win the ${confName} in ${pct(team.conferenceTitle)}.`,
    ],
    [
      `How many games are the ${name} projected to win?`,
      `${team.projectedWins.toFixed(1)} on average across ${sims} simulated seasons. Their record is ${team.record} now.`,
    ],
    [
      'How often are these odds updated?',
      'Every Monday morning, with every result through Sunday night.',
    ],
  ];

  return (
    <ContentFrame wide>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Dataset',
          name: titleFor(team, odds),
          description: descriptionFor(team, odds),
          url,
          dateModified: odds.generatedAt,
          creator: { '@type': 'Organization', name: 'BS Hoops', url: SITE },
          isAccessibleForFree: true,
          variableMeasured: ['Playoff probability', 'Play-in probability', 'Top-six probability', 'Conference title probability', 'Championship probability', 'Projected wins'],
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        }}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { label: 'Home', url: `${SITE}/` },
          { label: 'NBA Playoff Odds', url: hubUrl },
          { label: `${full} Playoff Chances`, url },
        ])}
      />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'NBA Playoff Odds', href: '/predictions' }, { label: full }]} />

      <header className="flex items-center gap-4 mb-4">
        <span className="inline-block h-12 w-12 rounded-xl shrink-0 border border-[var(--border)]" style={{ background: team.color }} aria-hidden />
        <div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-none" style={{ fontFamily: 'var(--font-display)' }}>
            {full} Playoff Chances {odds.season}
          </h1>
          <p className="text-sm text-[var(--text-sec)] mt-1">
            {confName} · {team.division} Division · {team.record}
          </p>
        </div>
      </header>

      <p className="text-lg text-[var(--text-sec)] max-w-3xl leading-relaxed">
        The {name} ({team.record}) make the playoffs in{' '}
        <strong className="text-[var(--foreground)]">{pct(team.playoffs)}</strong> of our {sims} simulations of the rest of the{' '}
        {odds.season} season{lastWeek ? `, ${lastWeek}` : ''}. They finish in the top six of the {team.conference} {pct(team.top6)} of the
        time, land in the play-in {pct(team.playIn)}, and win the title {pct(team.champion)}, with {team.projectedWins.toFixed(1)} wins
        on average. That is the {playoffRank === 1 ? 'best' : `${ordinal(playoffRank)}-best`} playoff outlook in the {team.conference}.
      </p>
      <p className="mt-2 mb-6 text-sm text-[var(--text-sec)]">
        Results through {fmtLong(odds.resultsThrough)} · {odds.completedGames} games played league-wide, {odds.remainingGames} to go · new
        odds every Monday.
      </p>

      <section className="grid gap-3 grid-cols-2 sm:grid-cols-4 mb-10">
        <StatCard
          lead
          label="Make the playoffs"
          value={pct(team.playoffs)}
          sub={team.playoffsChange !== null && Math.abs(team.playoffsChange) >= 0.5 ? `${signed(team.playoffsChange)} points in the last 7 days` : 'Top six, or through the play-in'}
        />
        <StatCard label="Top-6 finish" value={pct(team.top6)} sub="Straight into round one" />
        <StatCard label="Play-in" value={pct(team.playIn)} sub="Finish 7th to 10th" />
        <StatCard label="#1 seed" value={pct(team.topSeed)} sub={`In the ${team.conference}`} />
        <StatCard label={`Win the ${team.conference}`} value={pct(team.conferenceTitle)} sub="Reach the Finals" />
        <StatCard
          label="Win the title"
          value={pct(team.champion)}
          sub={team.championChange !== null && Math.abs(team.championChange) >= 0.5 ? `${signed(team.championChange)} points in the last 7 days` : 'NBA champion'}
        />
        <StatCard label="Projected wins" value={team.projectedWins.toFixed(1)} sub={`Now ${team.record} · projected ${ordinal(projectedFinish)} in the ${team.conference}`} />
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>{confName} race</h2>
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)] text-[var(--text-sec)] text-xs uppercase">
              <tr>
                <th className="text-left font-semibold px-3 py-2.5">Team</th>
                <th className={TH}>Record</th>
                <th className={TH} title="Average final win total across all simulations">Proj. W</th>
                <th className={TH} title="Reach the first round, directly or through the play-in">Playoffs</th>
                <th className={TH} title="Finish 7th-10th in the conference">Play-In</th>
                <th className={TH}>Win Title</th>
              </tr>
            </thead>
            <tbody>
              {race.map((t, i) => {
                const me = t.abbrev === team.abbrev;
                return (
                  <tr
                    key={t.abbrev}
                    className={`border-t border-[var(--border)] ${i === 6 || i === 10 ? 'border-t-2 border-t-[var(--text-sec)]/40' : ''}`}
                    style={me ? { background: 'color-mix(in srgb, var(--accent) 9%, transparent)' } : undefined}
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap" style={{ boxShadow: `inset 4px 0 0 ${t.color}` }}>
                      <span className="text-[var(--text-sec)] tabular-nums mr-2">{i + 1}</span>
                      {me ? (
                        <span className="font-black">{fullName(t)}</span>
                      ) : (
                        <Link href={`/predictions/${t.slug}`} prefetch={false} className="font-semibold hover:underline">{fullName(t)}</Link>
                      )}
                    </td>
                    <td className={TD}>{t.record}</td>
                    <td className={`${TD} font-semibold`}>{t.projectedWins.toFixed(1)}</td>
                    <td className={`${TD} font-bold`} style={shade(t.playoffs)}>{pct(t.playoffs)}</td>
                    <td className={TD} style={shade(t.playIn)}>{pct(t.playIn)}</td>
                    <td className={`${TD} font-bold`} style={shade(t.champion * 3)}>{pct(t.champion)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-[var(--text-sec)]">
          Sorted by projected wins. Lines mark the top-6 and play-in cutoffs. Pick a team to see its odds page.
        </p>
      </section>

      <section className="mb-10 max-w-3xl">
        <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>What the model sees in the {name}</h2>
        <ul className="list-disc pl-5 space-y-2 text-[15px] leading-relaxed">
          <li>
            <strong>Rating: {signed(team.rating)} points per game</strong> against a league-average team, {ordinal(ratingRank)} of 30. It
            comes from running the {name} roster through the BS Hoops game engine against every other team, blended with their real
            point differential so far.
          </li>
          {roster && leaders.length > 0 && (
            <li>
              <strong>Roster:</strong> their eight best players average {roster.top8.toFixed(1)} overall in BS Hoops, #{roster.strengthRank} of
              30, led by{' '}
              {leaders.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? (i === leaders.length - 1 ? ' and ' : ', ') : ''}
                  <Link href={`/rosters/2026/players/${p.slug}`} prefetch={false} className="font-semibold text-[var(--accent)] hover:underline">{p.name}</Link> ({p.pos}, {p.ovr} OVR)
                </span>
              ))}
              .
            </li>
          )}
          {hurt.length > 0 && (
            <li>
              <strong>Players out:</strong>{' '}
              {hurt.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? ', ' : ''}
                  {p.name} ({injuryLabel(p.injury)}, about {p.injuryGames} {p.injuryGames === 1 ? 'game' : 'games'})
                </span>
              ))}
              . Rotation players who are out sit in the simulations until they are due back.
            </li>
          )}
          <li>
            <strong>Format:</strong> the top six in the {team.conference} go straight to the playoffs. Seeds 7 through 10 play the{' '}
            <Link href="/glossary/play-in-tournament" className="font-semibold text-[var(--accent)] hover:underline">play-in tournament</Link>{' '}
            for the last two spots, then every round is best-of-seven.
          </li>
        </ul>
        <p className="text-sm text-[var(--text-sec)] mt-3">
          The full method is on the <Link href="/predictions" className="font-semibold text-[var(--accent)] hover:underline">NBA playoff odds</Link> page.
        </p>
      </section>

      <PlayCta
        title={`Think the ${name} deserve better odds?`}
        body={`Take over the ${name} with their real ${odds.season} roster, make the trades the front office won't, and sim the rest of the season yourself. Free, in your browser.`}
        secondary={{ label: `${name} roster and payroll`, href: `/rosters/2026/${team.slug}` }}
      />

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">More on the {name}</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: `/predictions/playoff-machine?team=${team.slug}`, label: 'NBA playoff machine', note: `Set the seeds and pick every series, following the ${name}` },
            { href: `/rosters/2026/${team.slug}`, label: `${full} ${odds.season} roster`, note: 'Ratings, contracts, payroll and cap outlook' },
            { href: `/trade-machine/${team.slug}`, label: `${full} trade machine`, note: 'Their trade assets, picks and salary matching' },
            { href: `/mock-draft/2027/${team.slug}`, label: `${full} 2027 mock draft`, note: 'Their picks, roster needs and likely targets' },
            { href: '/predictions', label: 'Playoff odds for all 30 teams', note: 'Both conferences, and how the model works' },
          ].map(l => (
            <Link key={l.href} href={l.href} prefetch={false} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 hover:border-[var(--accent)] transition-colors">
              <span className="block font-bold">{l.label}</span>
              <span className="block text-sm text-[var(--text-sec)]">{l.note}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-10 max-w-3xl">
        <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>{name} playoff odds FAQ</h2>
        <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {faq.map(([q, a]) => (
            <div key={q} className="py-4">
              <h3 className="font-bold mb-1">{q}</h3>
              <p className="text-[var(--text-sec)] leading-relaxed">{a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">Playoff chances for every team</h2>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {(['East', 'West'] as const).map(c => (
            <div key={c}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{c}ern Conference</h3>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {odds.teams
                  .filter(t => t.conference === c)
                  .sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name))
                  .map(t => (
                    <li key={t.abbrev}>
                      {t.abbrev === team.abbrev ? (
                        <span className="font-black">{fullName(t)}</span>
                      ) : (
                        <Link href={`/predictions/${t.slug}`} prefetch={false} className="hover:text-[var(--accent)] hover:underline">{fullName(t)}</Link>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <p className="mt-8 text-xs text-[var(--text-sec)] max-w-3xl">
        Results and schedule come from public NBA data; ratings come from BS Hoops. These are simulations for fun, not betting advice.
      </p>
    </ContentFrame>
  );
}
