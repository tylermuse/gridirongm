import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

/**
 * BS Football link previews: every page must post with a picture.
 *
 * Next replaces the root layout's whole `openGraph` (and `twitter`) object when
 * a page sets its own, and app/opengraph-image.tsx only fills the root's. So a
 * page-level object with no `images` silently drops the picture. This reads the
 * source for every such object and fails on one without `images`.
 */

const SRC = path.resolve(__dirname, '../../src');

/** The root layout's objects carry no `images`: the opengraph-image file fills them. */
const ROOT_LAYOUT = 'app/layout.tsx';

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

interface MetaObject {
  file: string;
  key: 'openGraph' | 'twitter';
  line: number;
  /** The object literal's text, braces included; empty if the value is not written inline. */
  body: string;
}

/** Every `openGraph: …` and `twitter: { … }` in a file, with the object literal that follows. */
function metaObjects(file: string, text: string): MetaObject[] {
  const found: MetaObject[] = [];
  for (const m of text.matchAll(/\b(openGraph|twitter)\s*:\s*(\{)?/g)) {
    const key = m[1] as MetaObject['key'];
    const line = text.slice(0, m.index).split('\n').length;
    if (!m[2]) {
      // `twitter: 'https://…'` is some other object's key; `openGraph: someVariable` can't be checked.
      if (key === 'openGraph') found.push({ file, key, line, body: '' });
      continue;
    }
    const start = m.index + m[0].length - 1;
    let depth = 0;
    let end = start;
    for (; end < text.length; end++) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}' && --depth === 0) break;
    }
    const body = text.slice(start, end + 1);
    // A `twitter` object with no `card` is not link-preview metadata.
    if (key === 'twitter' && !/\bcard\s*:/.test(body)) continue;
    found.push({ file, key, line, body });
  }
  return found;
}

const all = sourceFiles(SRC).flatMap(full => metaObjects(path.relative(SRC, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8')));
const where = (o: MetaObject) => `src/${o.file}:${o.line} ${o.key}`;

describe('BS Football share image', () => {
  it('finds the metadata objects it is meant to check', () => {
    // If this drops, the scan above stopped matching and the checks below prove nothing.
    expect(all.filter(o => o.key === 'openGraph').length).toBeGreaterThanOrEqual(20);
    expect(all.filter(o => o.key === 'twitter').length).toBeGreaterThanOrEqual(8);
  });

  it('every page-level openGraph and twitter object passes images', () => {
    const missing = all
      .filter(o => o.file !== ROOT_LAYOUT)
      .filter(o => !/\bimages\s*[:,}]/.test(o.body))
      .map(where);
    expect(missing, 'add `images: [SHARE_IMAGE]` (src/lib/content/shareImage.ts), written inline').toEqual([]);
  });

  it('every twitter card is the large one, since the picture is wide', () => {
    // A plain `summary` card crops the 1200x630 picture to a square.
    const small = all.filter(o => o.key === 'twitter' && !o.body.includes("card: 'summary_large_image'")).map(where);
    expect(small).toEqual([]);
  });

  it('the root layout sets the defaults the image file fills in', () => {
    const layout = fs.readFileSync(path.join(SRC, ROOT_LAYOUT), 'utf8');
    expect(layout).toContain("metadataBase: new URL('https://bs-football.com')");
    const root = all.filter(o => o.file === ROOT_LAYOUT);
    expect(root.map(o => o.key).sort()).toEqual(['openGraph', 'twitter']);
    // A title or description on the root `twitter` is inherited by every page that sets only
    // `openGraph`, and X then shows the site's generic text instead of the page's own.
    expect(root.find(o => o.key === 'twitter')!.body).not.toMatch(/\b(title|description)\s*:/);
    expect(fs.existsSync(path.join(SRC, 'app/opengraph-image.tsx'))).toBe(true);
  });

  it('SHARE_IMAGE names the image file and its size', () => {
    expect(SHARE_IMAGE).toMatchObject({ url: '/opengraph-image', width: 1200, height: 630 });
    expect(SHARE_IMAGE.alt.length).toBeGreaterThan(10);
    const card = fs.readFileSync(path.join(SRC, 'app/opengraph-image.tsx'), 'utf8');
    expect(card).toContain(`size = { width: ${SHARE_IMAGE.width}, height: ${SHARE_IMAGE.height} }`);
  });
});
