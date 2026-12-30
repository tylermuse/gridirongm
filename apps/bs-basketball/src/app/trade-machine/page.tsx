import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content/rosters2026';
import { Breadcrumbs, ContentFrame, JsonLd, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { getTradeMachineData } from '@/lib/tradeMachine/server';
import { money } from '@/lib/tradeMachine/types';
import { TradeMachine } from './TradeMachine';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

// Rebuilt with each deploy; the weekly roster refresh ships as a deploy.
export const dynamic = 'force-static';

const URL = `${SITE}/trade-machine`;
const DESCRIPTION =
  'Free NBA trade machine for 2026-27: build a trade between any two teams with real rosters, contracts and draft picks, check salary matching under the tax aprons, and see whether each front office would accept — then play the season with the deal done.';

export const metadata: Metadata = {
  title: { absolute: 'NBA Trade Machine 2026-27 — Salary Matching & AI Verdicts | BS Hoops' },
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { title: 'NBA Trade Machine 2026-27', description: DESCRIPTION, url: URL, images: [SHARE_IMAGE] },
};

const FAQ: [string, string][] = [
  ['How does the NBA trade machine decide if a trade works?', 'Two checks, both from BS Hoops itself. First, salary matching: a team over the cap can only take back a limited amount of salary for what it sends out, less once it is over the first apron and none extra over the second apron. Second, each AI front office weighs what it gets against what it gives, adjusted for whether it is rebuilding or contending, its positional needs and its cap situation.'],
  ['Are the rosters and contracts real?', 'Yes. The machine uses the real 2026-27 rosters, contracts and traded draft picks, from the same weekly-updated roster file a new BS Hoops league starts from.'],
  ['What are the first and second aprons?', 'They are payroll lines above the luxury tax. Over the first apron a team can take back only about 110% of the salary it sends out; over the second apron it cannot take back more than it sends. Read more in our salary cap aprons explainer.'],
  ['Can I play out the trade?', 'Yes. When the trade is legal and the other team accepts it, "Play this trade" starts the real 2026-27 season in BS Hoops as your team with the deal already made, free in your browser.'],
];

export default function TradeMachinePage() {
  const data = getTradeMachineData();
  return (
    <ContentFrame wide>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'WebApplication', name: 'NBA Trade Machine', url: URL, description: DESCRIPTION,
        applicationCategory: 'GameApplication', operatingSystem: 'Any', isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@type': 'Organization', name: 'BS Sports GM LLC' },
      }} />
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'FAQPage',
        mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      }} />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: `${SITE}/` }, { label: 'Trade Machine', url: URL }])} />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Trade Machine' }]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={{ fontFamily: 'var(--font-display)' }}>
          NBA Trade Machine {data.seasonLabel}
        </h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">
          Build a trade between any two teams with real rosters, contracts and draft picks. The machine checks salary matching
          under the {money(data.firstApron)} first apron and {money(data.secondApron)} second apron, and asks both AI front
          offices whether they would say yes, using the same rules as the trade deadline in BS Hoops.
        </p>
      </header>

      <TradeMachine data={data} initialA="LAL" initialB="DAL" />

      <section className="mt-12 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>How the trade machine works</h2>
          <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
            <li><strong>Pick two teams</strong> with the dropdowns at the top of each side.</li>
            <li><strong>Click players and picks</strong> each team sends, up to eight per side.</li>
            <li><strong>Read the verdict</strong>: whether the salaries match, how much salary each team can take back, and whether each front office accepts.</li>
            <li><strong>Share or play it</strong>: copy the link, or start the real season with the trade made.</li>
          </ol>
        </div>
        <div>
          <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>{data.seasonLabel} cap numbers</h2>
          <dl className="grid grid-cols-2 gap-3">
            {[['Salary cap', data.cap], ['Luxury tax', data.taxLine], ['First apron', data.firstApron], ['Second apron', data.secondApron]].map(([l, v]) => (
              <div key={l as string} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                <dt className="text-xs text-[var(--text-sec)]">{l}</dt>
                <dd className="text-xl font-black tabular-nums">{money(v as number)}</dd>
              </div>
            ))}
          </dl>
          <Link href="/glossary/nba-salary-cap-aprons" className="inline-block mt-3 text-sm font-semibold text-[var(--accent)] hover:underline">How the aprons work →</Link>
          <Link href="/glossary/pick-protections" className="block mt-1 text-sm font-semibold text-[var(--accent)] hover:underline">How pick protections work →</Link>
          <Link href="/best/nba-trade-machines" className="block mt-1 text-sm font-semibold text-[var(--accent)] hover:underline">NBA trade machines compared →</Link>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-black mb-4" style={{ fontFamily: 'var(--font-display)' }}>Trade machine by team</h2>
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {data.teams.map(t => (
            <Link key={t.abbrev} href={`/trade-machine/${t.slug}`} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 hover:border-[var(--accent)] transition-colors">
              <span className="block text-xs text-[var(--text-sec)]">{t.city}</span>
              <span className="block font-bold" style={{ color: t.color }}>{t.name}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-12 max-w-3xl">
        <h2 className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>Trade machine FAQ</h2>
        <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-4">
              <h3 className="font-bold mb-1">{q}</h3>
              <p className="text-[var(--text-sec)] leading-relaxed">{a}</p>
            </div>
          ))}
        </div>
      </section>
    </ContentFrame>
  );
}
