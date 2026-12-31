import type { Metadata } from 'next';
import Link from 'next/link';
import { JsonLd } from '@/components/content/ContentBits';
import { APP_NAME, siteUrl } from '@/lib/config';
import { POSTS } from '@/lib/content/posts';

export const metadata: Metadata = {
  title: 'How the game works',
  description: `Guides to recruiting, the draft and the rest of ${APP_NAME}.`,
  alternates: { canonical: '/blog' },
};

export default function BlogPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-28 pt-8">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: `${APP_NAME}: how the game works`,
          url: siteUrl('/blog'),
          blogPost: POSTS.map(post => ({ '@type': 'BlogPosting', headline: post.title, url: siteUrl(`/blog/${post.slug}`), datePublished: post.date })),
        }}
      />
      <h1 className="text-3xl font-extrabold tracking-tight">How the game works</h1>
      <p className="mt-2 text-[var(--text-sec)]">Short guides to the parts of {APP_NAME} that reward a plan.</p>
      <ul className="mt-6 space-y-4">
        {POSTS.map(post => (
          <li key={post.slug} className="rounded-xl border bg-[var(--surface)] p-4" style={{ borderColor: 'var(--border)' }}>
            <h2 className="text-lg font-extrabold"><Link href={`/blog/${post.slug}`} className="hover:underline">{post.title}</Link></h2>
            <p className="mt-1 text-sm text-[var(--text-sec)]">{post.description}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
