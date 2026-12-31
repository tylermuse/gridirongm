import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { APP_NAME, SHARE_IMAGE, siteUrl } from '@/lib/config';
import { extractFaq, getPageBySlug, seoPages, type SEOPage } from '@/lib/content/pages';
import { ARTICLE_PROSE, Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';

/**
 * Shared renderer for the landing pages people find through search (/vs,
 * /alternatives, /best, /for, /glossary). Ported from BS Hoops, which ported
 * it from BS Football, where these pages bring in most of the search traffic.
 * Each route file is a thin wrapper around this.
 */

type Section = SEOPage['section'];

export const SECTION_LABELS: Record<Section, string> = {
  vs: 'Comparisons',
  alternatives: 'Alternatives',
  best: 'Best of',
  for: 'For fans',
  glossary: 'Glossary',
};

export function seoStaticParams(section: Section) {
  return seoPages.filter(p => p.section === section).map(p => ({ slug: p.slug }));
}

export function seoMetadata(section: Section, slug: string): Metadata {
  const page = getPageBySlug(section, slug);
  if (!page) return {};
  const path = `/${section}/${page.slug}`;
  return {
    // The page title already names the game where it should, so skip the layout's "· BS College Football" suffix.
    title: { absolute: page.seoTitle },
    description: page.metaDescription,
    keywords: page.keywords,
    alternates: { canonical: path },
    openGraph: { title: page.seoTitle, description: page.metaDescription, url: path, siteName: APP_NAME, type: 'article', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: page.seoTitle, description: page.metaDescription, images: [SHARE_IMAGE] },
  };
}

export function SeoLandingPage({ section, slug }: { section: Section; slug: string }) {
  const page = getPageBySlug(section, slug);
  if (!page) notFound();

  const url = siteUrl(`/${section}/${page.slug}`);
  const faq = page.schema === 'FAQ' ? extractFaq(page.content) : [];

  return (
    <ContentFrame>
      <JsonLd
        data={faq.length > 0
          ? {
              '@context': 'https://schema.org',
              '@type': 'FAQPage',
              name: page.title,
              url,
              mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
            }
          : {
              '@context': 'https://schema.org',
              '@type': 'WebPage',
              name: page.title,
              description: page.metaDescription,
              url,
              about: { '@type': 'VideoGame', name: APP_NAME, url: siteUrl('/') },
            }}
      />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: siteUrl('/') }, { label: page.title, url }])} />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: SECTION_LABELS[section] }]} />

      <article>
        <header className="mb-8">
          <h1 className="text-3xl font-extrabold leading-[1.1] tracking-tight sm:text-[2.5rem]">{page.title}</h1>
          <p className="mt-4 text-lg leading-relaxed text-[var(--text-sec)]">{page.metaDescription}</p>
        </header>
        <div
          className={`overflow-x-auto rounded-2xl border bg-[var(--surface)] px-5 py-6 sm:px-9 sm:py-8 ${ARTICLE_PROSE}`}
          style={{ borderColor: 'var(--border)' }}
          dangerouslySetInnerHTML={{ __html: page.content }}
        />
      </article>

      <PlayCta
        title="Ready to run a program?"
        body={`${APP_NAME} is free and runs in your browser, with no download and no account needed to start. Pick a school and you are recruiting in about a minute.`}
        secondary={{ label: 'Browse all 138 programs', href: '/programs' }}
      />

      {page.internalLinks.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-[var(--text-sec)]">Related</h2>
          <div className="flex flex-wrap gap-2">
            {page.internalLinks.map(link => (
              <Link key={link.href} href={link.href} className="rounded-full border bg-[var(--surface)] px-3 py-1.5 text-sm hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>
                {link.label}
              </Link>
            ))}
          </div>
        </section>
      )}
    </ContentFrame>
  );
}
