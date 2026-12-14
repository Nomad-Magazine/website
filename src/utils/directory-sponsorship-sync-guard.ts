import { isOverCapCanceledStatus, OVER_CAP_CANCELED_STATUS } from './directory-boost-cap'

/**
 * Guard against stale/out-of-order Stripe webhook payloads for directory sponsorships.
 * Callers re-fetch the Subscription from Stripe when a client is available; these helpers
 * preserve app-owned markers the event stream must never clobber.
 */

/** Never upsert over `canceled_over_cap` — that marker is ours, not Stripe's. */
export function shouldSkipSponsorshipUpsert(dbStatus: string | null | undefined): boolean {
  return isOverCapCanceledStatus(dbStatus)
}

/**
 * Status to persist / report after sync. Preserves `canceled_over_cap` even when a late
 * created/updated/deleted payload would write `canceled` or `active`.
 */
export function resolveSponsorshipSyncStatus(options: {
  dbStatus: string | null | undefined
  liveStatus: string
}): string {
  if (isOverCapCanceledStatus(options.dbStatus)) return OVER_CAP_CANCELED_STATUS
  return options.liveStatus
}

/**
 * Block writing active/trialing when the DB row is already terminal (`canceled` or
 * `canceled_over_cap`). Prevents a late created/updated event from resurrecting a canceled sale.
 * When the live (re-fetched) status is also terminal, upsert may proceed.
 */
export function shouldBlockActiveOverwrite(options: {
  dbStatus: string | null | undefined
  liveStatus: string
}): boolean {
  const liveActive = options.liveStatus === 'active' || options.liveStatus === 'trialing'
  if (!liveActive) return false
  if (isOverCapCanceledStatus(options.dbStatus)) return true
  if (options.dbStatus === 'canceled') return true
  return false
}

export { OVER_CAP_CANCELED_STATUS, isOverCapCanceledStatus }
