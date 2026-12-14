import { describe, expect, test } from 'bun:test'
import {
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

  test('sold-out clear restores monthly default, not yearly', () => {
    expect(boostPlanAfterSoldOutClears('free')).toBe('monthly')
    expect(boostPlanAfterSoldOutClears('monthly')).toBe('monthly')
    expect(boostPlanAfterSoldOutClears('yearly')).toBe('yearly')
  })
})
