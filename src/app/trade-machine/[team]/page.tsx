import type { Metadata } from 'next';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asOfLabel } from '@/lib/mockDraft/engine';
import { TeamLogo } from '@/components/ui/TeamLogo';
import {
  findTeam,
  needMultiplier,
  ordinal,
  pickEquivalent,
  pickValue,
  recordLabel,
  salaryLabel,
  teamFullName,
  topTradeChips,
  type TMData,
  type TMTeam,
} from '@/lib/tradeMachine/engine';
import { getTradeMachineData } from '@/lib/tradeMachine/serverData';
import { TradeMachine } from '../_components/TradeMachine';

const BASE_URL = 'https://bs-football.com';
const CHIPS = 12;
/** Positions a front office shops for. Kickers and punters are left out. */
const NEED_POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S'];
const POSITION_NAMES: Record<string, string> = {
  QB: 'quarterback', RB: 'running back', WR: 'wide receiver', TE: 'tight end', OL: 'offensive line',
  DL: 'defensive line', LB: 'linebacker', CB: 'cornerback', S: 'safety',
};

type Params = Promise<{ team: string }>;

// The 32 slugs are the whole route. Anything else 404s instead of rendering on demand.
export const dynamicParams = false;

export function generateStaticParams() {
  return getTradeMachineData().teams.map((t) => ({ team: t.slug }));
}

function load(slug: string): { data: TMData; team: TMTeam } | null {
  const data = getTradeMachineData();
  const team = data.teams.find((t) => t.slug === slug.toLowerCase());
  return team ? { data, team } : null;
}

