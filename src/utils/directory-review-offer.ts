import type Stripe from 'stripe'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'

/** One-time MediaPath prices (EUR, VAT inclusive). Not secrets — live Stripe price IDs. */
export const REVIEW_BUNDLE_PRICE_ID = 'price_1Uma2wEJuUtwGv3R1rI7ZDRR'
export const REVIEW_PAGE_PRICE_ID = 'price_1Uma34EJuUtwGv3RTjdQfNyW'
export const REVIEW_BUNDLE_AMOUNT_CENTS = 14900
export const REVIEW_PAGE_AMOUNT_CENTS = 12900

export const REVIEW_PRODUCT_TYPE = 'directory_review_page'
export type ReviewOffer = 'review_bundle' | 'review_page'
export type ReviewOfferVariant = ReviewOffer | 'hidden'

export type DirectoryReviewOrder = {
  id: string
  listing_id: string
  user_id: string
  offer: ReviewOffer
  stripe_session_id: string
  payment_intent: string | null
  amount: number
  currency: string
  status: 'paid' | 'awaiting_approval' | 'awaiting_spot' | 'refunded'
  featured_until: string | null
  created_at: string
  updated_at?: string
}

export const REVIEW_OFFER_COPY = {
  heading: 'Get a permanent review page on Nomad Magazine',
  bundleLine: 'Review page + 1 month in a Featured spot — €149 one-time',
  pageLine: 'Review page — €129 one-time',
  benefits: [
    'A permanent, SEO-structured page about your business that stays up after any Spotlight ends',
    'Built to be easy for Google, Bing and AI search tools to read.',
    'A direct link to your website',
  ] as const,
  bundleBenefit: 'Plus 1 month at the top of the directory in a Featured spot',
  finePrint: 'One-time payment, no subscription. Paid placements are labelled as sponsored.',
  button: 'Get my review page',
  dismiss: 'No thanks',
} as const

export function isDirectoryReviewMetadata(metadata: Stripe.Metadata | null | undefined): boolean {
  return metadata?.product_type === REVIEW_PRODUCT_TYPE
}

export function reviewOfferFromMetadata(metadata: Stripe.Metadata | null | undefined): ReviewOffer | null {
  const offer = metadata?.offer
  if (offer === 'review_bundle' || offer === 'review_page') return offer
  return null
}

export function priceIdForReviewOffer(offer: ReviewOffer, env?: {
  bundlePriceId?: string
  pagePriceId?: string
}): string {
  if (offer === 'review_bundle') return env?.bundlePriceId?.trim() || REVIEW_BUNDLE_PRICE_ID
  return env?.pagePriceId?.trim() || REVIEW_PAGE_PRICE_ID
}

export function amountCentsForReviewOffer(offer: ReviewOffer): number {
  return offer === 'review_bundle' ? REVIEW_BUNDLE_AMOUNT_CENTS : REVIEW_PAGE_AMOUNT_CENTS
}

/** Listing already bought a non-refunded review page (any offer). */
export function listingHasReviewPage(
  orders: Array<Pick<DirectoryReviewOrder, 'status'>> | null | undefined,
): boolean {
  return (orders ?? []).some((row) => row.status !== 'refunded')
}

/** Active Boost that blocks the €149 bundle (same rule as product copy). */
export function listingHasActiveBoostForReviewOffer(
  sponsorship: { status: string; current_period_end: string } | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!sponsorship) return false
  if (!['active', 'trialing'].includes(sponsorship.status)) return false
  const end = Date.parse(sponsorship.current_period_end)
  if (Number.isNaN(end)) return false
  return end > nowMs
}

/**
 * Which one-time offer to show (never a third Boost plan option).
 * Bundle when a Sponsored spot is free AND the listing has no active Boost.
 * Otherwise page-only. Hidden if they already bought a review page.
 */
export function selectReviewOfferVariant(options: {
  hasReviewPage: boolean
  hasActiveBoost: boolean
  sponsoredSpotAvailable: boolean
}): ReviewOfferVariant {
  if (options.hasReviewPage) return 'hidden'
  if (options.sponsoredSpotAvailable && !options.hasActiveBoost) return 'review_bundle'
  return 'review_page'
}

