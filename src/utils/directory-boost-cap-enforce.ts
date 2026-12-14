import {
  isOverCapCanceledStatus,
  OVER_CAP_CANCELED_STATUS,
  subscriptionExceedsSponsoredSalesCap,
  type CapRankRow,
} from './directory-boost-cap'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'
import { cancelThenMaybeRefund, type StripeCancelRefundClient } from './directory-sponsorship-refund-core'

export type CapEnforceStore = {
  loadCapRows: () => Promise<CapRankRow[]>
  loadRowStatus: (listingId: string, subscriptionId: string) => Promise<string | null>
  markOverCapCanceled: (listingId: string, subscriptionId: string) => Promise<void>
  clearBoostPlan: (listingId: string) => Promise<void>
}

export type CapEnforceMailer = {
  notifyOwner: (options: {
    ownerId: string
    title: string
    refunded: boolean
    origin?: string
  }) => Promise<unknown>
  notifyAdmin: (options: {
    title: string
    listingId: string
    refunded: boolean
    origin?: string
  }) => Promise<unknown>
}

/**
 * Cancel Stripe first; only then mark `canceled_over_cap` and email once.
 * Visibility: over-cap rows never stay `active`/`trialing` after a successful cancel,
 * and sync refuses to resurrect `canceled_over_cap` from a later active webhook payload.
 * Ranking by Stripe Subscription.created ensures renewals of top-N spots are never refunded.
 */
export async function enforceSponsoredSalesCapAfterUpsert(
  stripe: StripeCancelRefundClient,
  options: {
    listingId: string
    userId: string
    subscriptionId: string
    title?: string
    origin?: string
    maxSpots?: number
    store: CapEnforceStore
    mailer: CapEnforceMailer
  },
): Promise<{ overCap: boolean; refunded?: boolean; skipped?: boolean }> {
  const maxSpots = options.maxSpots ?? SPOTLIGHT_MAX_SPONSORED

  const existingStatus = await options.store.loadRowStatus(options.listingId, options.subscriptionId)
  if (isOverCapCanceledStatus(existingStatus)) {
    const retry = await cancelThenMaybeRefund(stripe, options.subscriptionId)
    if (!retry.ok) throw new Error(retry.error || 'Stripe cancel failed on over-cap retry.')
    return { overCap: true, refunded: retry.refunded, skipped: true }
  }

  const capRows = await options.store.loadCapRows()
  if (!subscriptionExceedsSponsoredSalesCap(capRows, options.subscriptionId, maxSpots)) {
    return { overCap: false }
  }

  const result = await cancelThenMaybeRefund(stripe, options.subscriptionId)
  if (!result.ok) {
    throw new Error(result.error || 'Stripe cancel failed for over-cap sponsorship.')
  }

  await options.store.markOverCapCanceled(options.listingId, options.subscriptionId)
  await options.store.clearBoostPlan(options.listingId)

  const title = options.title?.trim() || 'Your listing'
  await options.mailer.notifyOwner({
    ownerId: options.userId,
    title,
    refunded: result.refunded,
    origin: options.origin,
  })
  await options.mailer.notifyAdmin({
    title,
    listingId: options.listingId,
    refunded: result.refunded,
    origin: options.origin,
  })

  return { overCap: true, refunded: result.refunded }
}

export { OVER_CAP_CANCELED_STATUS }
