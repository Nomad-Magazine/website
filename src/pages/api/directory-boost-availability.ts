import type { APIRoute } from 'astro'
import { SPOTLIGHT_MAX_SPONSORED } from '~/utils/directory-spotlight'
import { countSponsoredSalesOccupied, activateNextPendingReviewFeatured } from '~/utils/directory-review-store'

export const prerender = false

/** Public sold-out signal for the add-listing Boost step (sales cap, not visible Spotlight only). */
export const GET: APIRoute = async () => {
  try {
    try {
      await activateNextPendingReviewFeatured()
    } catch {
      /* best-effort pending Featured activation */
    }
    const occupied = await countSponsoredSalesOccupied()
    const soldOut = occupied >= SPOTLIGHT_MAX_SPONSORED
    return Response.json(
      { sold_out: soldOut, max: SPOTLIGHT_MAX_SPONSORED },
      {
        headers: {
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
        },
      },
    )
  } catch {
    return Response.json(
      { sold_out: false, max: SPOTLIGHT_MAX_SPONSORED },
      { headers: { 'Cache-Control': 'public, max-age=30' } },
    )
  }
}
