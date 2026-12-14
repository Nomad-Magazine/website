import { describe, expect, test } from 'bun:test'
import {
  applyBoostAvailabilityToPlan,
  boostPlanAfterSoldOutClears,
  shouldNotifyBoostWaitlistOnSpotOpen,
  shouldRecordBoostWaitlistOnCheckoutSoldOut,
  waitlistEntriesPendingNotify,
} from '../src/utils/directory-boost-waitlist.ts'

describe('boost waitlist helpers', () => {
  test('notifies only when active count drops below the cap', () => {
    expect(shouldNotifyBoostWaitlistOnSpotOpen(4)).toBe(false)
    expect(shouldNotifyBoostWaitlistOnSpotOpen(3)).toBe(true)
    expect(shouldNotifyBoostWaitlistOnSpotOpen(0)).toBe(true)
  })

  test('pending notify skips already-notified rows', () => {
    const pending = waitlistEntriesPendingNotify([
      { id: 'a', notified_at: null },
      { id: 'b', notified_at: '2026-12-14T00:00:00.000Z' },
      { id: 'c', notified_at: null },
    ])
    expect(pending.map((e) => e.id)).toEqual(['a', 'c'])
  })

  test('checkout sold-out never auto-records waitlist without opt-in', () => {
    expect(shouldRecordBoostWaitlistOnCheckoutSoldOut(false)).toBe(false)
    expect(shouldRecordBoostWaitlistOnCheckoutSoldOut(true)).toBe(true)
  })

  test('sold-out → available restores monthly only when free was forced by the banner', () => {
    expect(
      boostPlanAfterSoldOutClears('free', { previouslySoldOut: true, explicitFreeChoice: false }),
    ).toBe('monthly')
    expect(
      boostPlanAfterSoldOutClears('monthly', { previouslySoldOut: true, explicitFreeChoice: false }),
    ).toBe('monthly')
    expect(
      boostPlanAfterSoldOutClears('yearly', { previouslySoldOut: true, explicitFreeChoice: false }),
    ).toBe('yearly')
  })

  test('free stays free when availability resolves late (never was sold-out)', () => {
    // User clicked "Continue with a free listing instead" before the ~1s availability call returned.
    const afterSkip = {
      boost: /** @type {'free'} */ ('free'),
      previouslySoldOut: false,
      explicitFreeChoice: true,
    }
    const lateAvailable = applyBoostAvailabilityToPlan(afterSkip, false)
    expect(lateAvailable.boost).toBe('free')
    expect(lateAvailable.explicitFreeChoice).toBe(true)
    expect(lateAvailable.previouslySoldOut).toBe(false)

    expect(
      boostPlanAfterSoldOutClears('free', { previouslySoldOut: false, explicitFreeChoice: true }),
    ).toBe('free')
    expect(
      boostPlanAfterSoldOutClears('free', { previouslySoldOut: false, explicitFreeChoice: false }),
    ).toBe('free')
  })

  test('sold-out → available does not restore monthly if the user explicitly picked free', () => {
    const forced = applyBoostAvailabilityToPlan(
      { boost: 'monthly', previouslySoldOut: false, explicitFreeChoice: false },
      true,
    )
    expect(forced).toEqual({ boost: 'free', previouslySoldOut: true, explicitFreeChoice: false })

    const explicitFreeWhileSoldOut = { ...forced, explicitFreeChoice: true }
    const reopened = applyBoostAvailabilityToPlan(explicitFreeWhileSoldOut, false)
    expect(reopened.boost).toBe('free')
    expect(reopened.previouslySoldOut).toBe(false)
    expect(reopened.explicitFreeChoice).toBe(true)

    expect(
      boostPlanAfterSoldOutClears('free', { previouslySoldOut: true, explicitFreeChoice: true }),
    ).toBe('free')
  })

  test('Back keeps free after an explicit free choice (revisit Boost while available)', () => {
    // Skip → verify, then Back to Boost: availability still available; free must stay selected.
    let planState = {
      boost: /** @type {'free'} */ ('free'),
      previouslySoldOut: false,
      explicitFreeChoice: true,
    }
    planState = applyBoostAvailabilityToPlan(planState, false)
    expect(planState.boost).toBe('free')

    // Same as renderStep calling refresh again on Back.
    planState = applyBoostAvailabilityToPlan(planState, false)
    expect(planState.boost).toBe('free')
    expect(planState.explicitFreeChoice).toBe(true)
  })
})
