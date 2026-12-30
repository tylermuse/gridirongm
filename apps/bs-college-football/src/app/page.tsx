import type { Metadata } from 'next';
import Link from 'next/link';
import { CloudLeagues } from '@/components/home/CloudLeagues';
import { HOME_DESCRIPTION, HOME_TITLE, HomeIntro } from '@/components/home/HomeIntro';
import { Hero } from '@/components/home/Hero';
import { ProgramPicker } from '@/components/home/ProgramPicker';
import { YourLeagues } from '@/components/home/YourLeagues';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-8">
      <Hero />
      <div className="mb-6" />
      <YourLeagues />
      <CloudLeagues />
      <h2 id="pick" className="mb-1 scroll-mt-20 text-lg font-extrabold">Start a new league</h2>
      <p className="mb-4 text-sm text-[var(--text-sec)]">Pick your program to begin.</p>
      <ProgramPicker />
      <p className="mt-10 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
        <Link href="/programs" className="hover:underline">All programs</Link>
        <Link href="/blog" className="hover:underline">How the game works</Link>
      </p>
      <HomeIntro />
    </main>
  );
}

/** The front page's own title and description: the search term it is written for (see HomeIntro). */
export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: '/' },
};
