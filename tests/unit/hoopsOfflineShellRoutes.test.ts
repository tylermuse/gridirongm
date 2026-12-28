import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  DYNAMIC_SHELL_PATTERNS,
  SHELL_ID_PLACEHOLDER,
  STATIC_SHELL_ROUTES,
  fillShellId,
  matchShell,
  shellPathsToWarm,
} from '../../apps/bs-basketball/src/lib/offline/shellRoutes';

const APP_DIR = path.resolve(__dirname, '../../apps/bs-basketball/src/app');

describe('BS Hoops offline shell routes', () => {
  it('every static shell route has a page', () => {
    for (const route of STATIC_SHELL_ROUTES) {
      expect(existsSync(path.join(APP_DIR, route, 'page.tsx')), route).toBe(true);
    }
  });

  it('every dynamic shell pattern has a page', () => {
    for (const pattern of DYNAMIC_SHELL_PATTERNS) {
      const [, section, , ...rest] = pattern.split('/');
      const dir = path.join(APP_DIR, section, `[${section}Id]`, ...rest);
      expect(existsSync(path.join(dir, 'page.tsx')), pattern).toBe(true);
    }
  });

  it('warms one path per screen', () => {
    const paths = shellPathsToWarm();
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain(`/team/${SHELL_ID_PLACEHOLDER}/lineup`);
  });

  it('matches static and id screens', () => {
    expect(matchShell('/roster/')).toEqual({ cachePath: '/roster' });
    expect(matchShell('/player/p_12')).toEqual({ cachePath: `/player/${SHELL_ID_PLACEHOLDER}`, id: 'p_12' });
    expect(matchShell('/player/p_12/history')).toEqual({
      cachePath: `/player/${SHELL_ID_PLACEHOLDER}/history`,
      id: 'p_12',
    });
    expect(matchShell('/team/BOS/lineup')?.id).toBe('BOS');
  });

  it('leaves everything outside the game online-only', () => {
    for (const p of ['/pricing', '/login', '/blog/x', '/rosters/2026', '/gm/abc', '/show', '/gm-rankings',
      '/trade-machine/play', '/player', '/player/a/b', '/team/BOS/other', '/api/spotlight']) {
      expect(matchShell(p), p).toBeNull();
    }
  });

  it('refuses ids that are not plain text', () => {
    for (const id of ['<script>', 'a%22b', 'a"b', 'a b', 'a.b', 'x'.repeat(81)]) {
      expect(matchShell(`/player/${id}`), id).toBeNull();
    }
    expect(() => fillShellId('x', '"><script>')).toThrow();
  });
});
