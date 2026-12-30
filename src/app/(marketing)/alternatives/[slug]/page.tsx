import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ContentArticle } from '@/components/marketing/ContentPage';
import { seoPages, getPageBySlug } from '@/lib/content/pages';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

interface Props {
  params: Promise<{ slug: string }>;
}

const section = 'alternatives';

export async function generateStaticParams() {
  return seoPages.filter(p => p.section === section).map(p => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = getPageBySlug(section, slug);
  if (!page) return {};
  return {
    title: page.seoTitle,
    description: page.metaDescription,
    keywords: page.keywords,
    openGraph: {
      title: page.seoTitle,
      description: page.metaDescription,
      url: `https://bs-football.com/${section}/${page.slug}`,
      images: [SHARE_IMAGE],
    },
    alternates: { canonical: `https://bs-football.com/${section}/${page.slug}` },
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const page = getPageBySlug(section, slug);
  if (!page) notFound();

  const jsonLd = page.schema === 'FAQ'
    ? { '@context': 'https://schema.org', '@type': 'FAQPage', name: page.title, description: page.metaDescription }
    : { '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, description: page.metaDescription };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <ContentArticle
        crumbs={[{ label: 'Alternatives' }, { label: page.title }]}
        eyebrow="Alternatives"
        title={page.title}
        html={page.content}
        ctaTitle="Ready to play?"
        related={page.internalLinks}
      />
    </>
  );
}
