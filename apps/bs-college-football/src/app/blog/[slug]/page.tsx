import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { APP_NAME, COMPANY_NAME, SHARE_IMAGE, siteUrl } from '@/lib/config';
import { POSTS, postBySlug } from '@/lib/content/posts';

export const dynamicParams = false;
export function generateStaticParams() { return POSTS.map(p => ({ slug: p.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  if (!post) return {};
  const path = `/blog/${post.slug}`;
  return {
    title: post.title,
    description: post.description,
    alternates: { canonical: path },
    openGraph: { title: post.title, description: post.description, url: path, siteName: APP_NAME, type: 'article', publishedTime: post.date, images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: post.title, description: post.description, images: [SHARE_IMAGE] },
  };
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();
  const url = siteUrl(`/blog/${post.slug}`);
  const others = POSTS.filter(p => p.slug !== post.slug);
  return (
    <main className="mx-auto max-w-2xl px-4 pb-28 pt-8">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.description,
          datePublished: post.date,
          dateModified: post.date,
          url,
          mainEntityOfPage: url,
          author: { '@type': 'Organization', name: COMPANY_NAME },
          publisher: { '@type': 'Organization', name: COMPANY_NAME },
        }}
      />
      <JsonLd data={breadcrumbJsonLd([{ label: 'Home', url: siteUrl('/') }, { label: 'How the game works', url: siteUrl('/blog') }, { label: post.title, url }])} />
      <p className="text-sm"><Link href="/blog" className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>How the game works</Link></p>
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight">{post.title}</h1>
      <p className="mt-2 text-[var(--text-sec)]">{post.description}</p>
      {post.sections.map(section => (
        <section key={section.heading} className="mt-7">
          <h2 className="text-xl font-extrabold">{section.heading}</h2>
          {section.paragraphs.map(text => <p key={text.slice(0, 40)} className="mt-3 leading-relaxed">{text}</p>)}
        </section>
      ))}
      <p className="mt-8"><Link href="/#pick" className="inline-block rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: 'var(--accent)' }}>Pick your program</Link></p>
      <h2 className="mt-10 text-sm font-bold uppercase tracking-wider text-[var(--text-sec)]">More guides</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {others.map(other => <li key={other.slug}><Link href={`/blog/${other.slug}`} className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>{other.title}</Link></li>)}
      </ul>
    </main>
  );
}
