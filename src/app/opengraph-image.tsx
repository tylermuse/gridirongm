import { ImageResponse } from 'next/og';
import { SHARE_IMAGE_ALT } from '@/lib/content/shareImage';

/**
 * The picture a shared link to the site gets (the mock-draft pages draw their
 * own, see api/og/mock). Text only: no team logos, no player likenesses.
 *
 * Drawn once at build time, in the site's light theme and its display face
 * (Barlow Condensed, the same Google font the root layout loads). If the font
 * can't be fetched the card falls back to next/og's bundled sans at smaller
 * sizes, so a build never fails or ships a broken image over a font.
 *
 * This file only fills the root layout's `openGraph`. A page that sets its own
 * `openGraph` must pass the image back in: see src/lib/content/shareImage.ts.
 */

export const alt = SHARE_IMAGE_ALT;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// The light-theme tokens from globals.css.
const BG = '#f0f4f8';
const TEXT = '#1a2332';
const TEXT_SEC = '#5a6a7e';
const BORDER = '#d1d9e6';
const BLUE = '#2563eb';

const DISPLAY = 'Barlow Condensed';
type DisplayFont = { name: string; data: ArrayBuffer; weight: 700 | 800; style: 'normal' };

/** Barlow Condensed 700 and 800 as TTF (Satori can't read woff2), or undefined if Google Fonts doesn't answer. */
async function loadDisplayFonts(): Promise<DisplayFont[] | undefined> {
  try {
    const get = (url: string) => fetch(url, { cache: 'force-cache', signal: AbortSignal.timeout(5000) });
    // A non-browser client is served TrueType sources.
    const css = await (await get('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800')).text();
    const faces = [...css.matchAll(/font-weight: (700|800);[^}]*?src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('truetype'\)/g)];
    if (faces.length !== 2) return undefined;
    return await Promise.all(
      faces.map(async ([, weight, url]) => {
        const res = await get(url);
        if (!res.ok) throw new Error(`font ${weight}: ${res.status}`);
        return { name: DISPLAY, data: await res.arrayBuffer(), weight: Number(weight) as 700 | 800, style: 'normal' as const };
      }),
    );
  } catch {
    return undefined;
  }
}

export default async function OpengraphImage() {
  const fonts = await loadDisplayFonts();
  // The bundled fallback is a much wider face, so it gets smaller type.
  const type = fonts
    ? { kicker: 38, wordmark: 216, pitch: 64, footer: 32 }
    : { kicker: 28, wordmark: 136, pitch: 44, footer: 24 };

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '60px 72px 52px 88px',
          backgroundColor: BG,
          color: TEXT,
          fontFamily: fonts ? DISPLAY : 'sans-serif',
          fontWeight: 700,
        }}
      >
        {/* Accent rail */}
        <div style={{ position: 'absolute', top: 0, left: 0, width: 20, height: 630, backgroundColor: BLUE }} />

        <div style={{ display: 'flex', fontSize: type.kicker, letterSpacing: 6, textTransform: 'uppercase', color: BLUE }}>
          You’re the GM. Build a dynasty.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: type.wordmark, fontWeight: 800, lineHeight: 0.9, letterSpacing: -2 }}>
            <span style={{ color: BLUE, marginRight: type.wordmark * 0.2 }}>BS</span>
            <span>FOOTBALL</span>
          </div>
          <div style={{ display: 'flex', fontSize: type.pitch, marginTop: 28, lineHeight: 1.1 }}>
            Free football GM simulator in your browser
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 22,
            borderTop: `3px solid ${BORDER}`,
            fontSize: type.footer,
            color: TEXT_SEC,
          }}
        >
          <div style={{ display: 'flex' }}>Draft · Scout · Trade · Manage the salary cap</div>
          <div style={{ display: 'flex' }}>Not affiliated with the NFL</div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
