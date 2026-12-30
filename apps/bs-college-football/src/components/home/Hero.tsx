import Link from 'next/link';
import { APP_DESCRIPTION, APP_TAGLINE } from '@/lib/config';

/**
 * The front page's hero: the pitch, and a field with a drive playing out on it.
 * The animation is CSS only and stops for people who ask for reduced motion.
 */
export function Hero() {
  const yards = [10, 20, 30, 40, 50, 40, 30, 20, 10];
  return (
    <section className="hero overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <style>{`
        .hero-ball { animation: hero-drive 9s ease-in-out infinite; }
        .hero-line { animation: hero-chain 9s ease-in-out infinite; }
        .hero-flash { animation: hero-score 9s linear infinite; opacity: 0; }
        @keyframes hero-drive { 0% { transform: translateX(0); } 14% { transform: translateX(90px); } 22% { transform: translateX(90px); } 40% { transform: translateX(250px); } 48% { transform: translateX(250px); } 62% { transform: translateX(330px); } 70% { transform: translateX(330px); } 88%, 100% { transform: translateX(520px); } }
        @keyframes hero-chain { 0%, 21% { transform: translateX(100px); } 22%, 47% { transform: translateX(200px); } 48%, 69% { transform: translateX(300px); } 70%, 100% { transform: translateX(400px); } }
        @keyframes hero-score { 0%, 86% { opacity: 0; } 90%, 97% { opacity: 1; } 100% { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .hero-ball, .hero-line, .hero-flash { animation: none; } .hero-ball { transform: translateX(250px); } .hero-line { transform: translateX(300px); } }
      `}</style>
      <div className="grid items-center gap-6 p-6 sm:p-8 md:grid-cols-2">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{APP_TAGLINE}</h1>
          <p className="mt-3 max-w-xl text-[var(--text-sec)]">{APP_DESCRIPTION}</p>
          <ul className="mt-4 space-y-1.5 text-sm">
            <li><b>138 real programs</b> with their 2026 rosters and conferences.</li>
            <li><b>Recruit, work the portal, spend NIL</b> and keep your job.</li>
            <li><b>Send your players to the pros:</b> every season ends with a draft class for BS Football.</li>
          </ul>
          <div className="mt-5 flex flex-wrap gap-3 text-sm font-semibold">
            <a href="#pick" className="rounded-lg px-4 py-2 text-white" style={{ background: 'var(--accent)' }}>Pick your program</a>
            <Link href="/programs" className="rounded-lg border px-4 py-2 hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Browse all 138</Link>
          </div>
        </div>
        <svg viewBox="0 0 640 260" role="img" aria-label="A football field with a drive moving toward the end zone" className="w-full">
          <rect x="0" y="20" width="640" height="220" rx="12" fill="#2f7d4f" />
          <rect x="0" y="20" width="50" height="220" rx="12" fill="#256a42" />
          <rect x="590" y="20" width="50" height="220" rx="12" fill="var(--accent)" opacity="0.85" />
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
    </section>
  );
}
