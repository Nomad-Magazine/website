import type { APIRoute } from 'astro'
import { sponsoredSalesCapReached } from '~/utils/directory-boost-checkout'
import { SPOTLIGHT_MAX_SPONSORED } from '~/utils/directory-spotlight'
import { serviceClient } from '~/utils/directory-vote-cast'

export const prerender = false

/** Public sold-out signal for the add-listing Boost step (sales cap, not visible Spotlight only). */
export const GET: APIRoute = async () => {
  try {
    const { data } = await serviceClient()
      .from('directory_sponsorships')
      .select('status')
      .in('status', ['active', 'trialing'])
    const soldOut = sponsoredSalesCapReached(data ?? [], SPOTLIGHT_MAX_SPONSORED)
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
