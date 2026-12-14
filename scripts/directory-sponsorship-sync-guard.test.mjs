import { describe, expect, test } from 'bun:test'
import { OVER_CAP_CANCELED_STATUS } from '../src/utils/directory-boost-cap.ts'
import {
  resolveSponsorshipSyncStatus,
  shouldBlockActiveOverwrite,
  shouldIgnoreForeignSubscriptionEvent,
  shouldSkipSponsorshipUpsert,
} from '../src/utils/directory-sponsorship-sync-guard.ts'

describe('directory sponsorship sync guards', () => {
  test('skips upsert only for the same canceled_over_cap subscription', () => {
    expect(shouldSkipSponsorshipUpsert(OVER_CAP_CANCELED_STATUS, 'sub_old', 'sub_old')).toBe(true)
    expect(shouldSkipSponsorshipUpsert(OVER_CAP_CANCELED_STATUS, 'sub_old', 'sub_new')).toBe(false)
    expect(shouldSkipSponsorshipUpsert('canceled', 'sub_old', 'sub_old')).toBe(false)
    expect(shouldSkipSponsorshipUpsert('active', 'sub_a', 'sub_a')).toBe(false)
  })

  test('preserves canceled_over_cap over late active or deleted payloads for the same sub', () => {
    expect(
      resolveSponsorshipSyncStatus({
        dbStatus: OVER_CAP_CANCELED_STATUS,
        liveStatus: 'active',
        storedSubscriptionId: 'sub_1',
        incomingSubscriptionId: 'sub_1',
      }),
    ).toBe(OVER_CAP_CANCELED_STATUS)
    expect(
      resolveSponsorshipSyncStatus({
        dbStatus: OVER_CAP_CANCELED_STATUS,
        liveStatus: 'canceled',
        storedSubscriptionId: 'sub_1',
        incomingSubscriptionId: 'sub_1',
      }),
    ).toBe(OVER_CAP_CANCELED_STATUS)
    expect(
      resolveSponsorshipSyncStatus({
        dbStatus: OVER_CAP_CANCELED_STATUS,
        liveStatus: 'active',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_new',
      }),
    ).toBe('active')
    expect(resolveSponsorshipSyncStatus({ dbStatus: 'active', liveStatus: 'canceled' })).toBe('canceled')
  })

  test('blocks stale active overwrite only for the same subscription id', () => {
    // Stale event for the canceled subscription — block.
    expect(
      shouldBlockActiveOverwrite({
        dbStatus: 'canceled',
        liveStatus: 'active',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_old',
      }),
    ).toBe(true)
    expect(
      shouldBlockActiveOverwrite({
        dbStatus: OVER_CAP_CANCELED_STATUS,
        liveStatus: 'trialing',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_old',
      }),
    ).toBe(true)

    // Legitimate re-buy with a new subscription id — must write / go live.
    expect(
      shouldBlockActiveOverwrite({
        dbStatus: 'canceled',
        liveStatus: 'active',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_new',
      }),
    ).toBe(false)
    expect(
      shouldBlockActiveOverwrite({
        dbStatus: OVER_CAP_CANCELED_STATUS,
        liveStatus: 'active',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_new',
      }),
    ).toBe(false)

    expect(
      shouldBlockActiveOverwrite({
        dbStatus: 'canceled',
        liveStatus: 'canceled',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_old',
      }),
    ).toBe(false)
    expect(
      shouldBlockActiveOverwrite({
        dbStatus: 'active',
        liveStatus: 'active',
        storedSubscriptionId: 'sub_a',
        incomingSubscriptionId: 'sub_a',
      }),
    ).toBe(false)
  })

  test('late canceled for old subscription after re-buy is ignored (no overwrite/email/waitlist)', () => {
    // Stored row is the paying re-buy (S2). Late deleted/canceled for S1 must be dropped.
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'active',
        liveStatus: 'canceled',
        storedSubscriptionId: 'sub_new',
        incomingSubscriptionId: 'sub_old',
      }),
    ).toBe(true)
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'trialing',
        liveStatus: 'incomplete_expired',
        storedSubscriptionId: 'sub_new',
        incomingSubscriptionId: 'sub_old',
      }),
    ).toBe(true)
    // Same subscription may still process its own canceled event.
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'active',
        liveStatus: 'canceled',
        storedSubscriptionId: 'sub_new',
        incomingSubscriptionId: 'sub_new',
      }),
    ).toBe(false)
  })

  test('old-subscription event while stored row is active is ignored', () => {
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'active',
        liveStatus: 'canceled',
        storedSubscriptionId: 'sub_live',
        incomingSubscriptionId: 'sub_stale',
      }),
    ).toBe(true)
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'trialing',
        liveStatus: 'past_due',
        storedSubscriptionId: 'sub_live',
        incomingSubscriptionId: 'sub_stale',
      }),
    ).toBe(true)
    // A new active/trialing subscription (legitimate re-buy) is not ignored.
    expect(
      shouldIgnoreForeignSubscriptionEvent({
        dbStatus: 'canceled',
        liveStatus: 'active',
        storedSubscriptionId: 'sub_old',
        incomingSubscriptionId: 'sub_new',
      }),
    ).toBe(false)
  })
})
