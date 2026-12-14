import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'

/** Status written after an over-cap cancel+refund so retries stay idempotent. */
export const OVER_CAP_CANCELED_STATUS = 'canceled_over_cap'

export type CapRankRow = {
  listing_id: string
  stripe_subscription_id: string
  /** Stripe Subscription.created (unix seconds). Falls back to DB created_at when missing. */
  subscription_created: number
  /** Owner id for over-cap emails when canceling excess rows (optional in pure rank tests). */
  user_id?: string
  /** Listing title for over-cap emails (optional). */
  title?: string
}

/**
 * Oldest subscription.created first; ties broken by subscription id.
 * Only ranks beyond `maxSpots` are excess (refund candidates).
 */
export function rankSponsoredSalesByCreated(
  rows: CapRankRow[],
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): { kept: CapRankRow[]; excess: CapRankRow[] } {
  const sorted = [...rows].sort((a, b) => {
    if (a.subscription_created !== b.subscription_created) {
      return a.subscription_created - b.subscription_created
    }
    return a.stripe_subscription_id.localeCompare(b.stripe_subscription_id)
  })
  return {
    kept: sorted.slice(0, maxSpots),
    excess: sorted.slice(maxSpots),
  }
}

/** True when this subscription is outside the kept top-N by creation time. */
export function subscriptionExceedsSponsoredSalesCap(
  rows: CapRankRow[],
  subscriptionId: string,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  const { excess } = rankSponsoredSalesByCreated(rows, maxSpots)
  return excess.some((row) => row.stripe_subscription_id === subscriptionId)
}

export function isOverCapCanceledStatus(status: string | null | undefined): boolean {
  return status === OVER_CAP_CANCELED_STATUS
}
