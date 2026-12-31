import Link from 'next/link';
import { APP_NAME } from '@/lib/config';

/**
 * Shared server-rendered pieces for the public content pages (landing pages,
 * the blog, the company pages). Ported from BS Hoops's ContentBits. Theme
 * tokens only; there is no typography plugin here, so article elements are
 * styled with child selectors.
 *
 * The site header and footer come from the root layout, so the frame here is
 * only the column.
 */

export const ARTICLE_PROSE = [
  'text-[16px] leading-[1.75] text-[var(--text)]',
  '[&_p]:my-4',
  '[&_h2]:text-2xl [&_h2]:font-extrabold [&_h2]:tracking-tight [&_h2]:mt-10 [&_h2]:mb-3',
  '[&_h3]:text-lg [&_h3]:font-bold [&_h3]:mt-7 [&_h3]:mb-2',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-4 [&_li]:my-1.5',
  '[&_a]:text-[var(--accent)] [&_a]:font-semibold hover:[&_a]:underline',
  '[&_strong]:font-semibold',
  '[&_table]:w-full [&_table]:my-6 [&_table]:text-sm [&_table]:border-collapse',
  '[&_th]:text-left [&_th]:font-semibold [&_th]:bg-[var(--surface-2)] [&_th]:px-3 [&_th]:py-2 [&_th]:border-b [&_th]:border-[var(--border)]',
  '[&_td]:px-3 [&_td]:py-2 [&_td]:border-b [&_td]:border-[var(--border)] [&_td]:align-top',
].join(' ');

export interface Crumb { label: string; href?: string }

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-y-1 text-sm text-[var(--text-sec)]">
      {items.map((c, i) => (
        <span key={`${c.label}-${i}`} className="inline-flex min-w-0 items-center">
          {i > 0 && <span className="mx-2 opacity-60">/</span>}
          {c.href ? (
            <Link href={c.href} className="hover:text-[var(--text)]">{c.label}</Link>
          ) : (
            <span className="truncate text-[var(--text)]">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/** schema.org BreadcrumbList for the same trail. */
export function breadcrumbJsonLd(items: { label: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: c.url })),
  };
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export function PlayCta({ title, body, secondary }: { title: string; body: string; secondary?: { label: string; href: string } }) {
  return (
    <div className="mt-12 rounded-2xl border px-6 py-8 text-center" style={{ borderColor: 'var(--accent)', background: 'var(--accent-glow)' }}>
      <h2 className="mb-2 text-2xl font-extrabold tracking-tight">{title}</h2>
      <p className="mx-auto mb-5 max-w-xl text-[var(--text-sec)]">{body}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/#pick" className="inline-block rounded-lg px-6 py-3 font-semibold text-white hover:brightness-95" style={{ background: 'var(--accent)' }}>
          Play {APP_NAME} free
        </Link>
        {secondary && (
          <Link href={secondary.href} className="inline-block rounded-lg border bg-[var(--surface)] px-6 py-3 font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>
            {secondary.label}
          </Link>
        )}
      </div>
    </div>
  );
}

/** The column every content page sits in. */
export function ContentFrame({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <main className={`${wide ? 'max-w-5xl' : 'max-w-3xl'} mx-auto px-4 pb-16 pt-8`}>{children}</main>;
}
