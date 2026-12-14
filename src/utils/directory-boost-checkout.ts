import type Stripe from 'stripe'
import { isDirectorySponsorshipMetadata } from './directory-sponsorship'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'

/** Statuses that consume a Sponsored sales slot (including paid-but-pending-approval). */
const CAP_STATUSES = new Set(['active', 'trialing'])

export function countsTowardSponsoredSalesCap(status: string): boolean {
  return CAP_STATUSES.has(status)
}

export function sponsoredSalesCapReached(
  rows: Array<{ status: string }> | null | undefined,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  const count = (rows ?? []).filter((row) => countsTowardSponsoredSalesCap(row.status)).length
  return count >= maxSpots
}

/** After inserting/upserting this subscription, total active+trialing above the cap means this sale is excess. */
export function sponsorshipCountOverSalesCap(
  totalActiveOrTrialing: number,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  return totalActiveOrTrialing > maxSpots
}

/**
 * Approving this listing would surface a Sponsored card when live sponsored slots are already full.
 * `liveSponsoredCount` = approved+published listings that already have an active/trialing sponsorship
 * (does not include the pending listing being reviewed).
 */
export function approvingWouldExceedLiveSponsoredCap(
  liveSponsoredCount: number,
  listingHasActiveBoost: boolean,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  return listingHasActiveBoost && liveSponsoredCount >= maxSpots
}

/** True when Stripe Checkout session shows a completed/paid subscription payment. */
export function checkoutSessionPaymentConfirmed(
  session: Pick<Stripe.Checkout.Session, 'payment_status' | 'status'> | null | undefined,
): boolean {
  if (!session) return false
  if (session.payment_status === 'paid') return true
  if (session.status === 'complete' && session.payment_status === 'no_payment_required') return true
  return false
}

/** Session belongs to this signed-in user and listing (required metadata). */
export function checkoutSessionMatchesOwner(
  session: { metadata?: Stripe.Metadata | null } | null | undefined,
  userId: string,
  listingId: string,
): boolean {
  if (!session || !userId || !listingId) return false
  if (!isDirectorySponsorshipMetadata(session.metadata)) return false
  if (session.metadata?.user_id !== userId) return false
  if (session.metadata?.listing_id !== listingId) return false
  return true
}