/**
 * Confirmation-screen override: right after a Boost payment (before the sponsorship
 * webhook lands) the GET offer may still be review_bundle. Prefer page-only in that state.
 * Server checkout remains authoritative for the final price.
 */
export function reviewOfferAfterBoostPayment(
  apiOffer: ReviewOfferVariant,
  boostJustPaid: boolean,
): ReviewOfferVariant {
  if (!boostJustPaid) return apiOffer
  if (apiOffer === 'review_bundle') return 'review_page'
  return apiOffer
}

export function sponsoredSpotAvailable(
  occupiedCount: number,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  return occupiedCount < maxSpots
}

/** Review featured placements that reserve a Sponsored sales slot (like paid Boost awaiting approval). */
export function reviewOrderCountsTowardSalesCap(
  order: Pick<DirectoryReviewOrder, 'offer' | 'status' | 'featured_until'>,
  nowMs = Date.now(),
): boolean {
  if (order.offer !== 'review_bundle') return false
  if (order.status === 'awaiting_approval') return true
  if (order.status === 'paid' && order.featured_until) {
    const end = Date.parse(order.featured_until)
    return !Number.isNaN(end) && end > nowMs
  }
  return false
}

export function isReviewFeaturedActive(
  order: Pick<DirectoryReviewOrder, 'offer' | 'status' | 'featured_until'>,
  nowMs = Date.now(),
): boolean {
  if (order.offer !== 'review_bundle' || order.status !== 'paid' || !order.featured_until) return false
  const end = Date.parse(order.featured_until)
  return !Number.isNaN(end) && end > nowMs
}

export function addDaysIso(fromMs: number, days: number): string {
  return new Date(fromMs + days * 24 * 60 * 60 * 1000).toISOString()
}

export const REVIEW_FEATURED_DAYS = 30

/**
 * Decide featured status when a review_bundle payment lands.
 * Cap race → awaiting_spot (does not count toward the cap).
 * Pending listing with a free spot → awaiting_approval (counts).
 * Approved listing with a free spot → paid + featured_until.
 */
export function resolveReviewBundleFeaturedState(options: {
  listingApproved: boolean
  spotAvailable: boolean
  nowMs?: number
}): { status: 'paid' | 'awaiting_approval' | 'awaiting_spot'; featured_until: string | null; pendingMention: boolean } {
  const nowMs = options.nowMs ?? Date.now()
  if (!options.spotAvailable) {
    return { status: 'awaiting_spot', featured_until: null, pendingMention: true }
  }
  if (!options.listingApproved) {
    return { status: 'awaiting_approval', featured_until: null, pendingMention: false }
  }
  return {
    status: 'paid',
    featured_until: addDaysIso(nowMs, REVIEW_FEATURED_DAYS),
    pendingMention: false,
  }
}

/** Activate featured month once a spot is free and the listing is approved. */
export function activateReviewFeaturedFromPending(nowMs = Date.now()): {
  status: 'paid'
  featured_until: string
} {
  return { status: 'paid', featured_until: addDaysIso(nowMs, REVIEW_FEATURED_DAYS) }
}

export function shouldRefundReviewOrderOnReject(
  hadPublished: boolean,
  order: Pick<DirectoryReviewOrder, 'status'> | null | undefined,
): boolean {
  if (hadPublished) return false
  if (!order) return false
  return order.status === 'paid' || order.status === 'awaiting_approval' || order.status === 'awaiting_spot'
}

export function checkoutSessionMatchesReviewOwner(
  session: { metadata?: Stripe.Metadata | null } | null | undefined,
  userId: string,
  listingId: string,
): boolean {
  if (!session || !userId || !listingId) return false
  if (!isDirectoryReviewMetadata(session.metadata)) return false
  if (session.metadata?.user_id !== userId) return false
  if (session.metadata?.listing_id !== listingId) return false
  return true
}

export function listingEligibleForReviewCheckout(
  listing: { owner_id: string; status: string; published: unknown } | null | undefined,
  userId: string,
): { ok: true } | { ok: false; error: string; status: number } {
  if (!listing || listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  const approvedLive = Boolean(listing.published) && listing.status === 'approved'
  const pendingOwned = listing.status === 'pending'
  if (!approvedLive && !pendingOwned) {
    return { ok: false, error: 'Only pending or published listings you own can buy a review page.', status: 400 }
  }
  return { ok: true }
}
