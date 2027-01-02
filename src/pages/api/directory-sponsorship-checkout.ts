import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { SPOTLIGHT_PRICE_MONTHLY, SPOTLIGHT_PRICE_YEARLY } from '~/const/spotlightPrices'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  hasBlockingSponsorship,
  listingEligibleForBoostCheckout,
  SPONSORSHIP_PRODUCT_TYPE,
} from '~/utils/directory-sponsorship'
import { SPOTLIGHT_MAX_SPONSORED } from '~/utils/directory-spotlight'
import { countSponsoredSalesOccupied } from '~/utils/directory-review-store'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  // Checkout Prices are repo constants (src/const/spotlightPrices.ts) — not STRIPE_PRICE_* secrets.
  // Existing subscribers keep their legacy Prices; new checkouts always use the €9 / €90 IDs.
  const monthlyPrice = SPOTLIGHT_PRICE_MONTHLY
  const yearlyPrice = SPOTLIGHT_PRICE_YEARLY
  if (!stripeSecretKey) return json({ error: 'Sponsorship checkout is not configured yet.' }, 503)

  let body: { listing_id?: unknown; plan?: unknown; return_to?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const plan = body.plan === 'yearly' ? 'yearly' : body.plan === 'monthly' ? 'monthly' : null
  const returnTo = body.return_to === 'add-listing' ? 'add-listing' : 'console'
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId) || !plan) return json({ error: 'Choose a listing and billing period.' }, 400)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to sponsor a listing.' }, 401)

  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status, owner_hidden')
    .eq('id', listingId)
    .maybeSingle()
  if (listingError) return json({ error: 'Listing unavailable.' }, 403)
  const eligibility = listingEligibleForBoostCheckout(listing, user.id)
  if (!eligibility.ok) return json({ error: eligibility.error }, eligibility.status)

  const { data: existingSponsorship } = await supabase
    .from('directory_sponsorships')
    .select('status, current_period_end')
    .eq('listing_id', listingId)
    .maybeSingle()
  if (hasBlockingSponsorship(existingSponsorship)) {
    return json({ error: 'This listing already has an active sponsorship subscription.' }, 409)
  }

  // Hard sales cap: Boost active/trialing + review-bundle Featured (incl. awaiting approval).
  const occupied = await countSponsoredSalesOccupied()
  if (occupied >= SPOTLIGHT_MAX_SPONSORED) {
    return json(
      {
        error: `All ${SPOTLIGHT_MAX_SPONSORED} Sponsored spots are taken. Continue with a standard listing.`,
        code: 'sold_out',
      },
      409,
    )
  }

  const { data: priorBilling } = await supabase
    .from('directory_sponsorships')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .not('stripe_customer_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
  const priceId = plan === 'yearly' ? yearlyPrice : monthlyPrice
  const site = url.origin
  const successUrl =
    returnTo === 'add-listing'
      ? `${site}/nomad-directory-add/?boost=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
      : `${site}/console/boost/?success=1`
  const cancelUrl =
    returnTo === 'add-listing'
      ? `${site}/nomad-directory-add/?boost=canceled&listing_id=${encodeURIComponent(listingId)}&plan=${plan}`
      : `${site}/console/boost/?canceled=1`

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    // Keep Checkout in EUR — Adaptive Pricing was showing USD (+fee) to US visitors vs €9 on the form.
    // Supported on apiVersion 2026-02-25.clover (Checkout.SessionCreateParams.adaptive_pricing).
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
      product_type: SPONSORSHIP_PRODUCT_TYPE,
      listing_id: listingId,
      user_id: user.id,
      plan,
      source: returnTo === 'add-listing' ? 'add_listing' : 'console_boost',
    },
    subscription_data: {
      metadata: {
        product_type: SPONSORSHIP_PRODUCT_TYPE,
        listing_id: listingId,
        user_id: user.id,
        plan,
        source: returnTo === 'add-listing' ? 'add_listing' : 'console_boost',
      },
    },
  })

  if (!session.url) return json({ error: 'Checkout could not be started.' }, 503)
  return json({ url: session.url })
}
