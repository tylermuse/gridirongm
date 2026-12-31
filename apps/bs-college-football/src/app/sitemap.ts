import type { MetadataRoute } from 'next';
import { siteUrl } from '../lib/config';
import { COMPANY_PATHS, seoPages } from '../lib/content/pages';
import { POSTS } from '../lib/content/posts';
import { PROGRAMS } from '../lib/data/programs';

/** The public pages. Nothing inside a league is listed: those pages are a player's own save. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl('/'), changeFrequency: 'weekly', priority: 1 },
    { url: siteUrl('/programs'), changeFrequency: 'monthly', priority: 0.8 },
    ...PROGRAMS.map(p => ({ url: siteUrl(`/programs/${p.id}`), changeFrequency: 'monthly' as const, priority: 0.6 })),
    { url: siteUrl('/blog'), changeFrequency: 'weekly', priority: 0.7 },
    ...POSTS.map(p => ({ url: siteUrl(`/blog/${p.slug}`), lastModified: p.date, changeFrequency: 'monthly' as const, priority: 0.7 })),
    ...seoPages.map(p => ({ url: siteUrl(`/${p.section}/${p.slug}`), changeFrequency: 'monthly' as const, priority: p.section === 'vs' || p.section === 'best' ? 0.8 : 0.6 })),
    ...COMPANY_PATHS.map(path => ({ url: siteUrl(path), changeFrequency: 'yearly' as const, priority: 0.3 })),
  ];
}
