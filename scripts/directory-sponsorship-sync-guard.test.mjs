import { describe, expect, test } from 'bun:test'
import { OVER_CAP_CANCELED_STATUS } from '../src/utils/directory-boost-cap.ts'
import {
  resolveSponsorshipSyncStatus,
  shouldBlockActiveOverwrite,
  shouldSkipSponsorshipUpsert,
} from '../src/utils/directory-sponsorship-sync-guard.ts'

describe('directory sponsorship sync guards', () => {
  test('never upserts over canceled_over_cap', () => {
    expect(shouldSkipSponsorshipUpsert(OVER_CAP_CANCELED_STATUS)).toBe(true)
    expect(shouldSkipSponsorshipUpsert('canceled')).toBe(false)
    expect(shouldSkipSponsorshipUpsert('active')).toBe(false)
  })

  test('preserves canceled_over_cap over late active or deleted payloads', () => {
    expect(
      resolveSponsorshipSyncStatus({ dbStatus: OVER_CAP_CANCELED_STATUS, liveStatus: 'active' }),
    ).toBe(OVER_CAP_CANCELED_STATUS)
    expect(
      resolveSponsorshipSyncStatus({ dbStatus: OVER_CAP_CANCELED_STATUS, liveStatus: 'canceled' }),
    ).toBe(OVER_CAP_CANCELED_STATUS)
    expect(resolveSponsorshipSyncStatus({ dbStatus: 'active', liveStatus: 'canceled' })).toBe('canceled')
  })

  test('blocks stale active overwrite of canceled and canceled_over_cap', () => {
    expect(
      shouldBlockActiveOverwrite({ dbStatus: 'canceled', liveStatus: 'active' }),
    ).toBe(true)
    expect(
      shouldBlockActiveOverwrite({ dbStatus: OVER_CAP_CANCELED_STATUS, liveStatus: 'trialing' }),
    ).toBe(true)
    expect(
      shouldBlockActiveOverwrite({ dbStatus: 'canceled', liveStatus: 'canceled' }),
    ).toBe(false)
    expect(
      shouldBlockActiveOverwrite({ dbStatus: 'active', liveStatus: 'active' }),
    ).toBe(false)
  })
})
