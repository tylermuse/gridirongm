import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { seoPages } from '@/../apps/bs-basketball/src/lib/content/pages';
import { blogPosts } from '@/../apps/bs-basketball/src/lib/content/posts';
import oddsSnapshot from '@/../apps/bs-basketball/src/lib/data/predictions/nba-latest.json';

/**
 * BS Hoops SEO pages: every internal link on a landing page must lead to a
 * page that exists, and the per-team odds pages (/predictions/[team]) must use
 * the slugs the roster and trade-machine team pages use, since the sitemap
 * lists them from the roster file while the pages are built from the odds.
 */

const oddsSlugs = (oddsSnapshot as { teams: { slug: string }[] }).teams.map(t => t.slug);

/** Routes with a page.tsx of their own that landing pages may link to. */
const STATIC_ROUTES = new Set([
  '/', '/about', '/pricing', '/blog', '/predictions', '/trade-machine', '/player-tiers',
  '/rosters', '/rosters/2026', '/rosters/2026/players',
]);

function resolves(href: string): boolean {
  const clean = href.split(/[?#]/)[0];
  if (STATIC_ROUTES.has(clean)) return true;
  const parts = clean.split('/').filter(Boolean);
  // /rosters/2026/[team] shares the team slugs.
  if (parts.length === 3 && parts[0] === 'rosters' && parts[1] === '2026') return oddsSlugs.includes(parts[2]);
  if (parts.length !== 2) return false;
  const [section, slug] = parts;
  if (section === 'blog') return blogPosts.some(p => p.slug === slug);
  if (section === 'predictions' || section === 'trade-machine') return oddsSlugs.includes(slug);
  return seoPages.some(p => p.section === section && p.slug === slug);
}

describe('BS Hoops landing pages', () => {
  it('has one page per section and slug', () => {
    const keys = seoPages.map(p => `${p.section}/${p.slug}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('links only to pages that exist', () => {
    const broken: string[] = [];
    for (const page of seoPages) {
      const inline = [...page.content.matchAll(/href="(\/[^"]*)"/g)].map(m => m[1]);
      for (const href of [...page.internalLinks.map(l => l.href), ...inline]) {
        if (!resolves(href)) broken.push(`${page.section}/${page.slug} -> ${href}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('gives every FAQ-schema page a FAQ section the extractor can read', () => {
    for (const page of seoPages.filter(p => p.schema === 'FAQ')) {
      const faq = page.content.split(/<h2>Frequently Asked Questions<\/h2>/i)[1] ?? '';
      const questions = faq.match(/<h3>[^<]+<\/h3>\s*<p>/g) ?? [];
      expect(questions.length, `${page.section}/${page.slug}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('links blog posts only to pages that exist', () => {
    const broken: string[] = [];
    for (const post of blogPosts) {
      for (const m of post.content.matchAll(/href="(\/[^"]*)"/g)) {
        if (!resolves(m[1])) broken.push(`blog/${post.slug} -> ${m[1]}`);
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('BS Hoops /predictions/[team]', () => {
  it('uses the 30 lower-case abbreviations the roster and trade-machine pages use', () => {
    const rosterFile = path.resolve(__dirname, '../../apps/bs-basketball/public/rosters/BBGM_NBA_Roster_2026_Updated.json');
    const roster = JSON.parse(fs.readFileSync(rosterFile, 'utf8')) as { teams: { abbrev?: string; disabled?: boolean }[] };
    // The file also carries inactive expansion teams; the pages skip them (rosters2026.ts).
    const rosterSlugs = roster.teams.filter(t => !t.disabled && t.abbrev).map(t => t.abbrev!.toLowerCase()).sort();
    expect(new Set(oddsSlugs).size).toBe(30);
    expect([...oddsSlugs].sort()).toEqual(rosterSlugs);
  });
});
