import Link from 'next/link';
import type { Metadata } from 'next';
import { PlayCta } from '@/components/marketing/ContentPage';
import { getPublishedPosts } from '@/lib/content/posts';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

export const metadata: Metadata = {
  title: 'Blog — BS Football',
  description: 'Tips, strategies, and guides for football management games. Draft strategy, salary cap management, dynasty building, and more.',
  openGraph: {
    title: 'Blog — BS Football',
    description: 'Tips, strategies, and guides for football management games.',
    url: 'https://bs-football.com/blog',
    images: [SHARE_IMAGE],
  },
};

const CATEGORY_COLORS: Record<string, string> = {
  draft: 'bg-blue-100 text-blue-700',
  'salary-cap': 'bg-green-100 text-green-700',
  comparison: 'bg-purple-100 text-purple-700',
  strategy: 'bg-amber-100 text-amber-700',
  lifestyle: 'bg-rose-100 text-rose-700',
};

const CATEGORY_LABELS: Record<string, string> = {
  draft: 'Draft & Scouting',
  'salary-cap': 'Salary Cap',
  comparison: 'Comparison',
  strategy: 'Strategy',
  lifestyle: 'Lifestyle',
};

function excerpt(html: string, maxLen = 160): string {
  const text = html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/\s\S*$/, '') + '...';
}

export default function BlogIndex() {
  const posts = getPublishedPosts();

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Breadcrumbs */}
      <nav className="text-sm text-gray-500 mb-6">
        <Link href="/" className="hover:text-gray-700">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-gray-900">Blog</span>
      </nav>

      <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-2">Blog</h1>
      <p className="text-lg text-gray-600 mb-10">
        Tips, strategies, and guides for football management games.
      </p>

      {posts.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <p className="text-lg">New content coming soon.</p>
          <p className="mt-2">Check back Tuesday for our first post.</p>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2">
          {posts.map(post => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="group flex h-full flex-col rounded-xl border border-gray-200 bg-white p-6 shadow-sm transition-colors hover:border-blue-400"
            >
              <div className="flex items-center gap-3 mb-3">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${CATEGORY_COLORS[post.category] || 'bg-gray-100 text-gray-600'}`}>
                  {CATEGORY_LABELS[post.category] || post.category}
                </span>
                <span className="text-xs text-gray-400">
                  {post.readingTime} min read
                </span>
              </div>
              <h2 className="text-lg font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-2 leading-snug">
                {post.title}
              </h2>
              <p className="text-sm text-gray-500 leading-relaxed">
                {excerpt(post.content)}
              </p>
              <div className="mt-auto pt-4 text-xs text-gray-400">
                {new Date(post.publishDate).toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* CTA */}
      <PlayCta title="Ready to play?" />
    </div>
  );
}
