import Link from 'next/link';
import { GuestNote } from '@/components/home/GuestNote';
import { APP_DESCRIPTION, APP_TAGLINE } from '@/lib/config';

const POINTS = ['138 real programs', 'Recruiting & the transfer portal', 'NIL money', 'Draft classes for BS Football'];

/**
 * The front page's hero, laid out as BS Football's: the pitch, one button to the
 * program picker, and a field with a drive playing out on it. Only a new visitor
 * sees it: once this browser holds a league the page opens on the leagues instead
 * (`data-returning` on the root element hides it before the first paint).
 * The animation is CSS only and stops for people who ask for reduced motion.
 */
export function Hero() {
  const yards = [10, 20, 30, 40, 50, 40, 30, 20, 10];
  return (
    <section className="home-hero mx-auto mb-12 max-w-3xl text-center">
      <style>{`
        .hero-ball { animation: hero-drive 9s ease-in-out infinite; }
        .hero-line { animation: hero-chain 9s ease-in-out infinite; }
        .hero-flash { animation: hero-score 9s linear infinite; opacity: 0; }
        @keyframes hero-drive { 0% { transform: translateX(0); } 14% { transform: translateX(90px); } 22% { transform: translateX(90px); } 40% { transform: translateX(250px); } 48% { transform: translateX(250px); } 62% { transform: translateX(330px); } 70% { transform: translateX(330px); } 88%, 100% { transform: translateX(520px); } }
        @keyframes hero-chain { 0%, 21% { transform: translateX(100px); } 22%, 47% { transform: translateX(200px); } 48%, 69% { transform: translateX(300px); } 70%, 100% { transform: translateX(400px); } }
        @keyframes hero-score { 0%, 86% { opacity: 0; } 90%, 97% { opacity: 1; } 100% { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .hero-ball, .hero-line, .hero-flash { animation: none; } .hero-ball { transform: translateX(250px); } .hero-line { transform: translateX(300px); } }
      `}</style>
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
        <svg viewBox="0 20 640 220" role="img" aria-label="A football field with a drive moving toward the end zone" className="block w-full">
          <rect x="0" y="20" width="640" height="220" fill="#2f7d4f" />
          <rect x="0" y="20" width="50" height="220" fill="#256a42" />
          <rect x="590" y="20" width="50" height="220" fill="#2563eb" opacity="0.85" />
          {yards.map((yard, i) => (
            <g key={i}>
              <line x1={104 + i * 54} y1="20" x2={104 + i * 54} y2="240" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" />
              <text x={104 + i * 54} y="226" fill="#ffffff" fillOpacity="0.7" fontSize="14" fontWeight="700" textAnchor="middle">{yard}</text>
            </g>
          ))}
          <line x1="50" y1="20" x2="50" y2="240" stroke="#ffffff" strokeWidth="3" />
          <line x1="590" y1="20" x2="590" y2="240" stroke="#ffffff" strokeWidth="3" />
          <g className="hero-line"><line x1="60" y1="20" x2="60" y2="240" stroke="#facc15" strokeWidth="3" strokeDasharray="6 5" /></g>
          <g className="hero-ball">
            <ellipse cx="62" cy="130" rx="15" ry="9" fill="#8b4a1f" stroke="#ffffff" strokeWidth="2" />
            <line x1="55" y1="130" x2="69" y2="130" stroke="#ffffff" strokeWidth="2" />
          </g>
          <text className="hero-flash" x="320" y="78" fill="#ffffff" fontSize="34" fontWeight="800" textAnchor="middle">TOUCHDOWN</text>
        </svg>
      </div>
      <GuestNote />
    </section>
  );
}
