import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { POSTS, postBySlug } from '@/lib/content/posts';

export const dynamicParams = false;
export function generateStaticParams() { return POSTS.map(p => ({ slug: p.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  return post ? { title: post.title, description: post.description, alternates: { canonical: `/blog/${post.slug}` } } : {};
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();
  return (
    <main className="mx-auto max-w-2xl px-4 pb-28 pt-8">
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
    </main>
  );
}
