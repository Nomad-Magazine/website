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

export type BoostAvailabilityPlanOpts = {
  /** True only when the sold-out banner was showing before this availability result. */
  previouslySoldOut: boolean
  /** True when the user chose free via skip / free radio — never override that. */
  explicitFreeChoice: boolean
}

/**
 * When availability resolves as available, restore monthly only on a sold-out → available
 * transition where free was forced by the banner. Never override an explicit free choice,
 * and never change plan when availability was never sold-out (late resolve after skip).
 */
export function boostPlanAfterSoldOutClears(
  current: AddListingBoost,
  opts: BoostAvailabilityPlanOpts,
): AddListingBoost {
  if (!opts.previouslySoldOut || opts.explicitFreeChoice) return current
  return current === 'free' ? 'monthly' : current
}

/** Pure reducer for Boost plan after an availability response (testable wizard state). */
export function applyBoostAvailabilityToPlan(
  state: { boost: AddListingBoost; previouslySoldOut: boolean; explicitFreeChoice: boolean },
  soldOut: boolean,
): { boost: AddListingBoost; previouslySoldOut: boolean; explicitFreeChoice: boolean } {
  if (soldOut) {
    return {
      boost: 'free',
      previouslySoldOut: true,
      explicitFreeChoice: state.explicitFreeChoice,
    }
  }
  return {
    boost: boostPlanAfterSoldOutClears(state.boost, {
      previouslySoldOut: state.previouslySoldOut,
      explicitFreeChoice: state.explicitFreeChoice,
    }),
    previouslySoldOut: false,
    explicitFreeChoice: state.explicitFreeChoice,
  }
}

export function isBoostWaitlistPlan(value: unknown): value is BoostWaitlistPlan {
  return value === 'monthly' || value === 'yearly'
}
