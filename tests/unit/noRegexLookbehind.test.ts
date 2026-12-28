/**
 * No regex lookbehind in shipped source.
 *
 * Safari before 16.4 (iOS 16.3 and older) cannot parse `(?<=` or `(?<!`. A regex literal with one is a
 * syntax error for the whole script it is bundled into, so the page dies before React mounts: a player on Safari 16.3
 * got "Invalid regular expression: invalid group specifier name" the moment the home page loaded (Dec 2026), from one
 * lookbehind in a file the home page imports. Server-only files are held to the same rule, because a shared helper is
 * one import away from the client bundle.
 *
 * Capture the character before the match instead and put it back: `/(^|\s)-(\d+)/` with `'$1negative $2'`.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const DIRS = ['src', 'apps', 'packages'];
const SKIP = new Set(['node_modules', '.next', 'dist', 'public']);
// "(?<=" or "(?<!" (a named group, "(?<name>", is fine: Safari has had those since 11.1)
const UNSUPPORTED = /\(\?<[=!]/;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('regex syntax Safari < 16.4 cannot parse', () => {
  it('no lookbehind in src, apps or packages', () => {
    const hits: string[] = [];
    for (const dir of DIRS) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
          if (UNSUPPORTED.test(line)) hits.push(`${relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
        });
      }
    }
    expect(hits, 'rewrite with a captured prefix group; see the note at the top of this test').toEqual([]);
  });
});
