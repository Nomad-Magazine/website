export type SponsorshipPlan = 'monthly' | 'yearly'

export type DirectorySponsorship = {
  listing_id: string
  user_id: string
  stripe_customer_id: string
  stripe_subscription_id: string
  status: string
  current_period_end: string
  plan: SponsorshipPlan
  created_at: string
  updated_at: string
}

import type Stripe from 'stripe'

export const SPONSORSHIP_PRODUCT_TYPE = 'directory_sponsorship'

export function isDirectorySponsorshipMetadata(metadata: Stripe.Metadata | null | undefined): boolean {
  return metadata?.product_type === SPONSORSHIP_PRODUCT_TYPE
}

type SubscriptionItemPeriod = Stripe.SubscriptionItem & { current_period_end?: number }

export function subscriptionPeriodEndUnix(subscription: Stripe.Subscription): number {
  const items = subscription.items?.data ?? []
  if (!items.length) throw new Error('Stripe subscription has no items')
  const ends = items
    .map((item) => (item as SubscriptionItemPeriod).current_period_end)
    .filter((value): value is number => typeof value === 'number' && value > 0)
  if (!ends.length) throw new Error('Stripe subscription items missing current_period_end')
  return Math.max(...ends)
}

const BLOCKING_SPONSORSHIP_STATUSES = new Set(['active', 'trialing', 'incomplete'])

export function hasBlockingSponsorship(
  row: Pick<DirectorySponsorship, 'status' | 'current_period_end'> | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!row || !BLOCKING_SPONSORSHIP_STATUSES.has(row.status)) return false
  if (row.status === 'incomplete') return true
  return isSponsorshipActive(row, nowMs)
}

/** Listings eligible for Boost checkout: owner-owned, pending review or already approved+published. */
export function listingEligibleForBoostCheckout(
  listing: { owner_id: string; status: string; published: unknown } | null | undefined,
  userId: string,
): { ok: true } | { ok: false; error: string; status: number } {
  if (!listing || listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  const approvedLive = Boolean(listing.published) && listing.status === 'approved'
  const pendingOwned = listing.status === 'pending'
  if (!approvedLive && !pendingOwned) {
    return { ok: false, error: 'Only pending or published listings you own can be sponsored.', status: 400 }
  }
  return { ok: true }
}

/** Hard sold-out for sales: 4 paid slots already taken (incl. pending-approval). */
export function sponsoredSpotsSoldOut(activeCount: number, maxSpots = 4): boolean {
  return activeCount >= maxSpots
}

/** True when an explicit admin Reject should cancel+refund a brand-new listing's paid Boost. */
export function shouldRefundBoostOnReject(
  hadPublished: boolean,
  sponsorship: Pick<DirectorySponsorship, 'status' | 'current_period_end'> | null | undefined,
): boolean {
  if (hadPublished) return false
  if (!sponsorship) return false
  return isSponsorshipActive(sponsorship) || sponsorship.status === 'incomplete' || sponsorship.status === 'past_due'
}

export type BoostAdminBadge = 'paid' | 'unpaid' | 'refunded' | null

export function boostAdminBadge(
  boostPlan: string | null | undefined,
  sponsorship: Pick<DirectorySponsorship, 'status' | 'current_period_end'> | null | undefined,
): BoostAdminBadge {
  const plan = (boostPlan || 'free').toLowerCase()
  if (plan !== 'monthly' && plan !== 'yearly') return null
  if (!sponsorship) return 'unpaid'
  if (sponsorship.status === 'canceled') return 'refunded'
  if (isSponsorshipActive(sponsorship) || sponsorship.status === 'incomplete' || sponsorship.status === 'past_due') {
    return 'paid'
  }
  if (sponsorship.status === 'unpaid') return 'unpaid'
  return 'unpaid'
}

export function isSponsorshipActive(row: Pick<DirectorySponsorship, 'status' | 'current_period_end'>, nowMs = Date.now()): boolean {
  if (!['active', 'trialing'].includes(row.status)) return false
  const end = Date.parse(row.current_period_end)
  if (Number.isNaN(end)) return false
  return end > nowMs
}

export function sponsorshipPlanFromPrice(
  priceId: string,
  monthlyPriceId: string | undefined,
  yearlyPriceId: string | undefined,
): SponsorshipPlan | null {
  if (monthlyPriceId && priceId === monthlyPriceId) return 'monthly'
  if (yearlyPriceId && priceId === yearlyPriceId) return 'yearly'
  return null
}