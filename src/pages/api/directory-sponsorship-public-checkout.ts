import type { APIRoute } from 'astro'
import {
  SponsorshipCheckoutError,
  createDirectorySponsorshipCheckoutSession,
  findSponsorshipListing,
  isListingPublicId,
} from '~/utils/directory-sponsorship-checkout-shared'
import { requireWorkerSecret, workerVoteLimiter } from '~/utils/directory-vote-secrets'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  try {
    requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')
  } catch {
    return json({ error: 'Checkout unavailable.' }, 503)
  }

  const ip = request.headers.get('cf-connecting-ip')
  const limiter = workerVoteLimiter()
  if (limiter) {
    const { success } = await limiter.limit({ key: `boost-checkout:${ip ?? 'unknown'}` })
    if (!success) return json({ error: 'rate_limited' }, 429)
  }

  let body: { listing_id?: unknown; plan?: unknown }
  try {
    const raw = await request.text()
    if (raw.length > 512) return json({ error: 'Invalid request.' }, 400)
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingPublicId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const plan = body.plan === 'yearly' ? 'yearly' : body.plan === 'monthly' ? 'monthly' : null
  if (!isListingPublicId(listingPublicId) || !plan) {
    return json({ error: 'Choose a listing and billing period.' }, 400)
  }

  try {
    const listing = await findSponsorshipListing(listingPublicId)
    if (!listing?.published || listing.status !== 'approved') {
      return json({ error: 'Only live directory listings can be boosted.' }, 400)
    }

    const checkoutUrl = await createDirectorySponsorshipCheckoutSession({
      listingUuid: listing.id,
      ownerUserId: listing.owner_id,
      plan,
      siteOrigin: url.origin,
      successUrl: `${url.origin}/nomad-directory-boost-options/?success=1`,
      cancelUrl: `${url.origin}/nomad-directory-boost-options/?canceled=1`,
    })

    return json({ url: checkoutUrl })
  } catch (error) {
    if (error instanceof SponsorshipCheckoutError) return json({ error: error.message }, error.status)
    console.error('Public sponsorship checkout failed', error)
    return json({ error: 'Checkout could not be started.' }, 503)
  }
}