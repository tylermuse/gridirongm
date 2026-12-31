'use client';

import { useEffect, useState } from 'react';

/**
 * The first-visit hero loop: a muted, looping motion piece made of real screens from the game
 * (Live Coach, the transfer portal, NIL money, the recruiting board) and live 3D sim footage,
 * in the same style and timing as BS Football's. Phones get a square cut, everything else 16:9.
 * Visitors who ask for reduced motion get the poster still. A returning player never sees the
 * hero (`data-returning` hides it), so for them nothing is rendered and no video is fetched.
 * Source and render scripts: scripts/hero-video/college/.
 */
const ALT =
  'BS College Football gameplay: calling plays in Live Coach mode, the live 3D sim, the transfer portal, splitting NIL money and working the recruiting board';

export function HeroVideo() {
  const [mobile, setMobile] = useState<boolean | null>(null);  // unknown until mounted, so phones never fetch the desktop file
  const [reduced, setReduced] = useState(false);
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const root = document.documentElement;
    const sync = () => { setMobile(mq.matches); setReduced(rm.matches); setReturning(root.hasAttribute('data-returning')); };
    sync();
    mq.addEventListener('change', sync);
    rm.addEventListener('change', sync);
    const watch = new MutationObserver(sync);
    watch.observe(root, { attributes: true, attributeFilter: ['data-returning'] });
    return () => { mq.removeEventListener('change', sync); rm.removeEventListener('change', sync); watch.disconnect(); };
  }, []);

  if (mobile === null) return <div className="aspect-square w-full sm:aspect-video" />;
  if (returning) return null;

  const name = mobile ? 'hero-mobile' : 'hero-desktop';
  const [w, h] = mobile ? [900, 900] : [1600, 900];

  if (reduced) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/videos/${name}-poster.jpg`} alt={ALT} width={w} height={h} className="block h-auto w-full" />;
  }

  return (
    <video
      key={name}
      className="block h-auto w-full"
      autoPlay
      muted
      loop
      playsInline
      preload="metadata"
      poster={`/videos/${name}-poster.jpg`}
      width={w}
      height={h}
      aria-label={ALT}
    >
      <source src={`/videos/${name}.mp4`} type="video/mp4" />
    </video>
  );
}
