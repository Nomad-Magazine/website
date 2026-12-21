import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { env } from 'cloudflare:workers'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  listingEligibleForReviewCheckout,
  listingHasActiveBoostForReviewOffer,
  listingHasReviewPage,
  priceIdForReviewOffer,
  REVIEW_PRODUCT_TYPE,
  selectReviewOfferVariant,
  type ReviewOffer,
} from '~/utils/directory-review-offer'
import {
  findActiveReviewOrderForListing,
  refreshSponsoredSalesAvailability,
} from '~/utils/directory-review-store'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

function optionalBinding(key: string): string | undefined {
  const value = (env as unknown as Record<string, string | undefined>)[key]?.trim()
  if (!value || /_PLACEHOLDER$/i.test(value)) return undefined
  return value
}

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  if (!stripeSecretKey) return json({ error: 'Review checkout is not configured yet.' }, 503)

  let body: { listing_id?: unknown; offer?: unknown; return_to?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const requestedOffer: ReviewOffer | null =
    body.offer === 'review_bundle' || body.offer === 'review_page' ? body.offer : null
  // 'console' kept as alias for in-flight clients; both land on /console/boost/.
  const returnTo = body.return_to === 'add-listing' ? 'add-listing' : 'boost'
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId) || !requestedOffer) {
    return json({ error: 'Choose a listing and review offer.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to buy a review page.' }, 401)

  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status, owner_hidden')
    .eq('id', listingId)
    .maybeSingle()
  if (listingError) return json({ error: 'Listing unavailable.' }, 403)
  if (listing?.owner_hidden) return json({ error: 'Hidden listings cannot buy a review page.' }, 400)
  const eligibility = listingEligibleForReviewCheckout(listing, user.id)
  if (!eligibility.ok) return json({ error: eligibility.error }, eligibility.status)

  const existingOrder = await findActiveReviewOrderForListing(listingId)
  if (listingHasReviewPage(existingOrder ? [existingOrder] : [])) {
    return json({ error: 'This listing already has a review page order.', code: 'already_purchased' }, 409)
  }

  const { data: sponsorship } = await supabase
    .from('directory_sponsorships')
    .select('status, current_period_end')
    .eq('listing_id', listingId)
    .maybeSingle()
  const hasActiveBoost = listingHasActiveBoostForReviewOffer(sponsorship)
  const spotAvailable = await refreshSponsoredSalesAvailability(listingId)
  const variant = selectReviewOfferVariant({
    hasReviewPage: false,
    hasActiveBoost,
    sponsoredSpotAvailable: spotAvailable,
  })
  if (variant === 'hidden') return json({ error: 'Review offer unavailable.' }, 409)
  // Page-only is always allowed when the bundle is still offered (e.g. Boost webhook lag
  // right after a paid Boost return). Reject only upgrades / unavailable offers.
  if (requestedOffer !== variant && !(requestedOffer === 'review_page' && variant === 'review_bundle')) {
    return json(
      {
        error: 'That offer is no longer available for this listing.',
        code: 'offer_changed',
        offer: variant,
      },
      409,
    )
  }
  if (requestedOffer === 'review_bundle' && !spotAvailable) {
    return json({ error: 'All Sponsored spots are taken.', code: 'sold_out' }, 409)
  }

  const priceId = priceIdForReviewOffer(requestedOffer, {
    bundlePriceId: optionalBinding('STRIPE_PRICE_REVIEW_BUNDLE'),
    pagePriceId: optionalBinding('STRIPE_PRICE_REVIEW_PAGE'),
  })

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
  const site = url.origin
  const successUrl =
    returnTo === 'add-listing'
      ? `${site}/nomad-directory-add/?review=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
      : `${site}/console/boost/?review=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
  const cancelUrl =
    returnTo === 'add-listing'
      ? `${site}/nomad-directory-add/?review=canceled&listing_id=${encodeURIComponent(listingId)}`
      : `${site}/console/boost/?review=canceled&listing_id=${encodeURIComponent(listingId)}`

  const { data: priorBilling } = await supabase
    .from('directory_sponsorships')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .not('stripe_customer_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    // Keep Checkout in EUR — Adaptive Pricing was showing USD (+fee) to US visitors.
    // Matches directory-sponsorship-checkout (apiVersion 2026-02-25.clover).
    adaptive_pricing: { enabled: false },
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: listingId,
    ...(priorBilling?.stripe_customer_id
      ? { customer: priorBilling.stripe_customer_id }
      : user.email
        ? { customer_email: user.email }
        : {}),
    metadata: {
      product_type: REVIEW_PRODUCT_TYPE,
      listing_id: listingId,
      user_id: user.id,
      offer: requestedOffer,
      owner_email: user.email || '',
      source: returnTo === 'add-listing' ? 'add_listing' : 'console_boost',
    },
  })

  if (!session.url) return json({ error: 'Checkout could not be started.' }, 503)
  return json({ url: session.url, offer: requestedOffer })
}

/** Resolve which offer to show for a listing the signed-in owner owns. */
export const GET: APIRoute = async ({ request, cookies, url }) => {
  const listingId = url.searchParams.get('listing_id')?.trim() || ''
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) return json({ error: 'listing_id required' }, 400)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in required.' }, 401)

  const { data: listing } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status')
    .eq('id', listingId)
    .maybeSingle()
  const eligibility = listingEligibleForReviewCheckout(listing, user.id)
  if (!eligibility.ok) return json({ offer: 'hidden', error: eligibility.error }, eligibility.status)

  const existingOrder = await findActiveReviewOrderForListing(listingId)
  const hasReviewPage = listingHasReviewPage(existingOrder ? [existingOrder] : [])
  const { data: sponsorship } = await supabase
    .from('directory_sponsorships')
    .select('status, current_period_end')
    .eq('listing_id', listingId)
    .maybeSingle()
  const hasActiveBoost = listingHasActiveBoostForReviewOffer(sponsorship)
  const spotAvailable = await refreshSponsoredSalesAvailability(listingId)
  const offer = selectReviewOfferVariant({
    hasReviewPage,
    hasActiveBoost,
    sponsoredSpotAvailable: spotAvailable,
  })
  return json({ offer, spot_available: spotAvailable, has_active_boost: hasActiveBoost })
}
