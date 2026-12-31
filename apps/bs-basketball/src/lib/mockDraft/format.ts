/** Small text helpers shared by the mock draft pages and the simulator. Pure, relative imports only. */

import type { Prospect } from './engine';
import type { OwnedPick } from './picks2027';

/** "6-8" as 6'8". */
export function heightText(h: string): string {
  const [feet, inches] = h.split('-');
  return `${feet}'${inches}"`;
}

export function posText(p: Pick<Prospect, 'pos' | 'pos2'>): string {
  return p.pos2 ? `${p.pos}/${p.pos2}` : p.pos;
}

/** "Freshman", or "Pro" for a player in a professional league. */
export function classText(p: Pick<Prospect, 'classYear'>): string {
  return p.classYear ?? 'Pro';
}

/** "6'8", 230 lb" (weight left out when there is no listing). */
export function sizeText(p: Pick<Prospect, 'height' | 'weight'>): string {
  return p.weight ? `${heightText(p.height)}, ${p.weight} lb` : heightText(p.height);
}

/** One line under a prospect's name: "SF/PF · Kansas · Freshman · 6'8", 230 lb · age 19.2". */
export function prospectLine(p: Prospect): string {
  return [posText(p), p.team, classText(p), sizeText(p), p.age != null ? `age ${p.age.toFixed(1)}` : null].filter(Boolean).join(' · ');
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** A lottery chance in percent: "9.7%", "<0.1%", "0%". */
export function oddsText(v: number): string {
  if (v <= 0) return '0%';
  if (v < 0.1) return '<0.1%';
  if (v >= 99.95) return '100%';
  return `${v.toFixed(1)}%`;
}

/** "Round 1, pick 3" style label for a pick in the draft. */
export function pickLabel(p: Pick<OwnedPick, 'pick' | 'round'>): string {
  return `No. ${p.pick} (round ${p.round})`;
}

/** Text colour that stays readable on a team colour. */
export function textOn(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return '#fff';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#fff';
}

/** "A, B and C". */
export function listText(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
