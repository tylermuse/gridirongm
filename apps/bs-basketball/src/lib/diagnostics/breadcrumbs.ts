/**
 * Crash breadcrumbs for /diagnostics (parity with BS Football's gg-* keys).
 *
 * The error boundaries write the last few crashes to localStorage so a tester
 * can open /diagnostics on the same device and paste the details into
 * #bug-reports without devtools. Holds only the error message, a trimmed stack,
 * the page path and a timestamp — no league data or personal information.
 */

import { domGuardHits, pageIsTranslated } from '@bs/core/dom-guard';

export const CRASH_KEY = 'bshoops-diag-crashes';
const MAX_CRASHES = 5;

export interface CrashBreadcrumb {
  at: string;
  where: 'page' | 'root';
  path: string;
  message: string;
  digest?: string;
  stack?: string;
  /** The browser's page translation had rewritten the page when it crashed. */
  translated?: boolean;
  /** DOM calls the guard in the root layout swallowed before this crash (see @bs/core/dom-guard). */
  guardHits?: number;
}

export function readCrashes(): CrashBreadcrumb[] {
  try {
    const raw = localStorage.getItem(CRASH_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordCrash(error: Error & { digest?: string }, where: CrashBreadcrumb['where']): void {
  try {
    const entry: CrashBreadcrumb = {
      at: new Date().toISOString(),
      where,
      path: window.location.pathname,
      message: String(error?.message ?? error).slice(0, 500),
      ...(error?.digest ? { digest: error.digest } : {}),
      ...(error?.stack ? { stack: error.stack.split('\n').slice(0, 12).join('\n') } : {}),
      ...(pageIsTranslated() ? { translated: true } : {}),
      ...(domGuardHits() > 0 ? { guardHits: domGuardHits() } : {}),
    };
    localStorage.setItem(CRASH_KEY, JSON.stringify([entry, ...readCrashes()].slice(0, MAX_CRASHES)));
  } catch {
    /* private mode / quota — diagnostics are best-effort */
  }
}

export function clearCrashes(): void {
  try { localStorage.removeItem(CRASH_KEY); } catch { /* ignore */ }
}

/** Stack frames kept per crash in the paste block. */
const REPORT_FRAMES = 3;
/** The feedback box takes 2,000 characters; the crash section gets what the header leaves. */
export const REPORT_MAX_CHARS = 2000;

/** One stack frame, shortened: no origin, no ?dpl= query, no "at " prefix. */
function shortFrame(line: string): string {
  return line
    .trim()
    .replace(/^at\s+/, '')
    .replace(/https?:\/\/[^/\s)]+/g, '')
    .replace(/\?[^:\s)]*/g, '')
    .replace(/\/_next\/static\/chunks\//g, '')
    .slice(0, 90);
}

function crashFrames(c: CrashBreadcrumb, max: number): string[] {
  if (!c.stack || max <= 0) return [];
  return c.stack
    .split('\n')
    // A stack's first line usually repeats the message.
    .filter((l, i) => i > 0 || !l.includes(c.message))
    .map(shortFrame)
    .filter(Boolean)
    .slice(0, max);
}

/**
 * The "Recent crashes" lines of the /diagnostics paste block.
 *
 * Every crash gets one line with its time, page and message, so none is lost
 * when the report is pasted into the 2,000-character feedback box (a report
 * with five full stacks used to keep only the newest crash). Identical crashes
 * in a row collapse into one line with a count. Each then gets a few shortened
 * stack frames; if the section is over `budget` characters, frames are dropped
 * from the oldest crash first, then messages are shortened.
 */
export function formatCrashes(crashes: CrashBreadcrumb[], budget = 1400): string[] {
  type Group = { c: CrashBreadcrumb; count: number };
  const groups: Group[] = [];
  for (const c of crashes) {
    const prev = groups[groups.length - 1];
    if (prev && prev.c.message === c.message && prev.c.path === c.path && prev.c.where === c.where) prev.count += 1;
    else groups.push({ c, count: 1 });
  }

  const render = (frames: number[], msgMax: number): string[] =>
    groups.flatMap(({ c, count }, i) => [
      `${i + 1}. ${c.at.replace(/\.\d+Z$/, 'Z')} · ${c.where} · ${c.path}`
        + `${count > 1 ? ` · x${count}` : ''}`
        + `${c.translated ? ' · translated' : ''}`
        + `${c.guardHits ? ` · guard ${c.guardHits}` : ''}`
        + `${c.digest ? ` · ref ${c.digest}` : ''}`
        + ` · ${c.message.length > msgMax ? `${c.message.slice(0, msgMax - 1)}…` : c.message}`,
      ...crashFrames(c, frames[i]).map(f => `   ${f}`),
    ]);

  const frames = groups.map(() => REPORT_FRAMES);
  const size = (lines: string[]) => lines.join('\n').length;
  let msgMax = 200;
  let lines = render(frames, msgMax);
  // Drop frames from the oldest crash first (the list is newest first).
  for (let i = groups.length - 1; size(lines) > budget && i >= 0; ) {
    if (frames[i] > 0) { frames[i] -= 1; lines = render(frames, msgMax); }
    else i -= 1;
  }
  while (size(lines) > budget && msgMax > 60) {
    msgMax -= 20;
    lines = render(frames, msgMax);
  }
  return lines;
}
