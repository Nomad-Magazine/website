import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { env } from 'cloudflare:workers'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_ENABLED_ENV,
  DIRECTORY_PUBLISH_FEE_PRICE_ENV,
  isDirectoryPublishFeeEnabled,
  isPublishFeeGatedCategory,
  listingEligibleForPublishFeeCheckout,
  PUBLISH_FEE_PRODUCT_TYPE,
  publishFeeCheckoutLineItem,
  requiresPublishFee,
  resolvePublishFeePriceId,
} from '~/utils/directory-publish-fee'
import { findActivePublishFeeOrderForListing } from '~/utils/directory-publish-fee-store'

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

  if (!isDirectoryPublishFeeEnabled(optionalBinding(DIRECTORY_PUBLISH_FEE_ENABLED_ENV))) {
    return json({ error: 'Publish fee checkout is turned off.', code: 'fee_disabled' }, 409)
  }

  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  if (!stripeSecretKey) return json({ error: 'Publish fee checkout is not configured yet.' }, 503)

  let body: { listing_id?: unknown; return_to?: unknown; boost_plan?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const returnTo = body.return_to === 'console' ? 'console' : 'add-listing'
  const boostPlan =
    body.boost_plan === 'yearly' || body.boost_plan === 'monthly' || body.boost_plan === 'free'
      ? body.boost_plan
      : 'free'
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) {
    return json({ error: 'Choose a listing to pay the publish fee.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to pay the publish fee.' }, 401)

  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status, awaiting_publish_fee, publish_fee_subject, draft, boost_plan')
    .eq('id', listingId)
    .maybeSingle()
  if (listingError) return json({ error: 'Listing unavailable.' }, 403)

  const eligibility = listingEligibleForPublishFeeCheckout(listing, user.id)
  if (!eligibility.ok) return json({ error: eligibility.error }, eligibility.status)

  const draft = listing?.draft as { category?: string } | null
  const category = String(draft?.category || '').trim()
  const feeConfig = {
    ...DIRECTORY_PUBLISH_FEE_CONFIG,
    enabled: isDirectoryPublishFeeEnabled(optionalBinding(DIRECTORY_PUBLISH_FEE_ENABLED_ENV)),
  }
  if (
    !requiresPublishFee({
      category,
      publishFeeSubject: Boolean((listing as { publish_fee_subject?: boolean } | null)?.publish_fee_subject),
      hadPublished: Boolean(listing?.published),
      config: feeConfig,
    })
  ) {
    return json({ error: 'This listing does not require a publish fee.', code: 'not_gated' }, 400)
  }

  const existing = await findActivePublishFeeOrderForListing(listingId)
  if (existing) {
    return json({ error: 'Publish fee already paid for this listing.', code: 'already_paid' }, 409)
  }

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
  const site = url.origin
  const boostQuery =
    boostPlan === 'monthly' || boostPlan === 'yearly' ? `&boost_plan=${encodeURIComponent(boostPlan)}` : ''
  const successUrl =
    returnTo === 'console'
      ? `${site}/console/?publish_fee=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}`
      : `${site}/nomad-directory-add/?publish_fee=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}${boostQuery}`
  const cancelUrl =
    returnTo === 'console'
      ? `${site}/console/?publish_fee=canceled&listing_id=${encodeURIComponent(listingId)}`
      : `${site}/nomad-directory-add/?publish_fee=canceled&listing_id=${encodeURIComponent(listingId)}${boostQuery}`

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
    // Keep Checkout in EUR — matches Boost/Review (apiVersion 2026-02-25.clover).
    adaptive_pricing: { enabled: false },
    line_items: [
      publishFeeCheckoutLineItem({
        priceId: resolvePublishFeePriceId(optionalBinding(DIRECTORY_PUBLISH_FEE_PRICE_ENV)),
        amountCents: DIRECTORY_PUBLISH_FEE_CONFIG.amountCents,
        currency: DIRECTORY_PUBLISH_FEE_CONFIG.currency,
      }),
    ],
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: listingId,
    ...(priorBilling?.stripe_customer_id
      ? { customer: priorBilling.stripe_customer_id }
      : user.email
        ? { customer_email: user.email }
        : {}),
    metadata: {
      product_type: PUBLISH_FEE_PRODUCT_TYPE,
      listing_id: listingId,
      user_id: user.id,
      category,
      boost_plan: boostPlan,
      owner_email: user.email || '',
      source: returnTo === 'add-listing' ? 'add_listing' : 'console',
      site_origin: site,
      gated: isPublishFeeGatedCategory(category, feeConfig) ? '1' : '0',
    },
  })

  if (!session.url) return json({ error: 'Checkout could not be started.' }, 503)
  return json({ url: session.url, amount_cents: DIRECTORY_PUBLISH_FEE_CONFIG.amountCents })
}