/** Positions ranked from the one this team pays most for to the one it pays least for. */
function needs(data: TMData, team: TMTeam): Array<{ pos: string; mult: number }> {
  return NEED_POSITIONS.map((pos) => ({ pos, mult: needMultiplier(data, team, pos) })).sort((a, b) => b.mult - a.mult);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = load((await params).team);
  if (!found) return {};
  const { data, team } = found;
  const name = teamFullName(team);
  const top = topTradeChips(team, 3).map((c) => c.player.name).join(', ');
  const title = `${name} Trade Machine ${data.season}: Trade Value & Picks | BS Football`;
  const description = `Build a ${team.name} trade with real ${data.season} rosters. Most valuable ${team.name} trade chips: ${top}. See every ${data.draftYear} pick and what it is worth.`;
  const url = `${BASE_URL}/trade-machine/${team.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

export default async function TeamTradeMachinePage({ params }: { params: Params }) {
  const found = load((await params).team);
  if (!found) notFound();
  const { data, team } = found;
  const name = teamFullName(team);
  const chips = topTradeChips(team, CHIPS);
  const ranked = needs(data, team);
  const thin = ranked.slice(0, 3);
  const deep = ranked.slice(-3).reverse();
  const rival = findTeam(data, team.abbrev === 'DAL' ? 'PHI' : 'DAL');
  const list = (xs: Array<{ pos: string }>) => {
    const names = xs.map((x) => POSITION_NAMES[x.pos] ?? x.pos);
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <nav className="mb-3 text-sm text-[var(--text-sec)]" aria-label="Breadcrumb">
        <Link href="/trade-machine" className="text-blue-600 hover:underline">NFL Trade Machine</Link> / {team.name}
      </nav>
      <header className="mb-5 flex items-center gap-3">
        <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0] ?? '#334155'} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.logo} logoOnWhite size="lg" />
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{name} Trade Machine</h1>
          <p className="text-sm text-[var(--text-sec)] mt-0.5">
            {recordLabel(team)} · real {data.season} roster · {data.draftYear} draft order as of {asOfLabel(data.asOf)}
          </p>
        </div>
      </header>

      <TradeMachine initialTeam={team.abbrev} />

      <section className="mt-12 max-w-4xl">
        <h2 className="text-xl font-bold text-gray-900 mb-2">Most valuable {team.name} trade chips</h2>
        <p className="text-gray-700 leading-relaxed mb-4">
          Trade value on the open market, before any one buyer&apos;s needs. It weighs overall rating, age, position
          and contract length, so a young starter signed for years ranks above an older star on an expiring deal.
        </p>
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-[var(--text-sec)]">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Player</th>
                <th className="px-3 py-2 font-medium">Pos</th>
                <th className="px-3 py-2 font-medium">Age</th>
                <th className="px-3 py-2 font-medium">OVR</th>
                <th className="px-3 py-2 font-medium">Contract</th>
                <th className="px-3 py-2 text-right font-medium">Value</th>
                <th className="px-3 py-2 font-medium">Worth about</th>
              </tr>
            </thead>
            <tbody>
              {chips.map(({ player: p, value }, i) => (
                <tr key={p.id} className="border-t border-gray-100">
                  <td className="px-3 py-2 tabular-nums text-[var(--text-sec)]">{i + 1}</td>
                  <td className="px-3 py-2 font-medium text-gray-900">
                    {p.slug ? (
                      <Link href={`/rosters/2026/players/${p.slug}`} className="text-blue-600 hover:underline">{p.name}</Link>
                    ) : p.name}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{p.pos}</td>
                  <td className="px-3 py-2 tabular-nums text-gray-700">{p.age}</td>
                  <td className="px-3 py-2 tabular-nums font-semibold text-gray-900">{p.ovr}</td>
                  <td className="px-3 py-2 tabular-nums text-gray-700">{salaryLabel(p.salary)}, {p.yearsLeft} {p.yearsLeft === 1 ? 'year' : 'years'} left</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-900">{Math.round(value)}</td>
                  <td className="px-3 py-2 text-gray-700">{pickEquivalent(value, data.teams.length)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="text-xl font-bold text-gray-900 mt-10 mb-2">{team.name} {data.draftYear} draft picks</h2>
        {team.picks.length === 0 ? (
          <p className="text-gray-700">The {team.name} do not own a {data.draftYear} pick.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-[var(--text-sec)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Round</th>
                  <th className="px-3 py-2 font-medium">Overall</th>
                  <th className="px-3 py-2 font-medium">From</th>
                  <th className="px-3 py-2 text-right font-medium">Value</th>
                </tr>
              </thead>
              <tbody>
                {team.picks.map((pk) => (
                  <tr key={pk.id} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-900">{ordinal(pk.round)}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-900">#{pk.overall}</td>
                    <td className="px-3 py-2 text-gray-700">{pk.from === team.abbrev ? 'Own pick' : `Acquired from ${pk.from}`}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-900">{pickValue(pk)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-sm text-[var(--text-sec)] mt-2">
          The order follows the current standings and moves every week.{' '}
          <Link href={`/mock-draft/2027/${team.slug}`} className="text-blue-600 hover:underline">
            See who the {team.name} take in the {data.draftYear} mock draft
          </Link>
          .
        </p>

        <h2 className="text-xl font-bold text-gray-900 mt-10 mb-2">What the {team.name} would pay for</h2>
        <p className="text-gray-700 leading-relaxed mb-3">
          Measured against the other {data.teams.length - 1} rosters, the {team.name} are thinnest at {list(thin)}.
          They value a player at those positions above his market price, up to 25% more, so that is where a seller
          gets the best return from them.
        </p>
        <p className="text-gray-700 leading-relaxed">
          They are deepest at {list(deep)}, where they pay less than market for another body and can afford to deal
          from strength.
        </p>

        <div className="mt-10 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900">Make the trade for real</h2>
          <p className="text-gray-700 leading-relaxed mt-1 mb-3">
            Take over the {team.name} in BS Football with this exact roster, make your trades, and play out the
            season. Free, no login.
          </p>
          <Link href={`/trade-machine/play?team=${team.abbrev.toLowerCase()}`} prefetch={false} data-track="Trade machine team CTA" className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
            Run the {team.name} →
          </Link>
        </div>

        {rival && (
          <p className="text-sm text-[var(--text-sec)] mt-6">
            Other teams: <Link href={`/trade-machine/${rival.slug}`} className="text-blue-600 hover:underline">{teamFullName(rival)}</Link>
            {' · '}
            <Link href="/trade-machine" className="text-blue-600 hover:underline">all 32 teams</Link>
          </p>
        )}
      </section>
    </div>
  );
}
