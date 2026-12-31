import { describe, it, expect } from 'vitest';
import { formatCrashes, type CrashBreadcrumb } from '../../apps/bs-basketball/src/lib/diagnostics/breadcrumbs';

/** A 12-line stack like the ones the error boundaries store. */
function stack(message: string): string {
  return [
    `NotFoundError: ${message}`,
    ...Array.from({ length: 11 }, (_, i) =>
      `    at fn${i} (https://bs-basketball.com/_next/static/chunks/4bd1b696-182b6b13bdad92e3.js?dpl=dpl_9XhJf3kQzL8mN2pR5tVwYb7cD1eG:1:${1000 + i * 137})`),
  ].join('\n');
}

const REMOVE_CHILD = "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.";

function crash(i: number, message: string, path: string): CrashBreadcrumb {
  return { at: `2026-12-28T1${i}:05:09.123Z`, where: 'page', path, message, stack: stack(message) };
}

describe('Hoops /diagnostics crash list', () => {
  const five = [
    crash(5, REMOVE_CHILD, '/trade'),
    crash(4, "Cannot read properties of undefined (reading 'ratings')", '/roster'),
    crash(3, 'Minified React error #418; visit https://react.dev/errors/418 for the full message', '/'),
    crash(2, "undefined is not an object (evaluating 'e.teams.find')", '/standings'),
    crash(1, 'Loading chunk 8812 failed.', '/draft'),
  ];

  it('fits 5 crashes with 12-line stacks in the feedback box and keeps every time, page and message', () => {
    const lines = formatCrashes(five, 1400);
    const text = lines.join('\n');
    expect(text.length).toBeLessThanOrEqual(1400);
    for (const c of five) {
      expect(text).toContain(c.at.replace('.123Z', 'Z'));
      expect(text).toContain(` · ${c.path}`);
      expect(text).toContain(c.message);
    }
    // Still some stack for the newest crash, with the chunk host and query stripped.
    expect(lines[1]).toMatch(/^ {3}fn0 \(4bd1b696-182b6b13bdad92e3\.js:1:1000\)$/);
    expect(text).not.toContain('https://bs-basketball.com');
    expect(text).not.toContain('dpl_');
  });

  it('collapses the same crash repeated in a row', () => {
    const lines = formatCrashes([crash(3, REMOVE_CHILD, '/trade'), crash(2, REMOVE_CHILD, '/trade'), crash(1, 'x', '/')]);
    expect(lines.filter(l => /^\d+\. /.test(l))).toHaveLength(2);
    expect(lines[0]).toContain(' · x2');
  });

  it('marks a crash on a translated page', () => {
    const [line] = formatCrashes([{ ...crash(1, REMOVE_CHILD, '/trade'), translated: true, guardHits: 3 }]);
    expect(line).toContain(' · translated');
    expect(line).toContain(' · guard 3');
  });

  it('keeps every crash line under a very small budget', () => {
    const lines = formatCrashes(five, 500);
    expect(lines.filter(l => /^\d+\. /.test(l))).toHaveLength(5);
    expect(lines.some(l => l.startsWith('   '))).toBe(false);
  });
});
