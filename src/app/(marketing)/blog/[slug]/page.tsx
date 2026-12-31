import { ContentArticle } from '@/components/marketing/ContentPage';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { blogPosts, getPostBySlug } from '@/lib/content/posts';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return blogPosts.map(post => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return {};
  return {
    title: post.seoTitle,
    description: post.metaDescription,
    keywords: post.keywords,
    openGraph: {
      title: post.seoTitle,
      description: post.metaDescription,
      url: `https://bs-football.com/blog/${post.slug}`,
      type: 'article',
      images: [SHARE_IMAGE],
    },
    alternates: {
      canonical: `https://bs-football.com/blog/${post.slug}`,
    },
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  draft: 'Draft & Scouting',
  'salary-cap': 'Salary Cap',
  comparison: 'Comparison',
  strategy: 'Strategy',
  lifestyle: 'Lifestyle',
};

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) notFound();

  const jsonLd = post.schema === 'HowTo'
    ? {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        name: post.title,
        description: post.metaDescription,
      }
    : post.schema === 'FAQ'
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        name: post.title,
        description: post.metaDescription,
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: post.title,
        description: post.metaDescription,
        datePublished: post.publishDate,
      };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ContentArticle
        crumbs={[{ label: 'Blog', href: '/blog' }, { label: post.title }]}
        eyebrow={CATEGORY_LABELS[post.category] || post.category}
        title={post.title}
        meta={
          <>
            <span>
              {new Date(post.publishDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
            </span>
            <span aria-hidden="true">·</span>
            <span>{post.readingTime} min read</span>
          </>
        }
        html={post.content}
        ctaTitle="Ready to put this into practice?"
        relatedTitle="Related reading"
        related={post.internalLinks}
      />
    </>
  );
}
