/**
 * Team Spotlight show: browser lip-sync ("viseme mode", ?showLips=viseme).
 *
 * Puts generated lines on camera for free. Each host's silent idle loop plays
 * in the two-shot, and the speaking host's mouth is redrawn every frame from a
 * small set of mouth patches cut from footage of him talking
 * (public/show/lips/visemes_<host>.png, built by scripts/show-visemes.py).
 * Which patch shows is driven by the loudness of the line's own audio, so
 * nothing renders and nothing waits; the patch follows the idle loop's head
 * motion (a per-frame warp stored with the patches).
 *
 * Pure helpers here; the drawing lives in SpotlightShowPlayer.
 */
import type { Host } from './showScript';

export interface VisemeMeta {
  size: number;
  fps: number;
  /** Where a patch sits on the idle loop's first frame, in its pixels. */
  patch: { x: number; y: number; w: number; h: number };
  levels: number;
  perLevel: number;
  /** Each patch's openness, 0 (closed) to 1 (wide), in atlas order. */
  open: number[];
  /** The idle loop's head motion: per frame, the 2×3 affine taking the
   *  first frame's pixels to that frame's (row-major a b tx c d ty). */
  idle: number[][];
}

export const visemeAtlas = (h: Host) => `/show/lips/visemes_${h}.png`;
export const visemeMetaUrl = (h: Host) => `/show/lips/visemes_${h}.json`;

/** Mouth-shape samples per second of audio. */
export const ENV_RATE = 50;
/** The mouth moves a hair before the sound (reads as in sync). */
export const VISUAL_LEAD = 0.04;

/**
 * How open the mouth should be over a stretch of audio: a 0..1 value per
 * 1/ENV_RATE s, from the loudness (dB of a short RMS window) scaled between
 * the line's own quiet floor and its loud peaks, with a fast attack and a
 * slightly slower release so syllables read as distinct shapes.
 */
export function mouthEnvelope(samples: Float32Array, sampleRate: number, from = 0, to = samples.length / sampleRate): Float32Array {
  const hop = Math.max(1, Math.round(sampleRate / ENV_RATE));
  const win = Math.round(sampleRate * 0.03);
  const start = Math.max(0, Math.floor(from * sampleRate));
  const end = Math.min(samples.length, Math.ceil(to * sampleRate));
  const n = Math.max(0, Math.ceil((end - start) / hop));
  const db = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const c = start + k * hop;
    const a = Math.max(start, c - (win >> 1));
    const b = Math.min(end, c + (win >> 1));
    let sum = 0;
    for (let s = a; s < b; s++) sum += samples[s] * samples[s];
    const rms = Math.sqrt(sum / Math.max(1, b - a));
    db[k] = 20 * Math.log10(rms + 1e-6);
  }
  const sorted = Array.from(db).sort((x, y) => x - y);
  const pct = (p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : -60;
  const peak = pct(0.95);
  const floor = Math.max(pct(0.2), peak - 30);
  const out = new Float32Array(n);
  let v = 0;
  for (let k = 0; k < n; k++) {
    const target = peak > floor ? Math.min(1, Math.max(0, (db[k] - floor - 3) / (peak - floor - 3))) : 0;
    v += (target - v) * (target > v ? 0.75 : 0.45);
    out[k] = v;
  }
  return out;
}

/** Openness at time t (seconds into the envelope), with the visual lead. */
export function opennessAt(env: Float32Array, t: number): number {
  const k = Math.floor((t + VISUAL_LEAD) * ENV_RATE);
  return k >= 0 && k < env.length ? env[k] : 0;
}

/** Below this the speaker's own (closed) idle mouth shows: no patch. */
export const CLOSED = 0.08;

/**
 * The patch for an openness: the nearest by openness, alternating between
 * the near-equal variants on each new syllable (`syllable` counts openings)
 * so a run of similar sounds doesn't freeze on one picture. -1 = no patch.
 */
export function patchFor(meta: Pick<VisemeMeta, 'open'>, openness: number, syllable: number): number {
  if (openness < CLOSED) return -1;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < meta.open.length; i++) {
    const d = Math.abs(meta.open[i] - openness);
    if (d < bestD - 1e-6) { best = i; bestD = d; }
  }
  const near = meta.open.map((o, i) => [o, i] as const).filter(([o]) => Math.abs(o - openness) <= bestD + 0.06).map(([, i]) => i);
  return near.length > 1 ? near[syllable % near.length] : best;
}

/** The idle loop's warp for its current playhead. */
export function idleWarp(meta: Pick<VisemeMeta, 'idle' | 'fps'>, time: number): number[] {
  if (!meta.idle.length) return [1, 0, 0, 0, 1, 0];
  const f = Math.floor(time * meta.fps) % meta.idle.length;
  return meta.idle[Math.max(0, f)];
}

/** Whether viseme mode is on for this page view (URL switch, then remembered
 *  for the tab so a reload keeps it). Browser only. */
export function visemeModeOn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location.search).get('showLips');
    if (q === 'viseme') sessionStorage.setItem('showLips', 'viseme');
    else if (q === 'off') sessionStorage.removeItem('showLips');
    return sessionStorage.getItem('showLips') === 'viseme';
  } catch {
    return new URLSearchParams(window.location.search).get('showLips') === 'viseme';
  }
}
