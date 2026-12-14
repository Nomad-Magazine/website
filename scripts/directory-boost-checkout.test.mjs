import { describe, expect, test } from 'bun:test'
import {
  approvingWouldExceedLiveSponsoredCap,
  checkoutSessionMatchesOwner,
  checkoutSessionPaymentConfirmed,
  countsTowardSponsoredSalesCap,
  sponsorshipCountOverSalesCap,
  sponsoredSalesCapReached,
} from '../src/utils/directory-boost-checkout.ts'
import { cancelThenMaybeRefund, resolveRefundTarget } from '../src/utils/directory-sponsorship-refund-core.ts'
import { SPONSORSHIP_PRODUCT_TYPE } from '../src/utils/directory-sponsorship.ts'

describe('sponsored sales cap', () => {
  test('only active and trialing count', () => {
    expect(countsTowardSponsoredSalesCap('active')).toBe(true)
    expect(countsTowardSponsoredSalesCap('trialing')).toBe(true)
    expect(countsTowardSponsoredSalesCap('incomplete')).toBe(false)
    expect(countsTowardSponsoredSalesCap('canceled')).toBe(false)
  })

  test('hard cap at 4 including pending-approval paid rows', () => {
    const rows = [{ status: 'active' }, { status: 'trialing' }, { status: 'active' }, { status: 'trialing' }]
    expect(sponsoredSalesCapReached(rows.slice(0, 3))).toBe(false)
    expect(sponsoredSalesCapReached(rows)).toBe(true)
    expect(sponsoredSalesCapReached([...rows, { status: 'incomplete' }])).toBe(true)
  })

  test('over-cap after insert when total exceeds 4', () => {
    expect(sponsorshipCountOverSalesCap(4)).toBe(false)
    expect(sponsorshipCountOverSalesCap(5)).toBe(true)
  })

  test('approve blocked when live sponsored slots are full', () => {
    expect(approvingWouldExceedLiveSponsoredCap(4, true)).toBe(true)
    expect(approvingWouldExceedLiveSponsoredCap(3, true)).toBe(false)
    expect(approvingWouldExceedLiveSponsoredCap(4, false)).toBe(false)
  })
})

describe('checkoutSessionPaymentConfirmed', () => {
  test('requires paid or no_payment_required complete', () => {
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'paid', status: 'complete' })).toBe(true)
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'unpaid', status: 'open' })).toBe(false)
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'no_payment_required', status: 'complete' })).toBe(true)
    expect(checkoutSessionPaymentConfirmed(null)).toBe(false)
  })
})

describe('checkoutSessionMatchesOwner', () => {
  test('requires sponsorship metadata, user_id and listing_id', () => {
    const meta = {
      product_type: SPONSORSHIP_PRODUCT_TYPE,
      user_id: 'u1',
      listing_id: '11111111-1111-4111-8111-111111111111',
    }
    expect(checkoutSessionMatchesOwner({ metadata: meta }, 'u1', '11111111-1111-4111-8111-111111111111')).toBe(true)
    expect(checkoutSessionMatchesOwner({ metadata: meta }, 'u2', '11111111-1111-4111-8111-111111111111')).toBe(false)
    expect(checkoutSessionMatchesOwner({ metadata: meta }, 'u1', '22222222-2222-4222-8222-222222222222')).toBe(false)
    expect(checkoutSessionMatchesOwner({ metadata: { user_id: 'u1', listing_id: meta.listing_id } }, 'u1', meta.listing_id)).toBe(false)
    expect(checkoutSessionMatchesOwner(null, 'u1', meta.listing_id)).toBe(false)
  })
})

describe('resolveRefundTarget', () => {
  test('refunds only paid invoices with a charge or payment_intent', () => {
    expect(resolveRefundTarget({ status: 'open', amount_paid: 0, payment_intent: 'pi_x' })).toBeNull()
    expect(resolveRefundTarget({ status: 'paid', payment_intent: 'pi_1' })).toEqual({
      kind: 'payment_intent',
      id: 'pi_1',
    })
    expect(resolveRefundTarget({ status: 'paid', charge: 'ch_1', amount_paid: 1900 })).toEqual({
      kind: 'charge',
      id: 'ch_1',
    })
    expect(resolveRefundTarget(null)).toBeNull()
  })
})

describe('cancelThenMaybeRefund ordering', () => {
  test('cancels first; refund failure keeps canceled ok', async () => {
    const calls = []
    const stripe = {
      subscriptions: {
        retrieve: async () => {
          calls.push('retrieve')
          return {
            status: 'active',
            latest_invoice: { status: 'paid', amount_paid: 1900, payment_intent: 'pi_paid' },
          }
        },
        cancel: async () => {
          calls.push('cancel')
          return { status: 'canceled' }
        },
      },
      refunds: {
        create: async () => {
          calls.push('refund')
          throw new Error('refund boom')
        },
      },
    }
    const result = await cancelThenMaybeRefund(stripe, 'sub_test')
    expect(calls).toEqual(['retrieve', 'cancel', 'refund'])
    expect(result).toEqual({
      ok: true,
      canceled: true,
      refunded: false,
      subscriptionId: 'sub_test',
      refundError: 'refund boom',
    })
  })

  test('incomplete with no paid invoice cancels only', async () => {
    const calls = []
    const stripe = {
      subscriptions: {
        retrieve: async () => {
          calls.push('retrieve')
          return { status: 'incomplete', latest_invoice: { status: 'open', amount_paid: 0 } }
        },
        cancel: async () => {
          calls.push('cancel')
          return { status: 'canceled' }
        },
      },
      refunds: {
        create: async () => {
          calls.push('refund')
        },
      },
    }
    const result = await cancelThenMaybeRefund(stripe, 'sub_incomplete')
    expect(calls).toEqual(['retrieve', 'cancel'])
    expect(result).toEqual({
      ok: true,
      canceled: true,
      refunded: false,
      subscriptionId: 'sub_incomplete',
      refundError: undefined,
    })
  })

  test('cancel failure skips refund', async () => {
    const calls = []
    const stripe = {
      subscriptions: {
        retrieve: async () => {
          calls.push('retrieve')
          return { status: 'active', latest_invoice: { status: 'paid', payment_intent: 'pi_1' } }
        },
        cancel: async () => {
          calls.push('cancel')
          throw new Error('cancel failed')
        },
      },
      refunds: {
        create: async () => {
          calls.push('refund')
        },
      },
    }
    const result = await cancelThenMaybeRefund(stripe, 'sub_fail')
    expect(calls).toEqual(['retrieve', 'cancel'])
    expect(result.ok).toBe(false)
    expect(result.canceled).toBe(false)
  })
})
