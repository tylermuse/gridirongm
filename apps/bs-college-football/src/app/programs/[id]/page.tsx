import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { APP_NAME, SHARE_IMAGE, siteUrl } from '@/lib/config';
import { PROGRAMS } from '@/lib/data/programs';
import { PROGRAM_COUNT, money, programPage } from '@/lib/content/programPages';

export const dynamicParams = false;
export function generateStaticParams() { return PROGRAMS.map(p => ({ id: p.id })); }

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const page = programPage((await params).id);
  if (!page) return {};
  const { program } = page;
  const title = `Coach ${program.school} ${program.nickname} football`;
  const description = `Take over ${program.school} in ${APP_NAME}: recruit, work the transfer portal and chase a playoff in the ${program.conference}. Free in your browser.`;
  return {
    title,
    description,
    alternates: { canonical: `/programs/${program.id}` },
    openGraph: { title, description, url: `/programs/${program.id}`, siteName: APP_NAME, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

const card = 'rounded-xl border bg-[var(--surface)] p-4';
const border = { borderColor: 'var(--border)' };

export default async function ProgramPage({ params }: { params: Promise<{ id: string }> }) {
  const page = programPage((await params).id);
  if (!page) notFound();
  const { program } = page;
  const url = siteUrl(`/programs/${program.id}`);
  return (
    <main className="mx-auto max-w-3xl px-4 pb-28 pt-8">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: `Coach ${program.school} ${program.nickname} football`,
          url,
          isPartOf: { '@type': 'VideoGame', name: APP_NAME, url: siteUrl('/') },
          about: {
            '@type': 'SportsTeam',
            name: `${program.school} ${program.nickname}`,
            sport: 'American football',
            memberOf: { '@type': 'SportsOrganization', name: program.conference },
          },
        }}
      />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: siteUrl('/') }, { label: 'Programs', url: siteUrl('/programs') }, { label: program.school, url }])} />
      <p className="text-sm"><Link href="/programs" className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>All programs</Link></p>
      <div className="mt-3 flex items-center gap-4">
        <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white" style={{ background: program.primaryColor }}>{program.abbreviation}</span>
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Coach {program.school} {program.nickname}</h1>
          <p className="text-sm text-[var(--text-sec)]">{program.conference} · {program.state}</p>
        </div>
      </div>
      <p className="mt-4 text-[var(--text-sec)]">
        In {APP_NAME} you are the GM of {program.school}. You set the depth chart, recruit high school prospects, work the transfer portal, split the NIL money and try to reach the playoff.
        It runs in your browser and is free to start.
      </p>
      <p className="mt-5"><Link href={`/?program=${program.id}#pick`} className="inline-block rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: 'var(--accent)' }}>Coach {program.school}</Link></p>

      <h2 className="mb-2 mt-8 text-lg font-extrabold">The job</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div className={card} style={border}><dt className="text-xs text-[var(--text-sec)]">Prestige</dt><dd className="text-lg font-extrabold">{program.prestige}</dd><dd className="text-xs text-[var(--text-sec)]">No. {page.prestigeRank} of {PROGRAM_COUNT} at the start</dd></div>
        <div className={card} style={border}><dt className="text-xs text-[var(--text-sec)]">The school expects</dt><dd className="text-lg font-extrabold">{page.expects} wins</dd><dd className="text-xs text-[var(--text-sec)]">of 12 a season</dd></div>
        <div className={card} style={border}><dt className="text-xs text-[var(--text-sec)]">NIL money</dt><dd className="text-lg font-extrabold">{money(page.nil)}</dd><dd className="text-xs text-[var(--text-sec)]">a year, to split three ways</dd></div>
      </dl>
      <p className="mt-3 text-sm text-[var(--text-sec)]">
        Miss those expectations by a wide margin three seasons running and you are fired. Beat them and a bigger school may offer you its job.
      </p>

      {page.rosterSize > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-lg font-extrabold">The 2026 roster</h2>
          <p className="text-sm text-[var(--text-sec)]">
            A new league starts from {program.school}&apos;s real 2026 roster: {page.rosterSize} players, of whom the game keeps the best 85.
            {page.blueChips ? ` ${page.blueChips} of them were four- or five-star recruits.` : ''}
            {page.homeStates.length ? ` Most come from ${page.homeStates.map(([state]) => state).join(', ')}.` : ''}
            {' '}Player ratings are made by the game, not taken from real life.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            {page.byPosition.map(([position, n]) => <li key={position} className="rounded-lg border px-2.5 py-1" style={border}><b>{position}</b> {n}</li>)}
          </ul>
        </>
      )}

      {page.rivals.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-lg font-extrabold">Rivals</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {page.rivals.map(p => <li key={p.id}><Link href={`/programs/${p.id}`} className="font-semibold hover:underline">{p.school}</Link></li>)}
          </ul>
        </>
      )}

      <h2 className="mb-2 mt-8 text-lg font-extrabold">Also in the {program.conference}</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {page.conferenceMates.map(p => <li key={p.id}><Link href={`/programs/${p.id}`} className="font-semibold hover:underline">{p.school}</Link></li>)}
      </ul>

      <h2 className="mb-2 mt-8 text-lg font-extrabold">How the job works</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <li><Link href="/blog/your-first-season" className="font-semibold hover:underline">Your first season</Link></li>
        <li><Link href="/blog/how-recruiting-works" className="font-semibold hover:underline">How recruiting works</Link></li>
        <li><Link href="/blog/how-the-transfer-portal-works" className="font-semibold hover:underline">The transfer portal</Link></li>
        <li><Link href="/blog/nil-money-explained" className="font-semibold hover:underline">NIL money</Link></li>
        <li><Link href="/blog/keeping-your-job" className="font-semibold hover:underline">Expectations and job security</Link></li>
      </ul>
    </main>
  );
}
