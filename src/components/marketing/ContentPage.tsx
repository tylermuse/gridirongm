import Link from 'next/link';

/**
 * The shared look for the site's reading pages: comparisons, "best of" lists,
 * glossary entries, alternatives, audience pages, blog posts and the About,
 * Privacy and Terms pages. One white card on the page background, the same
 * header, the same call to action and related links, so these pages match
 * each other and the tools (trade machine, mock draft).
 *
 * Body styles for authored HTML live in globals.css under `.article-body`.
 */

export interface Crumb {
  label: string;
  href?: string;
}

/** Classes for a body of prose inside the card: typography plus .article-body. */
export const ARTICLE_PROSE = `article-body prose prose-gray max-w-none sm:prose-lg
  prose-headings:font-bold prose-headings:text-gray-900
  prose-p:text-gray-700 prose-p:leading-relaxed
  prose-li:text-gray-700
  prose-strong:text-gray-900
  prose-a:text-blue-600 prose-a:font-medium prose-a:no-underline hover:prose-a:underline`;

/**
 * Light touch-ups to authored HTML so it can be styled:
 *  - every table gets a wrapper (rounded outline, sideways scroll on a phone)
 *  - a leading "TL;DR" heading and its first paragraph become a summary box
 */
export function prepareArticleHtml(html: string): string {
  return html
    .replace(/<table/g, '<div class="table-wrap"><table')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/^\s*<h2>\s*TL;DR\s*<\/h2>\s*<p>([\s\S]*?)<\/p>/, '<div class="tldr"><p class="tldr-label">TL;DR</p><p>$1</p></div>');
}

export function ContentPage({
  crumbs,
  eyebrow,
  title,
  dek,
  meta,
  width = 'max-w-3xl',
  children,
}: {
  crumbs: Crumb[];
  /** Small label above the title: what kind of page this is. */
  eyebrow?: string;
  title: string;
  /** One or two sentences under the title. */
  dek?: string;
  /** Small print under the title: date, reading time. */
  meta?: React.ReactNode;
  width?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`${width} mx-auto px-4 sm:px-6 py-8 sm:py-10`}>
      <nav className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-gray-800">Home</Link>
        {crumbs.map((c, i) => (
          <span key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-2">
            <span className="text-gray-300" aria-hidden="true">/</span>
            {c.href ? (
              <Link href={c.href} className="hover:text-gray-800">{c.label}</Link>
            ) : (
              <span className={i === crumbs.length - 1 ? 'truncate text-gray-800' : ''}>{c.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <header className="border-b border-gray-200 px-5 py-6 sm:px-10 sm:py-8">
          {eyebrow && (
            <p className="mb-3 inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-blue-700">{eyebrow}</p>
          )}
          <h1 className="text-3xl font-bold leading-tight text-gray-900 sm:text-4xl">{title}</h1>
          {dek && <p className="mt-3 text-lg leading-relaxed text-gray-600">{dek}</p>}
          {meta && <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">{meta}</div>}
        </header>
        <div className="px-5 py-6 sm:px-10 sm:py-8">{children}</div>
      </div>
    </div>
  );
}

/** The call to action that closes a reading page. Solid, no gradient. */
export function PlayCta({ title, body }: { title: string; body?: string }) {
  return (
    <div className="mt-10 flex flex-col items-start gap-4 rounded-xl bg-blue-600 px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-1 text-blue-50">{body ?? "BS Football is free, runs in your browser, and you'll be drafting in 60 seconds."}</p>
      </div>
      <Link href="/" className="shrink-0 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-blue-700 shadow-sm hover:bg-blue-50">
        Play now, free →
      </Link>
    </div>
  );
}

export function RelatedLinks({ title = 'Related', links }: { title?: string; links: Array<{ label: string; href: string }> }) {
  if (links.length === 0) return null;
  return (
    <div className="mt-8 border-t border-gray-200 pt-6">
      <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-500">{title}</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-800 hover:border-blue-400 hover:text-blue-700"
            >
              <span>{link.label}</span>
              <span className="text-gray-400" aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A full authored page (comparison, glossary entry, blog post): header, body, CTA, related. */
export function ContentArticle({
  crumbs, eyebrow, title, dek, meta, html, ctaTitle, relatedTitle, related,
}: {
  crumbs: Crumb[];
  eyebrow?: string;
  title: string;
  dek?: string;
  meta?: React.ReactNode;
  html: string;
  ctaTitle: string;
  relatedTitle?: string;
  related: Array<{ label: string; href: string }>;
}) {
  return (
    <ContentPage crumbs={crumbs} eyebrow={eyebrow} title={title} dek={dek} meta={meta}>
      <article>
        <div className={ARTICLE_PROSE} dangerouslySetInnerHTML={{ __html: prepareArticleHtml(html) }} />
      </article>
      <PlayCta title={ctaTitle} />
      <RelatedLinks title={relatedTitle} links={related} />
    </ContentPage>
  );
}
