import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import {
  POS_NAMES,
  RATING_GROUPS,
  SITE,
  getPlayer2026,
  getPlayers2026,
  money,
  type PlayerRatings,
  type RankedPlayer,
} from '@/lib/content/rosters2026';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

/**
 * /rosters/2026/players/[slug] — one player's BS Hoops ratings, rank, contract
 * and injury status, built at deploy time from the weekly-refreshed roster file
 * (same converter the game uses, so the numbers match a new league). URLs carry
 * the name, not the team, so they survive trades. The Hoops twin of BS
 * Football's /rosters/[era]/players/[slug].
 *
 * No stats table: the roster file has no 2025-26 or 2026-27 box scores, and a
 * two-year-old stat line on a "2026-27" page would read as wrong.
 */

export const dynamic = 'force-static';
export const dynamicParams = false;

type Params = Promise<{ slug: string }>;

export function generateStaticParams() {
  return getPlayers2026().map(p => ({ slug: p.slug }));
}

const LABEL: Record<keyof PlayerRatings, string> = Object.fromEntries(
  RATING_GROUPS.flatMap(g => g.keys),
) as Record<keyof PlayerRatings, string>;

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

const posOne = (pos: string) => POS_NAMES[pos]?.one ?? pos;
const posMany = (pos: string) => POS_NAMES[pos]?.many ?? `${pos}s`;
const playerUrl = (slug: string) => `/rosters/2026/players/${slug}`;

function heightStr(inches: number): string {
  return `${Math.floor(inches / 12)}'${Math.round(inches % 12)}"`;
}

/** Best three and worst one skill ratings, by name. */
function skillRead(p: RankedPlayer): { best: string[]; worst: string | null } {
  const entries = (Object.keys(LABEL) as (keyof PlayerRatings)[])
    .filter(k => k !== 'intangibles')
    .map(k => [k, p.ratings[k]] as const)
    .sort((a, b) => b[1] - a[1]);
  const best = entries.slice(0, 3).map(([k]) => LABEL[k].toLowerCase());
  const low = entries[entries.length - 1];
  return { best, worst: low && low[1] < 50 ? LABEL[low[0]].toLowerCase() : null };
}

/** One sentence on salary vs. what the game thinks he'd get on the market. */
function contractRead(p: RankedPlayer): string | null {
  if (!p.salary) return null;
  const years = p.yearsLeft > 1 ? `${p.yearsLeft} seasons` : 'this season';
  const base = `He earns ${money(p.salary)} in 2026-27, signed through ${p.through ?? 'this season'} (${years} left).`;
  if (!p.market) return base;
  const diff = p.market - p.salary;
  if (diff > 5_000_000) return `${base} The game values him near ${money(p.market)} on the open market, so that deal is a bargain for his team.`;
  if (diff < -5_000_000) return `${base} His market value in the game is closer to ${money(p.market)}, so he's paid above what he'd get as a free agent today.`;
  return `${base} That's close to his market value in the game (about ${money(p.market)}).`;
}

