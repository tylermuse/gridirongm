import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  DYNAMIC_SHELL_SECTIONS,
  SHELL_ID_PLACEHOLDER,
  STATIC_SHELL_ROUTES,
  fillShellId,
  matchShell,
  shellPathsToWarm,
} from '@/lib/offline/shellRoutes';

const APP_DIR = path.resolve(__dirname, '../../src/app');

describe('offline shell routes', () => {
  it('every static shell route has a page', () => {
    for (const route of STATIC_SHELL_ROUTES) {
      expect(existsSync(path.join(APP_DIR, route, 'page.tsx')), route).toBe(true);
    }
  });

  it('every dynamic shell section has an [id] page', () => {
    for (const section of DYNAMIC_SHELL_SECTIONS) {
      expect(existsSync(path.join(APP_DIR, section, '[id]', 'page.tsx')), section).toBe(true);
    }
  });

  it('warms one path per screen', () => {
    const paths = shellPathsToWarm();
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toHaveLength(STATIC_SHELL_ROUTES.length + DYNAMIC_SHELL_SECTIONS.length);
    expect(paths).toContain(`/player/${SHELL_ID_PLACEHOLDER}`);
  });

  it('matches static screens, with or without a trailing slash', () => {
    expect(matchShell('/')).toEqual({ cachePath: '/' });
    expect(matchShell('/roster')).toEqual({ cachePath: '/roster' });
    expect(matchShell('/roster/')).toEqual({ cachePath: '/roster' });
  });

  it('matches id screens to the placeholder shell', () => {
    expect(matchShell('/player/abc-123_X')).toEqual({
      cachePath: `/player/${SHELL_ID_PLACEHOLDER}`,
      id: 'abc-123_X',
    });
    expect(matchShell('/game/42')?.cachePath).toBe(`/game/${SHELL_ID_PLACEHOLDER}`);
  });

  it('leaves everything outside the game online-only', () => {
    for (const p of ['/pricing', '/login', '/blog', '/blog/some-post', '/rosters/2026', '/admin/analytics',
      '/api/spotlight', '/gm/abc', '/player', '/player/a/b', '/mock-draft/play', '/trade-machine']) {
      expect(matchShell(p), p).toBeNull();
    }
  });

  it('refuses ids that are not plain text', () => {
    for (const id of ['<script>', 'a%22b', 'a"b', "a'b", 'a b', 'a.b', '', 'x'.repeat(81)]) {
      expect(matchShell(`/player/${id}`), id).toBeNull();
    }
    expect(() => fillShellId('x', '"><script>')).toThrow();
  });

  it('puts the real id everywhere the placeholder was', () => {
    const html = `<a href="/player/${SHELL_ID_PLACEHOLDER}">x</a>["id","${SHELL_ID_PLACEHOLDER}","d"]`;
    expect(fillShellId(html, 'p9')).toBe('<a href="/player/p9">x</a>["id","p9","d"]');
  });
});
