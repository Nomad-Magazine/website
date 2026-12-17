import type Stripe from 'stripe'

/**
 * Test 1 — one-time publish fee for NEW listings in crowded categories.
 * Flip `enabled` to turn the test off without rewriting the form/checkout.
 */
export const DIRECTORY_PUBLISH_FEE_CONFIG = {
  /** Master switch for the paid-conversion test. */
  enabled: true,
  /** EUR cents (19.00 EUR). */
  amountCents: 1900,
  currency: 'eur' as const,
  /** Exact category labels from DIRECTORY_CATEGORIES / the add-listing select. */
  gatedCategories: ['eSim', 'TravelTech', 'Software', 'App'] as const,
} as const

export type PublishFeeGatedCategory = (typeof DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories)[number]

export const PUBLISH_FEE_PRODUCT_TYPE = 'directory_publish_fee'

export const PUBLISH_FEE_COPY = {
  noticeHeading: 'Publishing fee for this category',
  noticeBody:
    'This category is crowded. Publishing a new listing here is a one-time €19 fee. You pay securely with Stripe after confirming your email. We review every listing before it goes live — no guaranteed traffic, ranking, or indexing.',
  noticeShort: 'One-time €19 to publish in this category. Reviewed before it goes live.',
  heroFree: 'List your business in the Nomad Directory. It takes about 3 minutes and listing is free. Every listing is reviewed before it goes live.',
  heroGated:
    'List your business in the Nomad Directory. It takes about 3 minutes. Publishing in some crowded categories is a one-time €19 fee; other categories stay free. Every listing is reviewed before it goes live.',
  consolePayHeading: 'Pay the €19 publish fee to submit for review',
  consolePayButton: 'Pay €19 to submit',
  adminBadgePaid: 'Publish fee paid',
  adminBadgeRefunded: 'Publish fee refunded',
} as const

export type DirectoryPublishFeeOrder = {
  id: string
  listing_id: string
  user_id: string
  stripe_session_id: string
  payment_intent: string | null
  amount: number
  currency: string
  category: string
  status: 'paid' | 'refunded'
  created_at: string
  updated_at?: string
}

/** True when the test is on and this category label is gated. */
export function isPublishFeeGatedCategory(
  category: string | null | undefined,
  config: Pick<typeof DIRECTORY_PUBLISH_FEE_CONFIG, 'enabled' | 'gatedCategories'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  if (!config.enabled) return false
  const label = String(category || '').trim()
  return (config.gatedCategories as readonly string[]).includes(label)
}

/**
 * New listings only. Edits / legacy published rows are never charged.
 * `isNewListing` means no prior published version and this is a create (or unpublished draft awaiting first review).
 */
export function requiresPublishFee(options: {
  category: string | null | undefined
  isNewListing: boolean
  hadPublished?: boolean
  config?: Pick<typeof DIRECTORY_PUBLISH_FEE_CONFIG, 'enabled' | 'gatedCategories'>
}): boolean {
  if (options.hadPublished) return false
  if (!options.isNewListing) return false
  return isPublishFeeGatedCategory(options.category, options.config ?? DIRECTORY_PUBLISH_FEE_CONFIG)
}

export function isDirectoryPublishFeeMetadata(metadata: Stripe.Metadata | null | undefined): boolean {
  return metadata?.product_type === PUBLISH_FEE_PRODUCT_TYPE
}

export function publishFeeAmountCents(
  config: Pick<typeof DIRECTORY_PUBLISH_FEE_CONFIG, 'amountCents'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): number {
  return config.amountCents
}

export function shouldRefundPublishFeeOnReject(
  hadPublished: boolean,
  order: Pick<DirectoryPublishFeeOrder, 'status'> | null | undefined,
): boolean {
  if (hadPublished) return false
  if (!order) return false
  return order.status === 'paid'
}

export function publishFeeAdminBadge(
  order: Pick<DirectoryPublishFeeOrder, 'status'> | null | undefined,
): 'paid' | 'refunded' | null {
  if (!order) return null
  if (order.status === 'paid') return 'paid'
  if (order.status === 'refunded') return 'refunded'
  return null
}

export function checkoutSessionMatchesPublishFeeOwner(
  session: { metadata?: Stripe.Metadata | null } | null | undefined,
  userId: string,
  listingId: string,
): boolean {
  if (!session || !userId || !listingId) return false
  if (!isDirectoryPublishFeeMetadata(session.metadata)) return false
  if (session.metadata?.user_id !== userId) return false
  if (session.metadata?.listing_id !== listingId) return false
  return true
}

export function listingEligibleForPublishFeeCheckout(
  listing: {
    owner_id: string
    status: string
    published: unknown
    awaiting_publish_fee?: boolean | null
  } | null | undefined,
  userId: string,
): { ok: true } | { ok: false; error: string; status: number } {
  if (!listing || listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  if (listing.published) return { ok: false, error: 'Published listings do not pay a publish fee.', status: 400 }
  if (listing.status !== 'draft' && listing.status !== 'pending') {
    return { ok: false, error: 'Only draft listings awaiting payment can check out.', status: 400 }
  }
  if (listing.awaiting_publish_fee === false && listing.status === 'pending') {
    return { ok: false, error: 'This listing is already in review.', status: 400 }
  }
  return { ok: true }
}

/** Stripe Checkout line item — prefer env price id; otherwise inline price_data (test-friendly). */
export function publishFeeCheckoutLineItem(options: {
  priceId?: string | null
  amountCents?: number
  currency?: string
}): Stripe.Checkout.SessionCreateParams.LineItem {
  const amount = options.amountCents ?? DIRECTORY_PUBLISH_FEE_CONFIG.amountCents
  const currency = options.currency ?? DIRECTORY_PUBLISH_FEE_CONFIG.currency
  const priceId = options.priceId?.trim()
  if (priceId && !/_PLACEHOLDER$/i.test(priceId)) {
    return { price: priceId, quantity: 1 }
  }
  return {
    quantity: 1,
    price_data: {
      currency,
      unit_amount: amount,
      product_data: {
        name: 'Nomad Directory publish fee',
        description: 'One-time fee to submit a new listing in a crowded category for review',
      },
    },
  }
}