function barColor(v: number): string {
  if (v >= 80) return 'var(--accent)';
  if (v >= 60) return 'color-mix(in srgb, var(--accent) 60%, var(--surface))';
  return 'color-mix(in srgb, var(--text-sec) 45%, var(--surface))';
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const p = getPlayer2026(slug);
  if (!p) return {};
  const url = `${SITE}${playerUrl(p.slug)}`;
  const title = `${p.name} 2026-27 Rating, Contract & Trade Value — ${p.team.name} ${p.pos}`;
  const rank = p.posRank === 1 ? `the top-rated ${posOne(p.pos)}` : `the ${ordinal(p.posRank)}-best ${posOne(p.pos)}`;
  const pay = p.salary ? ` Earns ${money(p.salary)} through ${p.through}.` : '';
  const description = `${p.name} (${p.team.fullName} ${p.pos}, age ${p.age}) is rated ${p.ovr} overall with ${p.pot} potential in BS Hoops, ${rank} in the league.${pay} Full ratings, injury status and how to trade for him.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'profile', images: [SHARE_IMAGE] },
    twitter: { card: 'summary', title, description, images: [SHARE_IMAGE] },
  };
}

export default async function PlayerPage({ params }: { params: Params }) {
  const { slug } = await params;
  const p = getPlayer2026(slug);
  if (!p) notFound();

  const all = getPlayers2026();
  const atPos = all.filter(x => x.pos === p.pos).sort((a, b) => a.posRank - b.posRank);
  const i = atPos.findIndex(x => x.slug === p.slug);
  const neighbors = atPos.slice(Math.max(0, i - 3), i + 4);
  const teammates = p.team.players.filter(x => x.slug !== p.slug).slice(0, 10);
  const tiedAtPos = atPos.filter(x => x.ovr === p.ovr).length > 1;
  const { best, worst } = skillRead(p);
  const contract = contractRead(p);
  const url = `${SITE}${playerUrl(p.slug)}`;
  const teamUrl = `/rosters/2026/${p.team.slug}`;
  const tradeUrl = `/trade-machine/${p.team.slug}`;
  const isYoung = p.age <= 23 && p.pot - p.ovr >= 5;

  const posPhrase = p.posRank === 1
    ? `${tiedAtPos ? 'one of the highest-rated' : 'the highest-rated'} ${tiedAtPos ? posMany(p.pos) : posOne(p.pos)} in the league`
    : `the ${tiedAtPos ? 'joint ' : ''}${ordinal(p.posRank)}-best ${posOne(p.pos)} in the league (of ${p.posCount})`;
  const teamPhrase = p.teamRank === 1 ? `the best player on the ${p.team.name}` : `${ordinal(p.teamRank)} on the ${p.team.name} by rating`;

  return (
    <ContentFrame wide>
      <JsonLd
        data={breadcrumbJsonLd([
          { label: 'Home', url: `${SITE}/` },
          { label: '2026-27 Rosters', url: `${SITE}/rosters/2026` },
          { label: p.team.fullName, url: `${SITE}${teamUrl}` },
          { label: p.name, url },
        ])}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Person',
          name: p.name,
          url,
          jobTitle: `Basketball ${posOne(p.pos)}`,
          affiliation: { '@type': 'SportsTeam', name: p.team.fullName, sport: 'Basketball' },
          ...(p.college ? { alumniOf: { '@type': 'CollegeOrUniversity', name: p.college } } : {}),
          height: { '@type': 'QuantitativeValue', value: p.heightIn, unitCode: 'INH' },
          ...(p.weightLb ? { weight: { '@type': 'QuantitativeValue', value: p.weightLb, unitCode: 'LBR' } } : {}),
        }}
      />
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: '2026-27 Rosters', href: '/rosters/2026' },
          { label: p.team.fullName, href: teamUrl },
          { label: p.name },
        ]}
      />

      <header className="flex items-start gap-4 mb-4">
        <Link href={teamUrl} aria-label={`${p.team.fullName} roster`} className="inline-block h-12 w-12 rounded-xl shrink-0 border border-[var(--border)] mt-1" style={{ background: p.team.color }} />
        <div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-none" style={{ fontFamily: 'var(--font-display)' }}>{p.name}</h1>
          <p className="text-sm text-[var(--text-sec)] mt-2">
            <Link href={teamUrl} className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>{p.team.fullName}</Link>
            {' · '}{p.pos}{p.secondaryPos ? `/${p.secondaryPos}` : ''}
            {p.jersey ? ` · #${p.jersey}` : ''}
            {p.isRookie && <span className="ml-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold uppercase" style={{ color: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 10%, var(--surface))' }}>Rookie</span>}
            {p.injury && <span className="ml-2 inline-block rounded-full bg-red-50 text-red-700 text-[11px] font-semibold px-2 py-0.5">Injured</span>}
          </p>
        </div>
      </header>

      <p className="text-lg text-[var(--text-sec)] leading-relaxed max-w-3xl">
        {p.name} is a {p.age}-year-old {posOne(p.pos)} for the {p.team.fullName}. BS Hoops rates him{' '}
        <strong className="text-[var(--foreground)]">{p.ovr} overall</strong> with {p.pot} potential, making him {posPhrase} and {teamPhrase}.{' '}
        His best skills are {best.slice(0, -1).join(', ')} and {best[best.length - 1]}{worst ? `; ${worst} is the weak spot` : ''}.{' '}
        {isYoung ? `At ${p.age}, he still has room to grow toward that ${p.pot} ceiling. ` : ''}
        {contract}
      </p>
      {p.injury && (
        <p className="mt-3 max-w-3xl rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <strong>Injury:</strong> {p.injury}{p.injuryGames ? `, expected out about ${p.injuryGames} more game${p.injuryGames === 1 ? '' : 's'}` : ''} (from the latest NBA injury report, as used in the game).
        </p>
      )}

      <section className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Overall', value: String(p.ovr), sub: `${p.pot} potential` },
          { label: `${p.pos} rank`, value: `#${p.posRank}`, sub: `of ${p.posCount}` },
          { label: 'League rank', value: `#${p.leagueRank}`, sub: `of ${all.length}` },
          { label: 'Age', value: String(p.age), sub: p.birthplace },
          { label: 'Height / Wt', value: heightStr(p.heightIn), sub: p.weightLb ? `${p.weightLb} lb` : null },
          { label: '2026-27 salary', value: money(p.salary), sub: p.through ? `through ${p.through}` : null },
        ].map(c => (
          <div key={c.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <div className="text-xs uppercase tracking-wide text-[var(--text-sec)]">{c.label}</div>
            <div className="text-2xl font-black tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>{c.value}</div>
            {c.sub && <div className="text-xs text-[var(--text-sec)] truncate">{c.sub}</div>}
          </div>
        ))}
      </section>
      <p className="text-xs text-[var(--text-sec)] mt-2">
        {[p.college ? `Before the NBA: ${p.college}` : null, p.draft ? `Drafted ${p.draft}` : 'Undrafted'].filter(Boolean).join(' · ')}
      </p>

      <section className="mt-10">
        <h2 className="text-2xl font-black mb-4" style={{ fontFamily: 'var(--font-display)' }}>Ratings</h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {RATING_GROUPS.map(g => (
            <div key={g.title} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">{g.title}</h3>
              <ul className="space-y-2.5">
                {g.keys.map(([k, label]) => {
                  const v = p.ratings[k];
                  return (
                    <li key={k}>
                      <div className="flex justify-between text-sm"><span>{label}</span><span className="font-semibold tabular-nums">{v}</span></div>
                      <div className="h-2 rounded-full bg-[var(--surface-2)] mt-1">
                        <div className="h-2 rounded-full" style={{ width: `${Math.max(2, Math.min(100, v))}%`, background: barColor(v) }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--text-sec)] mt-2">
          Skill ratings use a 0-100 scale; overall and potential use BS Hoops&apos; 40-99 scale. The roster file behind this page is refreshed weekly for roster moves and injuries.
        </p>
      </section>

      <section className="mt-10 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>Where he ranks among {posMany(p.pos)}</h2>
          <ol className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {neighbors.map(x => (
              <li key={x.slug} className="flex items-center gap-3 px-3 py-2 text-sm" style={x.slug === p.slug ? { background: 'color-mix(in srgb, var(--accent) 8%, var(--surface))' } : undefined}>
                <span className="w-8 text-[var(--text-sec)] tabular-nums">#{x.posRank}</span>
                {x.slug === p.slug
                  ? <span className="flex-1 font-semibold">{x.name}</span>
                  : <Link href={playerUrl(x.slug)} className="flex-1 hover:underline" style={{ color: 'var(--accent)' }}>{x.name}</Link>}
                <span className="text-[var(--text-sec)] w-10">{x.team.abbrev}</span>
                <span className="w-8 text-right font-bold tabular-nums">{x.ovr}</span>
              </li>
            ))}
          </ol>
          <Link href={`/rosters/2026/players#${p.pos.toLowerCase()}`} className="inline-block text-sm font-semibold hover:underline mt-2" style={{ color: 'var(--accent)' }}>
            All 2026-27 {p.pos} ratings →
          </Link>
        </div>
        <div>
          <h2 className="text-xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>{p.team.name} teammates</h2>
          <ul className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {teammates.map(x => (
              <li key={x.slug} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-8 text-[var(--text-sec)]">{x.pos}</span>
                <Link href={playerUrl(x.slug)} className="flex-1 hover:underline" style={{ color: 'var(--accent)' }}>{x.name}</Link>
                <span className="w-8 text-right font-bold tabular-nums">{x.ovr}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
            <Link href={teamUrl} className="hover:underline">Full {p.team.name} roster →</Link>
            <Link href={tradeUrl} className="hover:underline">{p.team.name} trade machine →</Link>
          </div>
        </div>
      </section>

      <section className="mt-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 max-w-3xl">
        <h2 className="text-xl font-black mb-2" style={{ fontFamily: 'var(--font-display)' }}>Trade for {p.name}</h2>
        <p className="text-[15px] text-[var(--text-sec)] leading-relaxed mb-3">
          Build a deal for him in the NBA trade machine with real 2026-27 contracts and picks. It checks salary matching and the aprons, tells you
          whether the {p.team.name} would accept, and can start a league with the trade already made.
        </p>
        <Link href={tradeUrl} className="inline-block rounded-lg px-5 py-2.5 font-semibold text-white hover:brightness-95" style={{ background: 'var(--accent)' }}>
          Open the {p.team.name} trade machine →
        </Link>
      </section>

      <PlayCta
        title={`Put ${p.name} on your team`}
        body={`Take over the ${p.team.fullName}, or trade for him from any other team, then run the cap, the draft and the rotation yourself. Free, in your browser.`}
        secondary={{ label: 'All player tiers', href: '/player-tiers' }}
      />

      <p className="mt-10 text-xs text-[var(--text-sec)] max-w-3xl">
        Player names belong to the real players; ratings are BS Hoops&apos; own estimates, not official NBA or NBA 2K ratings. BS Hoops is an independent
        simulation and is not affiliated with or endorsed by the National Basketball Association.
      </p>
    </ContentFrame>
  );
}
