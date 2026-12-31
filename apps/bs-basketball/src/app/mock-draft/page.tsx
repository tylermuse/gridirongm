import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content/rosters2026';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { simulatorData } from '@/lib/mockDraft/build';
import { PICKS_READ, PICKS_TRADES_THROUGH } from '@/lib/mockDraft/picks2027';
import { BOARD, fmtDate, getMockDraft } from '@/lib/mockDraft/server';
import { DataSources, DISPLAY, Faq, H2, LotteryRules, TEXT_LINK, TeamGrid, faqJsonLd } from './MockDraftBits';
import { MockDraftSimulator } from './MockDraftSimulator';

/**
 * /mock-draft: the 2027 NBA mock draft simulator, the Hoops counterpart of BS
 * Football's /mock-draft. Static: the order is projected at build time from the
 * season odds, and the simulator reads a shared link's values from the address
 * bar in the browser, so every link shares this one canonical page.
 */

export const dynamic = 'force-static';

const URL = `${SITE}/mock-draft`;
const TITLE = '2027 NBA Mock Draft Simulator: Free, All 60 Picks';
const DESCRIPTION =
  'Free 2027 NBA mock draft simulator. Pick a team, run the new 16-team draft lottery and make every one of its picks over two rounds, with real traded picks and protections, roster needs and a board of 80 real prospects. The other 29 teams draft for themselves.';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | BS Hoops` },
  description: DESCRIPTION,
  keywords: ['2027 NBA mock draft simulator', 'NBA mock draft simulator', '2027 NBA mock draft', 'NBA draft lottery simulator', '2027 NBA draft prospects', 'NBA draft simulator'],
  alternates: { canonical: URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL, type: 'website', images: [SHARE_IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
};

const FAQ: [string, string][] = [
  [
    'How does the 2027 NBA mock draft simulator work?',
    'Pick a team and start. The simulator runs a lottery drawing for the 16 lottery teams, sets all 60 picks, and gives each pick to the team that really owns it. The other 29 teams draft for themselves; the draft stops whenever your team is on the clock and you choose from the players left on the board.',
  ],
  [
    'Is the draft order real?',
    'It is a projection. The order starts from the current standings and the rest of the season as simulated for our playoff odds, then the lottery is drawn with the odds the NBA adopted for 2027: three, two or one lottery balls a team, 16 teams, and every one of the first 16 picks set by the drawing.',
  ],
  [
    'Are traded picks and protections included?',
    'Yes. Every 2027 pick that has been traded goes to the team that holds it, with its protections and swap rights applied to the order of each drawing. A top-four protected pick that lands third stays home; the same pick at No. 9 changes hands.',
  ],
  [
    'Who are the prospects?',
    `The real 2027 class: ${BOARD.prospects.length} players from college basketball and professional leagues abroad, with position, school or club, size, age, this season's numbers and a short scouting note. The ranking is a consensus of ESPN's, Bleacher Report's and FanSided's December 2026 boards.`,
  ],
  [
    'How are my picks graded?',
    'Against the consensus board. Taking a player later than his board rank is value and earlier is a reach, and the same gap counts for less late in the draft. A pick at a position your roster needs earns a little extra.',
  ],
  [
    'Can I share my mock draft?',
    'Yes. When the draft is over, copy the link: it carries your team, the lottery drawing and your picks, so anyone who opens it sees the same 60 picks.',
  ],
];

export default async function MockDraftPage() {
  const data = await getMockDraft();
  const sim = simulatorData(data);
  const first = data.house[0];
  const firstTeam = data.teams.find(t => t.abbrev === first.owner)!;
  const firstPlayer = data.prospects.find(p => p.id === first.prospectId)!;

  return (
    <ContentFrame wide>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'WebApplication', name: '2027 NBA Mock Draft Simulator', url: URL, description: DESCRIPTION,
        applicationCategory: 'GameApplication', operatingSystem: 'Any', isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@type': 'Organization', name: 'BS Sports GM LLC' },
      }} />
      <JsonLd data={faqJsonLd(FAQ)} />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: `${SITE}/` }, { label: 'Mock Draft Simulator', url: URL }])} />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Mock Draft Simulator' }]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={DISPLAY}>
          2027 NBA Mock Draft Simulator
        </h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">
          Take over a team&apos;s draft. The simulator runs the NBA&apos;s new 16-team lottery, hands every pick to the team that really
          owns it, and stops when you are on the clock. Two rounds, 60 picks, {data.prospects.length} real prospects.
        </p>
      </header>

      <MockDraftSimulator data={sim} />

      <section className="mt-12 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className={H2} style={DISPLAY}>How to run a mock draft</h2>
          <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
            <li><strong>Pick a team.</strong> Each card shows the picks that team is projected to make.</li>
            <li><strong>Start.</strong> A lottery drawing sets the order, so your pick can move up or down from the projection.</li>
            <li><strong>Draft.</strong> When you are on the clock, open a prospect for his scouting note and press Draft, or let the front office pick.</li>
            <li><strong>Read your grades</strong>, copy a link to the draft, or start the real season as that team.</li>
          </ol>
        </div>
        <div>
          <h2 className={H2} style={DISPLAY}>The projected draft, pick by pick</h2>
          <p className="leading-relaxed">
            As the standings sit through {fmtDate(data.resultsThrough)}, the {firstTeam.fullName} are projected to pick first, and our
            mock has them taking {firstPlayer.name}, {firstPlayer.team}.
          </p>
          <Link href="/mock-draft/2027" className={`mt-3 inline-block ${TEXT_LINK}`}>2027 NBA mock draft: the full first round →</Link>
          <Link href="/predictions" className={`mt-1 block ${TEXT_LINK}`}>NBA playoff odds behind the order →</Link>
          <Link href="/trade-machine" className={`mt-1 block ${TEXT_LINK}`}>NBA trade machine, with 2027 picks →</Link>
        </div>
      </section>

      <section className="mt-12">
        <h2 className={H2} style={DISPLAY}>How the 2027 draft order is set</h2>
        <LotteryRules field={data.field} />
      </section>

      <section className="mt-12">
        <h2 className={H2} style={DISPLAY}>Where the data comes from</h2>
        <DataSources
          standingsThrough={fmtDate(data.resultsThrough)}
          boardResearched={BOARD.researched}
          boardMethod={BOARD.method}
          boardSources={BOARD.sources}
          picksRead={PICKS_READ}
          picksThrough={PICKS_TRADES_THROUGH}
        />
      </section>

      <section className="mt-12">
        <h2 className={H2} style={DISPLAY}>2027 mock draft by team</h2>
        <TeamGrid teams={data.teams} note={t => { const n = (sim.projectedPicks[t.abbrev] ?? []).length; return n ? `${n} ${n === 1 ? 'pick' : 'picks'}` : 'No picks'; }} />
      </section>

      <section className="mt-12 max-w-3xl">
        <h2 className={H2} style={DISPLAY}>Mock draft simulator FAQ</h2>
        <Faq items={FAQ} />
      </section>

      <PlayCta
        title="Draft night is one day. Run the other 364."
        body="BS Hoops is a free NBA GM game in your browser: real rosters and contracts, the salary cap and aprons, trades, free agency and a draft every summer."
        secondary={{ label: '2027 NBA mock draft', href: '/mock-draft/2027' }}
      />
    </ContentFrame>
  );
}
