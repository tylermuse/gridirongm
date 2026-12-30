import { ImageResponse } from 'next/og';
import { APP_NAME, APP_TAGLINE } from '@/lib/config';

/**
 * The picture every shared link to the site gets. Drawn on the server by
 * next/og from shapes and text only, so it never waits on a font or an image.
 */

export const alt = `${APP_NAME}: ${APP_TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const NAVY = '#0f172a';
const BLUE = '#2563eb';
const LEATHER = '#8b4a1f';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 72,
          color: '#ffffff',
          backgroundColor: NAVY,
          backgroundImage: `linear-gradient(135deg, ${NAVY} 0%, ${BLUE} 100%)`,
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 170,
              height: 104,
              borderRadius: '50%',
              backgroundColor: LEATHER,
              border: '6px solid rgba(255,255,255,0.9)',
            }}
          >
            <div style={{ display: 'flex', width: 84, height: 8, backgroundColor: '#ffffff', borderRadius: 4 }} />
          </div>
          <div style={{ display: 'flex', fontSize: 30, letterSpacing: 8, textTransform: 'uppercase', color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>
            College football GM simulator
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 112, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>
            {APP_NAME.toUpperCase()}
          </div>
          <div style={{ display: 'flex', fontSize: 44, marginTop: 20, color: 'rgba(255,255,255,0.88)' }}>
            {APP_TAGLINE}. Free in your browser.
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 26, color: 'rgba(255,255,255,0.6)' }}>
          <div style={{ display: 'flex' }}>138 programs · recruiting · transfer portal · NIL</div>
          <div style={{ display: 'flex' }}>not affiliated with the NCAA or any school</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
