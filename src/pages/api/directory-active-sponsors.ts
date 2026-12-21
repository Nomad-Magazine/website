import type { APIRoute } from 'astro'
import { readPublicDirectory } from '~/utils/directory-public'
import {
  DEFAULT_STRIPE_BADGE_LABEL,
  normalizeBadgeLabel,
  type PublicActiveSponsorship,
} from '~/utils/directory-manual-sponsorship'

export const prerender = false

export const GET: APIRoute = async () => {
  try {
    const rows = await readPublicDirectory<PublicActiveSponsorship>('directory_public_active_sponsorships')
    const listingIds: string[] = []
    const badges: Record<string, string> = {}
    for (const row of rows) {
      const id = String(row.listing_id || '').trim()
      if (!id) continue
      listingIds.push(id)
      badges[id] = normalizeBadgeLabel(row.badge_label, DEFAULT_STRIPE_BADGE_LABEL)
    }
    return Response.json(
      { listing_ids: listingIds, badges },
      {
        headers: {
          'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
          'Access-Control-Allow-Origin': '*',
        },
      },
    )
  } catch {
    return Response.json(
      { listing_ids: [], badges: {} },
      {
        headers: {
          'Cache-Control': 'public, max-age=60',
        },
      },
    )
  }
}
