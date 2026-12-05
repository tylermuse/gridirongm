import type { MetadataRoute } from 'next';
import { blogPosts } from '@/lib/content/posts';
import { seoPages } from '@/lib/content/pages';
import { listEras, getTeams, getPlayerDetails, isIndexablePlayer } from '@/lib/data/referenceRosters';
import { teamSlug } from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';

const BASE_URL = 'https://bs-football.com';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date().toISOString();

  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE_URL, lastModified: now, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${BASE_URL}/blog`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${BASE_URL}/pricing`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE_URL}/rosters`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE_URL}/predictions`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${BASE_URL}/predictions/playoff-machine`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${BASE_URL}/mock-draft`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${BASE_URL}/trade-machine`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${BASE_URL}/mock-draft/2027`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${BASE_URL}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE_URL}/contact`, lastModified: now, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${BASE_URL}/privacy`, lastModified: now, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/terms`, lastModified: now, changeFrequency: 'yearly', priority: 0.3 },
  ];

  const blogPages: MetadataRoute.Sitemap = blogPosts.map(post => ({
    url: `${BASE_URL}/blog/${post.slug}`,
    lastModified: post.publishDate,
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const sectionPages: MetadataRoute.Sitemap = seoPages.map(page => ({
    url: `${BASE_URL}/${page.section}/${page.slug}`,
    lastModified: now,
    changeFrequency: 'monthly' as const,
    priority: page.section === 'vs' || page.section === 'best' ? 0.8 : 0.6,
  }));

  const rosterPages: MetadataRoute.Sitemap = [];
  for (const e of listEras()) {
    rosterPages.push({ url: `${BASE_URL}/rosters/${e.slug}`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 });
    for (const t of getTeams(e.slug)) {
      rosterPages.push({ url: `${BASE_URL}/rosters/${e.slug}/${t.abbrev.toLowerCase()}`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 });
    }
    rosterPages.push({ url: `${BASE_URL}/rosters/${e.slug}/players`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 });
    // Only players who've played this season; the rest are noindex (see the player page).
    for (const p of getPlayerDetails(e.slug).filter(isIndexablePlayer)) {
      rosterPages.push({ url: `${BASE_URL}/rosters/${e.slug}/players/${p.slug}`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 });
    }
  }

  const tradeMachineTeamPages: MetadataRoute.Sitemap = getMockDraftData().teams.map((team) => ({
    url: `${BASE_URL}/trade-machine/${teamSlug(team)}`,
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  const mockDraftTeamPages: MetadataRoute.Sitemap = getMockDraftData().teams.map((team) => ({
    url: `${BASE_URL}/mock-draft/2027/${teamSlug(team)}`,
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  const predictionTeamPages: MetadataRoute.Sitemap = getMockDraftData().teams.map((team) => ({
    url: `${BASE_URL}/predictions/${teamSlug(team)}`,
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  return [...staticPages, ...blogPages, ...sectionPages, ...rosterPages, ...mockDraftTeamPages, ...tradeMachineTeamPages, ...predictionTeamPages];
}
