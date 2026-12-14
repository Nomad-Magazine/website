import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'
import type { AddListingBoost } from './directory-add-listing'

export type BoostWaitlistPlan = 'monthly' | 'yearly'

export type BoostWaitlistEntry = {
  id: string
  listing_id: string
  owner_id: string
  preferred_plan: BoostWaitlistPlan
  notified_at: string | null
}

/** Spot opened when active sponsored count is strictly below the cap. */
export function shouldNotifyBoostWaitlistOnSpotOpen(
  activeCountAfter: number,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): boolean {
  return activeCountAfter < maxSpots
}

/** Only rows that have never been emailed about an open spot. */
export function waitlistEntriesPendingNotify<T extends { notified_at: string | null }>(
  entries: T[],
): T[] {
  return entries.filter((entry) => !entry.notified_at)
}

/**
 * Paid-plan checkout sold-out must not auto-join the waitlist.
 * Require the same explicit opt-in checkbox as the free sold-out path.
 */
export function shouldRecordBoostWaitlistOnCheckoutSoldOut(waitlistOptIn: boolean): boolean {
  return waitlistOptIn === true
}

/** When sold-out clears and the wizard was forced to free, restore monthly as the default. */
export function boostPlanAfterSoldOutClears(current: AddListingBoost): AddListingBoost {
  return current === 'free' ? 'monthly' : current
}

export function isBoostWaitlistPlan(value: unknown): value is BoostWaitlistPlan {
  return value === 'monthly' || value === 'yearly'
}
