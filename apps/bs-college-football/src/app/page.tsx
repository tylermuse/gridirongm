import type { Metadata } from 'next';
import Link from 'next/link';
import { CloudLeagues } from '@/components/home/CloudLeagues';
import { HOME_DESCRIPTION, HOME_TITLE, HomeIntro } from '@/components/home/HomeIntro';
import { Hero } from '@/components/home/Hero';
import { ProgramPicker } from '@/components/home/ProgramPicker';
import { YourLeagues } from '@/components/home/YourLeagues';

/**
 * The front page. A new visitor gets the pitch and the program picker; a player
 * with a league in this browser gets their leagues first and no pitch, the way
 * BS Football opens on the team rather than its landing screen.
 */
export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-8 sm:pt-12">
      <Hero />
      <YourLeagues />
      <CloudLeagues />
      <section id="pick" className="scroll-mt-20">
        <h2 className="text-xl font-black tracking-tight">Start a new league</h2>
        <p className="mb-4 text-sm text-[var(--text-sec)]">Pick your program to begin.</p>
        <ProgramPicker />
      </section>
      <p className="mt-10 flex flex-wrap gap-x-5 gap-y-1 border-t border-[var(--border)] pt-6 text-sm font-semibold text-blue-600">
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
