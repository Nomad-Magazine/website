import type { APIRoute } from 'astro'
import { readPublicDirectory } from '~/utils/directory-public'
import { featuredProfilePath } from '~/utils/directory-featured-profile'

export const prerender = false

function escapeMarkup(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

type FeaturedIdRow = { listing_id: string; public_id: string; updated_at: string }

export const GET: APIRoute = async ({ site }) => {
  const origin = String(site || 'https://nomad-magazine.com').replace(/\/?$/, '/')
  try {
    const rows = await readPublicDirectory<FeaturedIdRow>('directory_public_featured_profile_ids')
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows
      .map((row) => {
        const loc = `${origin}${featuredProfilePath(row.listing_id).slice(1)}`
        const lastmod = row.updated_at ? new Date(row.updated_at).toISOString() : ''
        return `<url><loc>${escapeMarkup(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`
      })
      .join('')}</urlset>`
    return new Response(xml, {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    })
  } catch (error) {
    console.error('Failed to load featured profile sitemap', error)
    const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'
    return new Response(xml, {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}
