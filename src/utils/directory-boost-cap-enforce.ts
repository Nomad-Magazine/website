import {
  isOverCapCanceledStatus,
  OVER_CAP_CANCELED_STATUS,
  rankSponsoredSalesByCreated,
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

export type CapEnforceResult = {
  overCap: boolean
  refunded?: boolean
  skipped?: boolean
  /** Subscriptions canceled in this pass (including idempotent retries). */
  canceledSubscriptionIds?: string[]
}

/**
 * After every sponsorship upsert/sync, re-rank ALL active/trialing sales by Stripe
 * Subscription.created (ties by sub id). Cancel+refund every row beyond the first N.
 * Never touches the kept top-N. Idempotent: already-marked rows get cancel retry only (no second email).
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
): Promise<CapEnforceResult> {
  const maxSpots = options.maxSpots ?? SPOTLIGHT_MAX_SPONSORED
  const canceledSubscriptionIds: string[] = []

  const existingStatus = await options.store.loadRowStatus(options.listingId, options.subscriptionId)
  let currentAlreadyMarked = isOverCapCanceledStatus(existingStatus)
  if (currentAlreadyMarked) {
    const retry = await cancelThenMaybeRefund(stripe, options.subscriptionId)
    if (!retry.ok) throw new Error(retry.error || 'Stripe cancel failed on over-cap retry.')
    canceledSubscriptionIds.push(options.subscriptionId)
  }

  const capRows = await options.store.loadCapRows()
  const { excess } = rankSponsoredSalesByCreated(capRows, maxSpots)

  let currentRefunded: boolean | undefined
  let currentGotFullCancel = false

  for (const row of excess) {
    const rowStatus = await options.store.loadRowStatus(row.listing_id, row.stripe_subscription_id)
    if (isOverCapCanceledStatus(rowStatus)) {
      const retry = await cancelThenMaybeRefund(stripe, row.stripe_subscription_id)
      if (!retry.ok) throw new Error(retry.error || 'Stripe cancel failed on over-cap retry.')
      if (!canceledSubscriptionIds.includes(row.stripe_subscription_id)) {
        canceledSubscriptionIds.push(row.stripe_subscription_id)
      }
      if (row.stripe_subscription_id === options.subscriptionId) {
        currentAlreadyMarked = true
        currentRefunded = retry.refunded
      }
      continue
    }

    const result = await cancelThenMaybeRefund(stripe, row.stripe_subscription_id)
    if (!result.ok) {
      throw new Error(result.error || 'Stripe cancel failed for over-cap sponsorship.')
    }

    await options.store.markOverCapCanceled(row.listing_id, row.stripe_subscription_id)
    await options.store.clearBoostPlan(row.listing_id)
    canceledSubscriptionIds.push(row.stripe_subscription_id)

    const title =
      row.title?.trim() ||
      (row.listing_id === options.listingId ? options.title?.trim() : '') ||
      'Your listing'
    const userId = row.user_id || (row.listing_id === options.listingId ? options.userId : '')
    if (userId) {
      await options.mailer.notifyOwner({
        ownerId: userId,
        title,
        refunded: result.refunded,
        origin: options.origin,
      })
    }
    await options.mailer.notifyAdmin({
      title,
      listingId: row.listing_id,
      refunded: result.refunded,
      origin: options.origin,
    })

    if (row.stripe_subscription_id === options.subscriptionId) {
      currentGotFullCancel = true
      currentRefunded = result.refunded
      currentAlreadyMarked = false
    }
  }

  const currentWasExcess =
    currentGotFullCancel ||
    currentAlreadyMarked ||
    excess.some((row) => row.stripe_subscription_id === options.subscriptionId)

  if (!currentWasExcess && !currentAlreadyMarked) {
    return { overCap: false, canceledSubscriptionIds }
  }

  if (currentAlreadyMarked && !currentGotFullCancel) {
    return {
      overCap: true,
      refunded: currentRefunded,
      skipped: true,
      canceledSubscriptionIds,
    }
  }

  return {
    overCap: true,
    refunded: currentRefunded,
    canceledSubscriptionIds,
  }
}

export { OVER_CAP_CANCELED_STATUS }
