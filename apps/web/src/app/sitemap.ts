import type { MetadataRoute } from 'next';
import type { DealSeo } from '@nexus/shared';
import {
  getLocations,
  getSitemapBlog,
  getSitemapProfiles,
  getSitemapProjects,
  getSitemapProperties,
  getSettings,
} from '@/lib/api';
import { SITE_URL } from '@/lib/site';
import { hrefOn, sectionsOn } from '@/lib/sections';

export const dynamic = 'force-dynamic';

/**
 * Only real, indexable URLs: static pages, published public listings, and
 * location pages that have live listings or written local content.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [properties, cities, projects, profiles, posts, settings] = await Promise.all([
    getSitemapProperties(),
    getLocations(),
    getSitemapProjects(),
    getSitemapProfiles(),
    getSitemapBlog(),
    getSettings(),
  ]);
  const now = new Date();
  const url = (p: string) => `${SITE_URL}${p}`;
  // Pages of switched-off site sections (Admin → Settings → Site sections) stay out.
  const on = sectionsOn(settings);
  const open = (e: { url: string }) => hrefOn(e.url.slice(SITE_URL.length) || '/', on);

  const staticPages: MetadataRoute.Sitemap = (
    [
      { url: url('/'), lastModified: now, changeFrequency: 'daily', priority: 1 },
      { url: url('/properties'), lastModified: now, changeFrequency: 'daily', priority: 0.9 },
      { url: url('/buy'), lastModified: now, changeFrequency: 'daily', priority: 0.9 },
      { url: url('/rent'), lastModified: now, changeFrequency: 'daily', priority: 0.9 },
      { url: url('/commercial'), lastModified: now, changeFrequency: 'daily', priority: 0.9 },
      { url: url('/projects'), lastModified: now, changeFrequency: 'daily', priority: 0.8 },
      { url: url('/home-loan'), changeFrequency: 'weekly', priority: 0.7 },
      { url: url('/agents'), changeFrequency: 'weekly', priority: 0.5 },
      { url: url('/builders'), changeFrequency: 'weekly', priority: 0.5 },
      { url: url('/locations'), changeFrequency: 'weekly', priority: 0.6 },
      { url: url('/post-property'), changeFrequency: 'monthly', priority: 0.6 },
      { url: url('/about'), changeFrequency: 'monthly', priority: 0.4 },
      { url: url('/contact'), changeFrequency: 'monthly', priority: 0.5 },
      { url: url('/faq'), changeFrequency: 'monthly', priority: 0.4 },
      { url: url('/blog'), lastModified: now, changeFrequency: 'daily', priority: 0.6 },
      { url: url('/privacy-policy'), changeFrequency: 'yearly', priority: 0.1 },
      { url: url('/terms-and-conditions'), changeFrequency: 'yearly', priority: 0.1 },
      { url: url('/cookie-policy'), changeFrequency: 'yearly', priority: 0.1 },
    ] satisfies MetadataRoute.Sitemap
  ).filter(open);

  // Same rule as the page's robots tag (ListingPage): listings, shared intro, or this
  // deal's own Buy/Rent intro make a location page indexable.
  type Place = { publishedCount?: number; intro?: string; buySeo?: DealSeo; rentSeo?: DealSeo };
  const indexable = (p: Place, root: string) =>
    (p.publishedCount ?? 0) > 0 ||
    !!p.intro ||
    !!(root === '/buy' ? p.buySeo?.intro : p.rentSeo?.intro);
  const locationPages: MetadataRoute.Sitemap = cities
    .flatMap((c) =>
      ['/buy', '/rent'].flatMap((root) => [
        ...(indexable(c, root)
          ? [{ url: url(`${root}/${c.slug}`), changeFrequency: 'daily' as const, priority: 0.8 }]
          : []),
        ...c.localities
          .filter((l) => indexable(l, root))
          .map((l) => ({
            url: url(`${root}/${c.slug}/${l.slug}`),
            changeFrequency: 'daily' as const,
            priority: 0.7,
          })),
      ]),
    )
    .filter(open);

  const listingPages: MetadataRoute.Sitemap = properties.map((p) => ({
    url: url(`/properties/${p.slug}`),
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const projectPages: MetadataRoute.Sitemap = projects.map((p) => ({
    url: url(`/projects/${p.slug}`),
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const profilePages: MetadataRoute.Sitemap = profiles.map((p) => ({
    url: url(p.path),
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.5,
  }));

  const blogPages: MetadataRoute.Sitemap = posts.map((p) => ({
    url: url(`/blog/${p.slug}`),
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.6,
  }));

  return [
    ...staticPages,
    ...locationPages,
    ...projectPages,
    ...listingPages,
    ...profilePages,
    ...blogPages,
  ];
}
