import Link from 'next/link';
import { GuestNote } from '@/components/home/GuestNote';
import { HeroVideo } from '@/components/home/HeroVideo';
import { APP_DESCRIPTION, APP_TAGLINE } from '@/lib/config';

const POINTS = ['138 real programs', 'Recruiting & the transfer portal', 'NIL money', 'Draft classes for BS Football'];

/**
 * The front page's hero, laid out as BS Football's: the pitch, one button to the
 * program picker, and the gameplay video in a frame. Only a new visitor sees it:
 * once this browser holds a league the page opens on the leagues instead
 * (`data-returning` on the root element hides it before the first paint).
 */
export function Hero() {
  return (
    <section className="home-hero mx-auto mb-12 max-w-3xl text-center">
      <h1 className="text-3xl font-black leading-[1.05] tracking-tight sm:text-5xl">{APP_TAGLINE}</h1>
      <p className="mx-auto mt-4 max-w-2xl text-base text-[var(--text-sec)] sm:text-lg">{APP_DESCRIPTION}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <a
          href="#pick"
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-7 py-3.5 text-base font-bold text-white shadow-lg shadow-blue-600/25 transition-colors hover:bg-blue-700"
        >
          Pick your program &mdash; play free <span aria-hidden>&rarr;</span>
        </a>
        <Link
          href="/programs"
          className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5 text-sm font-semibold transition-colors hover:border-blue-400"
        >
          Browse all 138
        </Link>
      </div>
      <div className="mt-6 hidden flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-sm font-semibold text-[var(--text-sec)] sm:flex">
        {POINTS.map((point, i) => (
          <span key={point} className="flex items-center gap-x-4">
            {i > 0 && <span aria-hidden className="opacity-40">&middot;</span>}
            {point}
          </span>
        ))}
      </div>
      <div className="mx-auto mt-7 max-w-2xl overflow-hidden rounded-xl border border-[var(--border)] shadow-xl">
        <HeroVideo />
      </div>
      <GuestNote />
    </section>
  );
}
