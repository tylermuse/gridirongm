import type { MetadataRoute } from 'next';
import { OPEN_TO_SEARCH, siteUrl } from '../lib/config';

/**
 * While OPEN_TO_SEARCH is false every crawler is kept out, and the root layout
 * also sends `noindex`. Opening the site to search is a launch decision (Gate D
 * in docs/college/NEXT-BUILD.md), made by changing that one constant.
 *
 * Once open: everything public is crawlable. A league is a player's own save,
 * so /league stays out, with the sign-in page and the API.
 */
export default function robots(): MetadataRoute.Robots {
  if (!OPEN_TO_SEARCH) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/league', '/login'] }],
    sitemap: siteUrl('/sitemap.xml'),
    host: siteUrl('/').replace(/\/$/, ''),
  };
}
