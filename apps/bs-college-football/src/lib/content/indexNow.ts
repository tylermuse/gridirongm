import { siteUrl } from '../config';
import { seoPages } from './pages';
import { POSTS } from './posts';

/** Proves we own the site to IndexNow: the same text is served at /<key>.txt from public/. */
export const INDEXNOW_KEY = '476e5b73bc9bba56a9d14771fa1d6dc6';

const LOOKBACK_DAYS = 3;

/**
 * The addresses worth telling search engines about today: guides published in
 * the last few days, and on the 1st of each month the pages that have no date
 * of their own (the front page, the program list and the landing pages).
 */
export function recentlyChangedUrls(now: Date): string[] {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const cutoff = day(new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000));
  const urls: string[] = [];
  const fresh = POSTS.filter(p => p.date.slice(0, 10) > cutoff && p.date.slice(0, 10) <= day(now));
  for (const post of fresh) urls.push(siteUrl(`/blog/${post.slug}`));
  if (fresh.length) urls.push(siteUrl('/blog'));
  if (now.getUTCDate() === 1) {
    urls.push(siteUrl('/'), siteUrl('/programs'));
    for (const page of seoPages) urls.push(siteUrl(`/${page.section}/${page.slug}`));
  }
  return urls;
}
