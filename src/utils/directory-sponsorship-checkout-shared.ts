import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { serviceClient } from './directory-vote-cast'
import {
  hasBlockingSponsorship,
  isListingPublicId,
  SPONSORSHIP_PRODUCT_TYPE,
  type SponsorshipPlan,
} from './directory-sponsorship'

export { isListingPublicId }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type SponsorshipListingRow = {
  id: string
  owner_id: string
  published: unknown
  status: string
  legacy_id: string | null
}

export async function findSponsorshipListing(publicListingId: string): Promise<SponsorshipListingRow | null> {
  const client = serviceClient()
  const base = client
    .from('directory_managed_listings')
    .select('id, owner_id, published, status, legacy_id')
    .eq('status', 'approved')
    .not('published', 'is', null)

  if (UUID_RE.test(publicListingId)) {
    const { data, error } = await base.or(`legacy_id.eq.${publicListingId},id.eq.${publicListingId}`).maybeSingle()
    if (error) throw error
    return data as SponsorshipListingRow | null
  }

  const { data, error } = await base.eq('legacy_id', publicListingId).maybeSingle()
  if (error) throw error
  return data as SponsorshipListingRow | null
}

export async function assertListingAvailableForSponsorship(listingUuid: string) {
  const client = serviceClient()
  const { data: existingSponsorship } = await client
    .from('directory_sponsorships')
    .select('status, current_period_end')
    .eq('listing_id', listingUuid)
    .maybeSingle()
  if (hasBlockingSponsorship(existingSponsorship)) {
    throw new SponsorshipCheckoutError('This listing already has an active sponsorship subscription.', 409)
  }
}

export class SponsorshipCheckoutError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function stripeSponsorshipPrices() {
  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  const monthlyPrice = getSecret('STRIPE_PRICE_MONTHLY')
  const yearlyPrice = getSecret('STRIPE_PRICE_YEARLY')
  if (!stripeSecretKey || !monthlyPrice || !yearlyPrice) {
    throw new SponsorshipCheckoutError('Sponsorship checkout is not configured yet.', 503)
  }
  return { stripeSecretKey, monthlyPrice, yearlyPrice }
}

export async function createDirectorySponsorshipCheckoutSession(options: {
  listingUuid: string
  ownerUserId: string
  plan: SponsorshipPlan
  siteOrigin: string
  successUrl: string
  cancelUrl: string
  customerEmail?: string | null
  stripeCustomerId?: string | null
}) {
  const { stripeSecretKey, monthlyPrice, yearlyPrice } = stripeSponsorshipPrices()
  await assertListingAvailableForSponsorship(options.listingUuid)

  const priceId = options.plan === 'yearly' ? yearlyPrice : monthlyPrice
  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: options.successUrl,
    cancel_url: options.cancelUrl,
    client_reference_id: options.listingUuid,
    ...(options.stripeCustomerId
      ? { customer: options.stripeCustomerId }
      : options.customerEmail
        ? { customer_email: options.customerEmail }
        : {}),
    metadata: {
      product_type: SPONSORSHIP_PRODUCT_TYPE,
      listing_id: options.listingUuid,
      user_id: options.ownerUserId,
      plan: options.plan,
    },
    subscription_data: {
      metadata: {
        product_type: SPONSORSHIP_PRODUCT_TYPE,
        listing_id: options.listingUuid,
        user_id: options.ownerUserId,
        plan: options.plan,
      },
    },
  })

  if (!session.url) throw new SponsorshipCheckoutError('Checkout could not be started.', 503)
  return session.url
}