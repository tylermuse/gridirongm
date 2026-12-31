import { Breadcrumbs, ContentFrame } from '@/components/content/ContentBits';

/**
 * Shell for the plain information pages (about, contact, privacy, terms).
 * A server component: these pages are ordinary HTML for crawlers and for
 * people who want to know who runs the site.
 */

const PROSE = [
  'text-[15px] leading-relaxed text-[var(--text)]',
  '[&_p]:my-3',
  '[&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:mt-9 [&_h2]:mb-3',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-3 [&_li]:my-1.5',
  '[&_a]:text-[var(--accent)] [&_a]:font-semibold hover:[&_a]:underline',
  '[&_strong]:font-semibold',
].join(' ');

export function LegalPage({ title, updated, children }: { title: string; updated?: string; children: React.ReactNode }) {
  return (
    <ContentFrame>
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: title }]} />
      <h1 className="mb-1 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      {updated && <p className="mb-6 text-sm text-[var(--text-sec)]">Last updated: {updated}</p>}
      <div className={`mt-4 rounded-2xl border bg-[var(--surface)] px-5 py-6 sm:px-8 ${PROSE}`} style={{ borderColor: 'var(--border)' }}>
        {children}
      </div>
    </ContentFrame>
  );
}
