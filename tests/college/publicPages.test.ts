/**
 * Public pages (step 22): program pages, the blog, the sitemap and the rule
 * that the site stays out of search until launch.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import robots from '@/../apps/bs-college-football/src/app/robots';
import sitemap from '@/../apps/bs-college-football/src/app/sitemap';
import { POSTS, postBySlug } from '@/../apps/bs-college-football/src/lib/content/posts';
import { money, programPage } from '@/../apps/bs-college-football/src/lib/content/programPages';
import { PROGRAMS } from '@/../apps/bs-college-football/src/lib/data/programs';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';

const APP = join(__dirname, '../../apps/bs-college-football/src');
const read = (path: string) => readFileSync(join(APP, path), 'utf8');

describe('program pages', () => {
  it('every program has a page with a believable job description', () => {
    for (const p of PROGRAMS) {
      const page = programPage(p.id)!;
      expect(page.program).toBe(p);
      expect(page.prestigeRank).toBeGreaterThanOrEqual(1);
      expect(page.prestigeRank).toBeLessThanOrEqual(PROGRAMS.length);
      expect(page.expects).toBeGreaterThanOrEqual(2);
      expect(page.expects).toBeLessThanOrEqual(11);
      expect(page.nil).toBeGreaterThanOrEqual(1000);
      expect(page.rosterSize).toBeGreaterThanOrEqual(85);
      expect(page.byPosition.reduce((sum, [, n]) => sum + n, 0)).toBe(page.rosterSize);
      expect(page.conferenceMates.every(m => m.conference === p.conference && m.id !== p.id)).toBe(true);
      expect(page.blueChips).toBeLessThanOrEqual(page.rosterSize);
    }
    expect(programPage('nope')).toBeUndefined();
  });

  it('ranks prestige, and rivals point at each other', () => {
    const ranks = PROGRAMS.map(p => programPage(p.id)!.prestigeRank).sort((a, b) => a - b);
    expect(ranks).toEqual(PROGRAMS.map((_, i) => i + 1));
    const mich = programPage('mich')!, osu = programPage('osu')!;
    expect(mich.rivals.map(r => r.id)).toContain('osu');
    expect(osu.rivals.map(r => r.id)).toContain('mich');
    expect(osu.expects).toBeGreaterThan(programPage('bois')!.expects - 1);
    expect(money(13500)).toBe('$13.5M');
    expect(money(2000)).toBe('$2M');
    expect(money(950)).toBe('$950K');
  });

  it('gives counts from the real roster and never a player\'s name', () => {
    const page = programPage('osu')!;
    const text = JSON.stringify(page);
    const rows = (rosterJson as unknown as { programs: Record<string, string[][]> }).programs.osu;
    expect(rows.length).toBe(page.rosterSize);
    // Full names never appear together in what the page is built from.
    for (const row of rows) expect(text).not.toContain(`${row[0]} ${row[1]}`);
    // And the page component reads the roster only through that summary.
    const source = read('app/programs/[id]/page.tsx');
    expect(source).not.toMatch(/roster\.json/);
    expect(source).toContain('Player ratings are made by the game, not taken from real life.');
  });
});

describe('the blog', () => {
  it('posts are complete and findable by slug', () => {
    expect(POSTS.length).toBeGreaterThanOrEqual(2);
    expect(new Set(POSTS.map(p => p.slug)).size).toBe(POSTS.length);
    for (const post of POSTS) {
      expect(post.slug).toMatch(/^[a-z0-9-]+$/);
      expect(postBySlug(post.slug)).toBe(post);
      expect(post.description.length).toBeGreaterThan(30);
      expect(Number.isNaN(Date.parse(post.date))).toBe(false);
      expect(post.sections.length).toBeGreaterThanOrEqual(2);
      for (const section of post.sections) for (const text of section.paragraphs) expect(text.length).toBeGreaterThan(60);
    }
    expect(postBySlug('nope')).toBeUndefined();
  });
});

describe('search', () => {
  it('the sitemap lists the public pages and nothing inside a league', () => {
    const urls = sitemap().map(entry => entry.url);
    expect(urls).toHaveLength(1 + 1 + PROGRAMS.length + 1 + POSTS.length);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.some(u => u.endsWith('/programs/bois'))).toBe(true);
    expect(urls.some(u => u.endsWith('/blog/how-recruiting-works'))).toBe(true);
    expect(urls.some(u => /\/league|\/login|\/api/.test(u))).toBe(false);
  });

  it('the site is still closed to search: robots disallows everything and the layout sends noindex', () => {
    expect(robots().rules).toEqual([{ userAgent: '*', disallow: '/' }]);
    expect(read('app/layout.tsx')).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
    // No public page overrides it.
    for (const file of ['app/page.tsx', 'app/programs/page.tsx', 'app/programs/[id]/page.tsx', 'app/blog/page.tsx', 'app/blog/[slug]/page.tsx']) expect(read(file)).not.toMatch(/robots/);
  });
});
