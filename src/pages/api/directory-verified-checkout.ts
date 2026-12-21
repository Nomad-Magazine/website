import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  DIRECTORY_VERIFIED_CONFIG,
  listingEligibleForVerifiedCheckout,
  VERIFIED_PRODUCT_TYPE,
  verifiedCheckoutLineItem,
} from '~/utils/directory-verified-offer'
import { prepareListingForVerifiedRepurchase } from '~/utils/directory-verified-store'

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
  if (!stripeSecretKey) return json({ error: 'Verified checkout is not configured yet.' }, 503)

  let body: { listing_id?: unknown; return_to?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const returnTo = body.return_to === 'boost' ? 'boost' : 'console'
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) {
    return json({ error: 'Choose a listing to unlock Verified 2027.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to unlock Verified 2027.' }, 401)

  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status, owner_hidden, legacy_id')
    .eq('id', listingId)
    .maybeSingle()
  if (listingError) return json({ error: 'Listing unavailable.' }, 403)

  const eligibility = listingEligibleForVerifiedCheckout(listing, user.id)
  if (!eligibility.ok) return json({ error: eligibility.error }, eligibility.status)

  const prepared = await prepareListingForVerifiedRepurchase(listingId)
  if (prepared.hasActive) {
    return json({ error: 'This listing already has Verified 2027.', code: 'already_verified' }, 409)
  }

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
  const site = url.origin
  const successUrl =
    returnTo === 'boost'
      ? `${site}/console/boost/?verified=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
      : `${site}/console/?verified=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
  const cancelUrl =
    returnTo === 'boost'
      ? `${site}/console/boost/?verified=canceled&listing_id=${encodeURIComponent(listingId)}`
      : `${site}/console/?verified=canceled&listing_id=${encodeURIComponent(listingId)}&confirmed=1`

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
    adaptive_pricing: { enabled: false },
    line_items: [verifiedCheckoutLineItem()],
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: listingId,
    ...(priorBilling?.stripe_customer_id
      ? { customer: priorBilling.stripe_customer_id }
      : user.email
        ? { customer_email: user.email }
        : {}),
    metadata: {
      product_type: VERIFIED_PRODUCT_TYPE,
      listing_id: listingId,
      user_id: user.id,
      legacy_id: String((listing as { legacy_id?: string | null } | null)?.legacy_id || ''),
      owner_email: user.email || '',
      source: returnTo === 'boost' ? 'boost' : 'post_confirm',
      site_origin: site,
      badge_year: String(DIRECTORY_VERIFIED_CONFIG.badgeYear),
    },
  })

  if (!session.url) return json({ error: 'Checkout could not be started.' }, 503)
  return json({ url: session.url, amount_cents: DIRECTORY_VERIFIED_CONFIG.amountCents })
}
