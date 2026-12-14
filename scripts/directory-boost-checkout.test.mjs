import { describe, expect, test } from 'bun:test'
import {
  checkoutSessionPaymentConfirmed,
  countsTowardSponsoredSalesCap,
  sponsoredSalesCapReached,
} from '../src/utils/directory-boost-checkout.ts'
import { cancelThenMaybeRefund, resolveRefundTarget } from '../src/utils/directory-sponsorship-refund-core.ts'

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
})

describe('checkoutSessionPaymentConfirmed', () => {
  test('requires paid or no_payment_required complete', () => {
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'paid', status: 'complete' })).toBe(true)
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'unpaid', status: 'open' })).toBe(false)
    expect(checkoutSessionPaymentConfirmed({ payment_status: 'no_payment_required', status: 'complete' })).toBe(true)
    expect(checkoutSessionPaymentConfirmed(null)).toBe(false)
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
