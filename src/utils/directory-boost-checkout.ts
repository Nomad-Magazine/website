import type Stripe from 'stripe'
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

/** True when Stripe Checkout session shows a completed/paid subscription payment. */
export function checkoutSessionPaymentConfirmed(
  session: Pick<Stripe.Checkout.Session, 'payment_status' | 'status'> | null | undefined,
): boolean {
  if (!session) return false
  if (session.payment_status === 'paid') return true
  if (session.status === 'complete' && session.payment_status === 'no_payment_required') return true
  return false
}
