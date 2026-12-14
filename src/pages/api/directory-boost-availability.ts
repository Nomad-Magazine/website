import type { APIRoute } from 'astro'
import { SPOTLIGHT_MAX_SPONSORED } from '~/utils/directory-spotlight'
import { boostAvailabilityFromOccupied } from '~/utils/directory-boost-availability'
import { countSponsoredSalesOccupied, activateNextPendingReviewFeatured } from '~/utils/directory-review-store'

export const prerender = false

/** Public sold-out / spots-left signal for Boost sales surfaces (sales cap, not visible Spotlight only). */
export const GET: APIRoute = async () => {
  try {
    try {
      await activateNextPendingReviewFeatured()
    } catch {
      /* best-effort pending Featured activation */
    }
    const occupied = await countSponsoredSalesOccupied()
    return Response.json(boostAvailabilityFromOccupied(occupied, SPOTLIGHT_MAX_SPONSORED), {
      headers: {
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
      },
    })
  } catch {
    return Response.json(boostAvailabilityFromOccupied(0, SPOTLIGHT_MAX_SPONSORED), {
      headers: { 'Cache-Control': 'public, max-age=30' },
    })
  }
}
