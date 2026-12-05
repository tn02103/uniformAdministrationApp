import { getSiteUrl } from '@/lib/siteUrl';
import { MetadataRoute } from 'next';

export default async function robots(): Promise<MetadataRoute.Robots> {
    const baseUrl = await getSiteUrl();
    return {
        rules: [
            {
                userAgent: '*',
                // Only the public documentation section should be indexed.
                // Authenticated app routes (/:locale/:acronym/*) must not be crawled.
                allow: [/*'/en/docs',*/ '/de/docs'], // english docs are currently not available, so we only allow german docs for now
                disallow: ['/'],
            },
        ],
        sitemap: `${baseUrl}/sitemap.xml`,
    };
}
