/**
 * Big Moments: the champion card as an image, drawn straight onto a canvas
 * (no screenshot library), then shared with the phone's share sheet or
 * downloaded on a desktop.
 */

import { pathLine, type ChampionSummary } from '@/lib/engine/championSummary';

export const SHARE_URL = 'bs-football.com';
const W = 1200;
const H = 630;

function isLight(hex: string): boolean {
  const c = hex.replace('#', '');
  if (c.length < 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 180;
}

/** Background and ink for a team: the primary colour unless it is too pale to carry white text. */
export function championPalette(s: Pick<ChampionSummary, 'primaryColor' | 'secondaryColor'>): { bg: string; ink: string; accent: string } {
  const bg = isLight(s.primaryColor) ? (isLight(s.secondaryColor) ? '#1E3A8A' : s.secondaryColor) : s.primaryColor;
  const accent = isLight(s.primaryColor) ? s.primaryColor : (s.secondaryColor.toLowerCase() === bg.toLowerCase() ? '#FFD700' : s.secondaryColor);
  return { bg, ink: '#ffffff', accent };
}

/** Original trophy art: a plain two-handled cup on a stepped base. No league marks. */
export function trophySvg(fill = '#F5C542', shade = '#C9971C'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" width="120" height="140">
<path d="M30 12h60v34c0 20-13 34-30 34S30 66 30 46z" fill="${fill}"/>
<path d="M60 12h30v34c0 20-13 34-30 34z" fill="${shade}" opacity=".35"/>
<path d="M30 20H14c0 22 8 32 20 34M90 20h16c0 22-8 32-20 34" fill="none" stroke="${fill}" stroke-width="7" stroke-linecap="round"/>
<rect x="53" y="78" width="14" height="24" fill="${shade}"/>
<rect x="38" y="100" width="44" height="12" rx="3" fill="${fill}"/>
<rect x="28" y="112" width="64" height="16" rx="4" fill="${shade}"/>
<path d="M60 26l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#fff" opacity=".85"/>
</svg>`;
}

export function trophyDataUrl(fill?: string, shade?: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trophySvg(fill, shade))}`;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Shrinks the font until the text fits the width. */
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number): void {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${FONT}`;
    px -= 2;
  } while (ctx.measureText(text).width > maxWidth && px > 16);
}

export async function renderChampionCard(s: ChampionSummary): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const { bg, ink, accent } = championPalette(s);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // A soft light from the top left and an accent bar along the bottom.
  const glow = ctx.createRadialGradient(240, 120, 20, 240, 120, 700);
  glow.addColorStop(0, 'rgba(255,255,255,0.22)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, H - 14, W, 14);

  const trophy = await loadImage(trophyDataUrl());
  if (trophy) ctx.drawImage(trophy, 70, 150, 240, 280);

  const x = 370;
  const maxW = W - x - 60;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';

  ctx.globalAlpha = 0.85;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(`${s.season} CHAMPIONS`, x, 110);
  ctx.globalAlpha = 1;

  fitText(ctx, `${s.city} ${s.name}`, 900, 76, maxW);
  ctx.fillText(`${s.city} ${s.name}`, x, 190);

  ctx.font = `700 32px ${FONT}`;
  ctx.globalAlpha = 0.9;
  ctx.fillText(`${s.record}  ·  ${s.titleLine}`, x, 240);
  ctx.globalAlpha = 1;

  let y = 305;
  for (const step of s.path) {
    ctx.font = `700 26px ${FONT}`;
    ctx.globalAlpha = 0.7;
    ctx.fillText(step.label.toUpperCase(), x, y);
    ctx.globalAlpha = 1;
    ctx.font = `800 28px ${FONT}`;
    ctx.fillText(pathLine(step), x + 280, y);
    y += 44;
  }

  if (s.mvp) {
    y += 14;
    ctx.font = `700 24px ${FONT}`;
    ctx.globalAlpha = 0.7;
    ctx.fillText('CHAMPIONSHIP MVP', x, y);
    ctx.globalAlpha = 1;
    y += 38;
    const line = `${s.mvp.position} ${s.mvp.name}${s.mvp.line ? `  ·  ${s.mvp.line}` : ''}`;
    fitText(ctx, line, 800, 30, maxW);
    ctx.fillText(line, x, y);
  }

  ctx.font = `800 26px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.globalAlpha = 0.9;
  ctx.fillText(SHARE_URL, W - 50, H - 40);
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
  return canvas;
}

export type ShareResult = 'native' | 'download' | 'cancelled' | 'failed';

/** Share sheet on a phone, a PNG download everywhere else. */
export async function shareChampionCard(s: ChampionSummary): Promise<ShareResult> {
  try {
    const canvas = await renderChampionCard(s);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return 'failed';
    const filename = `${s.abbreviation.toLowerCase()}-${s.season}-champions.png`;
    const file = new File([blob], filename, { type: 'image/png' });
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `${s.city} ${s.name}: ${s.season} champions`,
          text: `${s.city} ${s.name} are ${s.season} champions. ${SHARE_URL}`,
        });
        return 'native';
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
        // Fall through to a download.
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'download';
  } catch {
    return 'failed';
  }
}
