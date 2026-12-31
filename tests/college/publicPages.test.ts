/**
 * Public pages (step 22): program pages, the blog, the sitemap and the rule
 * that the site stays out of search until launch.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import robots from '@/../apps/bs-college-football/src/app/robots';
import sitemap from '@/../apps/bs-college-football/src/app/sitemap';
import { OPEN_TO_SEARCH } from '@/../apps/bs-college-football/src/lib/config';
import { INDEXNOW_KEY, recentlyChangedUrls } from '@/../apps/bs-college-football/src/lib/content/indexNow';
import { COMPANY_PATHS, extractFaq, getPageBySlug, seoPages } from '@/../apps/bs-college-football/src/lib/content/pages';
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

/** Every address on this site that a public page can link to. */
const PUBLIC_PATHS = new Set<string>([
  '/', '/programs', '/blog', '/login', ...COMPANY_PATHS,
  ...PROGRAMS.map(p => `/programs/${p.id}`),
  ...POSTS.map(p => `/blog/${p.slug}`),
  ...seoPages.map(p => `/${p.section}/${p.slug}`),
]);
const resolves = (href: string) => /^(https?:|mailto:)/.test(href) || PUBLIC_PATHS.has(href.split(/[?#]/)[0] || '/');

describe('landing pages', () => {
  it('every page is complete, unique and has a description a search result can show', () => {
    expect(seoPages.length).toBeGreaterThanOrEqual(12);
    expect(new Set(seoPages.map(p => `${p.section}/${p.slug}`)).size).toBe(seoPages.length);
    for (const section of ['vs', 'alternatives', 'best', 'for', 'glossary'] as const) expect(seoPages.some(p => p.section === section)).toBe(true);
    for (const page of seoPages) {
      expect(page.slug).toMatch(/^[a-z0-9-]+$/);
      expect(getPageBySlug(page.section, page.slug)).toBe(page);
      expect(page.seoTitle.length).toBeGreaterThan(20);
      // Short enough that a search result shows all of it.
      expect(page.seoTitle.length, page.slug).toBeLessThanOrEqual(65);
      expect(page.metaDescription.length, page.slug).toBeGreaterThanOrEqual(110);
      expect(page.metaDescription.length, page.slug).toBeLessThanOrEqual(160);
      expect(page.content.replace(/<[^>]+>/g, ' ').split(/\s+/).length).toBeGreaterThan(300);
      // The page's one h1 is its title; the body starts at h2.
      expect(page.content).not.toMatch(/<h1/);
    }
    expect(getPageBySlug('vs', 'nope')).toBeUndefined();
  });

  it('a page marked FAQ has questions the renderer can turn into structured data', () => {
    for (const page of seoPages.filter(p => p.schema === 'FAQ')) {
      const faq = extractFaq(page.content);
      expect(faq.length, `${page.section}/${page.slug}`).toBeGreaterThanOrEqual(3);
      for (const { q, a } of faq) {
        expect(q).toMatch(/\?$/);
        expect(a.length).toBeGreaterThan(15);
        expect(`${q}${a}`).not.toMatch(/[<>]/);
      }
    }
  });

  it('every link on a landing page, in the footer and on the front page goes somewhere real', () => {
    for (const page of seoPages) {
      for (const link of page.internalLinks) expect(resolves(link.href), `${page.slug} -> ${link.href}`).toBe(true);
      for (const [, href] of page.content.matchAll(/href="([^"]+)"/g)) expect(resolves(href), `${page.slug} -> ${href}`).toBe(true);
    }
    for (const file of ['components/shell/SiteFooter.tsx', 'components/home/HomeIntro.tsx', 'app/about/page.tsx', 'app/contact/page.tsx', 'app/programs/[id]/page.tsx']) {
      for (const [, href] of read(file).matchAll(/href(?:=|: )["']([^"'{]+)["']/g)) expect(resolves(href), `${file} -> ${href}`).toBe(true);
    }
  });

  it('never names a real player', () => {
    const text = seoPages.map(p => p.content).join(' ');
    const rows = Object.values((rosterJson as unknown as { programs: Record<string, string[][]> }).programs).flat();
    // Only names of two full words; a single common word could match by accident.
    for (const row of rows) if (row[0].length > 2 && row[1].length > 2) expect(text.includes(`${row[0]} ${row[1]}`), `${row[0]} ${row[1]}`).toBe(false);
  });
});

describe('search', () => {
  it('the sitemap lists the public pages and nothing inside a league', () => {
    const urls = sitemap().map(entry => entry.url);
    expect(urls).toHaveLength(1 + 1 + PROGRAMS.length + 1 + POSTS.length + seoPages.length + COMPANY_PATHS.length);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.some(u => u.endsWith('/programs/bois'))).toBe(true);
    expect(urls.some(u => u.endsWith('/blog/how-recruiting-works'))).toBe(true);
    expect(urls.some(u => u.endsWith('/vs/ea-sports-college-football'))).toBe(true);
    expect(urls.some(u => u.endsWith('/about'))).toBe(true);
    expect(urls.some(u => /\/league|\/login|\/api/.test(u))).toBe(false);
  });

  it('the site is still closed to search: one switch, and it is off (Gate D)', () => {
    expect(OPEN_TO_SEARCH).toBe(false);
    expect(robots().rules).toEqual([{ userAgent: '*', disallow: '/' }]);
    // The layout sends noindex whenever the switch is off, and nothing else in the app sets robots.
    expect(read('app/layout.tsx')).toMatch(/robots:\s*OPEN_TO_SEARCH\s*\?\s*undefined\s*:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
    for (const file of ['app/page.tsx', 'app/programs/page.tsx', 'app/programs/[id]/page.tsx', 'app/blog/page.tsx', 'app/blog/[slug]/page.tsx', 'components/content/SeoLanding.tsx', 'app/about/page.tsx']) {
      expect(read(file)).not.toMatch(/robots/);
    }
    // The daily IndexNow ping checks the same switch before it sends anything.
    expect(read('app/api/indexnow/route.ts')).toMatch(/if \(!OPEN_TO_SEARCH\) return/);
  });

  it('a page that sets its own share text keeps the share picture', () => {
    // Next replaces the layout's whole `openGraph` object when a page sets one, picture included,
    // so a link to that page would post with no card. Each such page passes SHARE_IMAGE back in.
    for (const file of ['app/programs/[id]/page.tsx', 'app/blog/[slug]/page.tsx', 'components/content/SeoLanding.tsx']) {
      const lines = read(file).split('\n').filter(l => /^\s*(openGraph|twitter):/.test(l));
      expect(lines.length, file).toBe(2);
      for (const line of lines) expect(line, file).toContain('images: [SHARE_IMAGE]');
    }
  });

  it('the layout sets no share title or address, so a page without its own is not given the front page\'s', () => {
    // Pages with no `openGraph` of their own (/programs, /blog, the company pages) inherit the layout's object whole.
    // Left without a title, Next fills it from each page's own title and description.
    const shared = read('app/layout.tsx').split('\n').filter(l => /^\s*(openGraph|twitter):/.test(l));
    expect(shared).toHaveLength(2);
    for (const line of shared) expect(line).not.toMatch(/title:|description:|url:/);
  });

  it('IndexNow: the key file matches the key, and the ping covers new guides and the monthly pages', () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-f0-9]{32}$/);
    expect(readFileSync(join(APP, '../public', `${INDEXNOW_KEY}.txt`), 'utf8')).toBe(INDEXNOW_KEY);
    const newest = [...POSTS].sort((a, b) => b.date.localeCompare(a.date))[0];
    const dayAfter = new Date(new Date(`${newest.date.slice(0, 10)}T12:00:00Z`).getTime() + 86_400_000);
    expect(recentlyChangedUrls(dayAfter).some(u => u.endsWith(`/blog/${newest.slug}`))).toBe(true);
    const first = recentlyChangedUrls(new Date('2031-03-01T15:00:00Z'));
    expect(first).toHaveLength(2 + seoPages.length);
    expect(recentlyChangedUrls(new Date('2031-03-02T15:00:00Z'))).toEqual([]);
  });
});
