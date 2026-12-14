import { isOverCapCanceledStatus, OVER_CAP_CANCELED_STATUS } from './directory-boost-cap'

/**
 * Guard against stale/out-of-order Stripe webhook payloads for directory sponsorships.
 * Callers re-fetch the Subscription from Stripe when a client is available; these helpers
 * preserve app-owned markers the event stream must never clobber for the SAME subscription.
 * A new subscription id (legitimate re-buy after cancel / over-cap) must always be allowed to write.
 */

function isSameSubscription(
  storedSubscriptionId: string | null | undefined,
  incomingSubscriptionId: string | null | undefined,
): boolean {
  const stored = storedSubscriptionId?.trim() || ''
  const incoming = incomingSubscriptionId?.trim() || ''
  return Boolean(stored && incoming && stored === incoming)
}

/**
 * Skip upsert only for the same over-cap subscription (idempotent cancel retry).
 * A new subscription id after `canceled_over_cap` must upsert and be ranked against the live cap.
 */
export function shouldSkipSponsorshipUpsert(
  dbStatus: string | null | undefined,
  storedSubscriptionId?: string | null,
  incomingSubscriptionId?: string | null,
): boolean {
  if (!isOverCapCanceledStatus(dbStatus)) return false
  return isSameSubscription(storedSubscriptionId, incomingSubscriptionId)
}

/**
 * Status to persist / report after sync. Preserves `canceled_over_cap` for the same
 * subscription even when a late created/updated/deleted payload would write something else.
 * A different (new) subscription id is not bound by the old marker.
 */
export function resolveSponsorshipSyncStatus(options: {
  dbStatus: string | null | undefined
  liveStatus: string
  storedSubscriptionId?: string | null
  incomingSubscriptionId?: string | null
}): string {
  if (
    isOverCapCanceledStatus(options.dbStatus) &&
    isSameSubscription(options.storedSubscriptionId, options.incomingSubscriptionId)
  ) {
    return OVER_CAP_CANCELED_STATUS
  }
  return options.liveStatus
}

/**
 * Block writing active/trialing only when the event is for the SAME stored subscription
 * that is already terminal (`canceled` or `canceled_over_cap`). Prevents a late event from
 * resurrecting that sale. A new subscription id (re-buy) must never be blocked.
 */
export function shouldBlockActiveOverwrite(options: {
  dbStatus: string | null | undefined
  liveStatus: string
  storedSubscriptionId?: string | null
  incomingSubscriptionId?: string | null
}): boolean {
  if (!isSameSubscription(options.storedSubscriptionId, options.incomingSubscriptionId)) {
    return false
  }
  const liveActive = options.liveStatus === 'active' || options.liveStatus === 'trialing'
  if (!liveActive) return false
  if (isOverCapCanceledStatus(options.dbStatus)) return true
  if (options.dbStatus === 'canceled') return true
  return false
}

export { OVER_CAP_CANCELED_STATUS, isOverCapCanceledStatus }
