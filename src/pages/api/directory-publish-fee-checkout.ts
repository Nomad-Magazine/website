import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { env } from 'cloudflare:workers'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  DIRECTORY_FEATURED_PROFILE_PRICE_ENV,
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_ENABLED_ENV,
  DIRECTORY_PUBLISH_FEE_PRICE_ENV,
  FEATURED_PROFILE_PRODUCT_TIER,
  directoryPublishFeeEnvBinding,
  isDirectoryPublishFeeEnabled,
  readPublishFeeTiersEnabledFromEnv,
  isPublishFeeGatedCategory,
  listingEligibleForPublishFeeCheckout,
  PUBLISH_FEE_PRODUCT_TYPE,
  buildPublishFeeCheckoutSessionParams,
  publishFeeCheckoutLineItem,
  publishTiersAmountCents,
  publishTiersLabel,
  requiresPublishFee,
  resolveFeaturedProfilePriceId,
  resolvePublishFeePriceId,
  resolvePublishTierId,
  type PublishTierId,
} from '~/utils/directory-publish-fee'
import { findActivePublishFeeOrderForListing } from '~/utils/directory-publish-fee-store'
import { nudgePublishFeeRecoveryUnpaid } from '~/utils/directory-publish-fee-recovery-store'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

function optionalBinding(key: string): string | undefined {
  return directoryPublishFeeEnvBinding(env as unknown as Record<string, string | undefined>, key)
}

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  const feeEnabled = isDirectoryPublishFeeEnabled(optionalBinding(DIRECTORY_PUBLISH_FEE_ENABLED_ENV))
  const tiersEnabled = readPublishFeeTiersEnabledFromEnv(env as unknown as Record<string, string | undefined>)
  // Test 5 Featured add-on checkout works when tiers are on even if the Test 4 fee master switch is off.
  if (!feeEnabled && !tiersEnabled) {
    return json({ error: 'Publish fee checkout is turned off.', code: 'fee_disabled' }, 409)
  }

  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  if (!stripeSecretKey) return json({ error: 'Publish fee checkout is not configured yet.' }, 503)

  let body: { listing_id?: unknown; return_to?: unknown; boost_plan?: unknown; publish_tier?: unknown }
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
  const feeConfig = {
    ...DIRECTORY_PUBLISH_FEE_CONFIG,
    enabled: feeEnabled,
    tiersEnabled,
  }
  const publishTier: PublishTierId = resolvePublishTierId(body.publish_tier, feeConfig)

  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) {
    return json({ error: 'Choose a listing to pay the publish fee.' }, 400)
  }

  // Test 5: only the Featured Profile add-on is sold; free basic never hits checkout.
  if (tiersEnabled && publishTier !== FEATURED_PROFILE_PRODUCT_TIER) {
    return json(
      { error: 'Listing is free. Choose Featured Profile to pay the €19 add-on.', code: 'free_basic' },
      400,
    )
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to pay the publish fee.' }, 401)

  // Deploy-before-migration: never SELECT publish_tier while Test 5 is off (column may not exist).
  const listingSelect = tiersEnabled
    ? 'id, owner_id, published, status, awaiting_publish_fee, publish_fee_subject, publish_tier, draft, boost_plan'
    : 'id, owner_id, published, status, awaiting_publish_fee, publish_fee_subject, draft, boost_plan'
  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select(listingSelect)
    .eq('id', listingId)
    .maybeSingle()
  if (listingError) return json({ error: 'Listing unavailable.' }, 403)

  const featuredAddon = tiersEnabled && publishTier === FEATURED_PROFILE_PRODUCT_TIER
  const eligibility = listingEligibleForPublishFeeCheckout(
    listing as {
      owner_id: string
      status: string
      published: unknown
      awaiting_publish_fee?: boolean | null
      publish_fee_subject?: boolean | null
      publish_tier?: string | null
    } | null,
    user.id,
    { featuredAddon },
  )
  if (!eligibility.ok) return json({ error: eligibility.error }, eligibility.status)

  const draft = listing?.draft as { category?: string } | null
  const category = String(draft?.category || '').trim()

  if (!featuredAddon) {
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
  }

  const existing = await findActivePublishFeeOrderForListing(listingId)
  if (existing) {
    if (featuredAddon && existing.tier === FEATURED_PROFILE_PRODUCT_TIER) {
      return json({ error: 'Featured Profile already paid for this listing.', code: 'already_paid' }, 409)
    }
    if (!featuredAddon) {
      return json({ error: 'Publish fee already paid for this listing.', code: 'already_paid' }, 409)
    }
    // Free/Test-4 paid order exists: Featured add-on needs a separate product path later.
    // For Test 5 free→featured there is no prior order.
    if (existing.tier !== FEATURED_PROFILE_PRODUCT_TIER && featuredAddon) {
      return json(
        { error: 'This listing already has a publish-fee payment on file.', code: 'already_paid' },
        409,
      )
    }
  }

  const amountCents = publishTiersAmountCents(publishTier, feeConfig)
  const priceId =
    publishTier === FEATURED_PROFILE_PRODUCT_TIER
      ? resolveFeaturedProfilePriceId(optionalBinding(DIRECTORY_FEATURED_PROFILE_PRICE_ENV))
      : resolvePublishFeePriceId(optionalBinding(DIRECTORY_PUBLISH_FEE_PRICE_ENV))

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
  const site = url.origin
  const boostQuery =
    boostPlan === 'monthly' || boostPlan === 'yearly' ? `&boost_plan=${encodeURIComponent(boostPlan)}` : ''
  const tierQuery = `&publish_tier=${encodeURIComponent(publishTier)}`
  const successUrl =
    returnTo === 'console'
      ? `${site}/console/?publish_fee=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}${tierQuery}`
      : `${site}/nomad-directory-add/?publish_fee=paid&listing_id=${encodeURIComponent(listingId)}&session_id={CHECKOUT_SESSION_ID}${boostQuery}${tierQuery}`
  const cancelUrl =
    returnTo === 'console'
      ? `${site}/console/?publish_fee=canceled&listing_id=${encodeURIComponent(listingId)}${tierQuery}`
      : `${site}/nomad-directory-add/?publish_fee=canceled&listing_id=${encodeURIComponent(listingId)}${boostQuery}${tierQuery}`

  const { data: priorBilling } = await supabase
    .from('directory_sponsorships')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .not('stripe_customer_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const session = await stripe.checkout.sessions.create(
    buildPublishFeeCheckoutSessionParams({
      listingId,
      category,
      tier: publishTier,
      successUrl,
      cancelUrl,
      lineItems: [
        publishFeeCheckoutLineItem({
          priceId,
          amountCents,
          currency: DIRECTORY_PUBLISH_FEE_CONFIG.currency,
          tier: publishTier,
        }),
      ],
      stripeCustomerId: priorBilling?.stripe_customer_id,
      customerEmail: user.email,
      metadata: {
        product_type: PUBLISH_FEE_PRODUCT_TYPE,
        listing_id: listingId,
        user_id: user.id,
        category,
        publish_tier: publishTier,
        amount_cents: String(amountCents),
        boost_plan: boostPlan,
        owner_email: user.email || '',
        source: returnTo === 'add-listing' ? 'add_listing' : 'console',
        site_origin: site,
        gated: isPublishFeeGatedCategory(category, feeConfig) ? '1' : '0',
        fee_scope: feeConfig.allCategories ? 'all_categories' : 'gated_categories',
        tiers_enabled: tiersEnabled ? '1' : '0',
        featured_addon: featuredAddon ? '1' : '0',
      },
    }),
  )

  if (!session.url) return json({ error: 'Checkout could not be started.' }, 503)

  // Starting Checkout counts as activity: reset the recovery 1h wait so we never email while paying.
  try {
    await nudgePublishFeeRecoveryUnpaid(listingId, 'checkout_started')
  } catch (err) {
    console.error('[directory-publish-fee] recovery nudge on checkout start failed', {
      listingId,
      message: err instanceof Error ? err.message : 'unknown',
    })
  }

  return json({
    url: session.url,
    amount_cents: amountCents,
    publish_tier: publishTier,
    tier_label: publishTiersLabel(publishTier),
  })
}
