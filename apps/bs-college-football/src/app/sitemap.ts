import type { MetadataRoute } from 'next';
import { SITE_URL } from '../lib/config';
import { POSTS } from '../lib/content/posts';
import { PROGRAMS } from '../lib/data/programs';

/** The public pages. Nothing inside a league is listed: those pages are a player's own save. */
export default function sitemap(): MetadataRoute.Sitemap {
  const url = (path: string) => `${SITE_URL.replace(/\/$/, '')}${path}`;
  return [
    { url: url('/'), changeFrequency: 'weekly', priority: 1 },
    { url: url('/programs'), changeFrequency: 'monthly', priority: 0.8 },
    ...PROGRAMS.map(p => ({ url: url(`/programs/${p.id}`), changeFrequency: 'monthly' as const, priority: 0.6 })),
    { url: url('/blog'), changeFrequency: 'weekly', priority: 0.5 },
    ...POSTS.map(p => ({ url: url(`/blog/${p.slug}`), lastModified: p.date, changeFrequency: 'monthly' as const, priority: 0.5 })),
  ];
}
