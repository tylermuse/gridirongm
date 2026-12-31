import type { Metadata } from 'next';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import Link from 'next/link';
import { asOfLabel } from '@/lib/mockDraft/engine';
import { ACCEPT_RATIO, teamFullName } from '@/lib/tradeMachine/engine';
import { getTradeMachineData } from '@/lib/tradeMachine/serverData';
import { TradeMachine } from './_components/TradeMachine';

const BASE_URL = 'https://bs-football.com';

export function generateMetadata(): Metadata {
  const data = getTradeMachineData();
  const title = `NFL Trade Machine ${data.season}: Free Trade Simulator | BS Football`;
  const description = `Build any NFL trade with real ${data.season} rosters, contracts and ${data.draftYear} draft picks, and see whether both front offices say yes. Free, no login.`;
  return {
    title,
    description,
    // Every share link is a variant of this one page for search.
    alternates: { canonical: `${BASE_URL}/trade-machine` },
    openGraph: { title, description, url: `${BASE_URL}/trade-machine`, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

export default function TradeMachinePage() {
  const data = getTradeMachineData();
  const pct = Math.round(ACCEPT_RATIO * 100);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <header className="mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">NFL Trade Machine</h1>
        <p className="text-sm text-[var(--text-sec)] mt-1">
          Real {data.season} rosters and contracts. {data.draftYear} draft order as of {asOfLabel(data.asOf)}.
        </p>
      </header>

      <TradeMachine />

      <section className="mt-12 max-w-3xl">
        <h2 className="text-xl font-bold text-gray-900 mb-2">How the trade machine works</h2>
        <p className="text-gray-700 leading-relaxed mb-3">
          Pick two teams, then add the players and {data.draftYear} draft picks each one sends. The machine prices
          both sides and tells you whether each front office would say yes.
        </p>
        <p className="text-gray-700 leading-relaxed mb-3">
          A player&apos;s value comes from his overall rating, age, position and the years left on his contract.
          Quarterbacks are worth the most, and a player on an expiring deal is worth far less than the same player
          signed for three more years. Draft picks follow the kind of value chart NFL front offices trade on: the
          first overall pick is worth about 2.3 times the tenth and five times the last pick of the first round.
        </p>
        <p className="text-gray-700 leading-relaxed mb-3">
          Each team values a player through its own roster. A team that is thin at a position will pay up to 25% more
          for a starter there, and a team that is already stacked will pay up to 15% less. That is why the same
          player shows a different value depending on who would receive him. A team says yes when what it gets is
          worth at least {pct}% of what it gives up.
        </p>
        <p className="text-gray-700 leading-relaxed">
          These are the same values the AI general managers use inside{' '}
          <Link href="/" className="text-blue-600 font-medium hover:underline">BS Football</Link>, the free football GM
          game. The machine does not check the salary cap. In the game it does: take over a team and the trade has to
          fit under the cap too.
        </p>

        <h2 className="text-xl font-bold text-gray-900 mt-10 mb-3">Trade machine by team</h2>
        <p className="text-gray-700 leading-relaxed mb-4">
          Each team page lists its most valuable trade chips, its {data.draftYear} picks and where its roster is thin.
        </p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">
          {data.teams.map((t) => (
            <li key={t.abbrev}>
              <Link href={`/trade-machine/${t.slug}`} className="text-sm text-blue-600 hover:underline">
                {teamFullName(t)}
              </Link>
            </li>
          ))}
        </ul>

        <p className="text-gray-700 leading-relaxed mt-8">
          Looking ahead to April? Run a{' '}
          <Link href="/mock-draft" className="text-blue-600 font-medium hover:underline">{data.draftYear} mock draft</Link>
          , or see how the season is shaping up in the{' '}
          <Link href="/predictions/playoff-machine" className="text-blue-600 font-medium hover:underline">playoff machine</Link>.
        </p>
      </section>
    </div>
  );
}
