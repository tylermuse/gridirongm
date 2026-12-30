import type { MetadataRoute } from 'next';

/**
 * Not launched: every crawler is kept out, and the root layout also sends
 * `noindex`. Opening the site to search is a launch decision (Gate D in
 * docs/college/NEXT-BUILD.md), not something to change in passing.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
