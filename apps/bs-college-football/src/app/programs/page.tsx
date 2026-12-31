import type { Metadata } from 'next';
import Link from 'next/link';
import { JsonLd, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { APP_NAME, siteUrl } from '@/lib/config';
import { CONFERENCES, PROGRAMS } from '@/lib/data/programs';

export const metadata: Metadata = {
  title: 'All 138 college football programs',
  description: `Every program you can coach in ${APP_NAME}, by conference.`,
  alternates: { canonical: '/programs' },
};

export default function ProgramsPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-8">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: `All ${PROGRAMS.length} college football programs in ${APP_NAME}`,
          numberOfItems: PROGRAMS.length,
          itemListElement: PROGRAMS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: `${p.school} ${p.nickname}`, url: siteUrl(`/programs/${p.id}`) })),
        }}
      />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: siteUrl('/') }, { label: 'Programs', url: siteUrl('/programs') }])} />
      <h1 className="text-3xl font-extrabold tracking-tight">All {PROGRAMS.length} programs</h1>
      <p className="mt-2 max-w-2xl text-[var(--text-sec)]">Every school you can coach in {APP_NAME}, with its real conference. Pick one to see what the job looks like.</p>
      {CONFERENCES.map(conference => (
        <section key={conference} className="mt-8">
          <h2 className="mb-2 text-lg font-extrabold">{conference}</h2>
          <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 md:grid-cols-3">
            {PROGRAMS.filter(p => p.conference === conference).sort((a, b) => a.school.localeCompare(b.school)).map(p => (
              <li key={p.id}><Link href={`/programs/${p.id}`} className="font-semibold hover:underline">{p.school}</Link> <span className="text-[var(--text-sec)]">{p.nickname}</span></li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
