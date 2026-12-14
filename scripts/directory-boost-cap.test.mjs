import { describe, expect, test } from 'bun:test'
import {
  OVER_CAP_CANCELED_STATUS,
  isOverCapCanceledStatus,
  rankSponsoredSalesByCreated,
  subscriptionExceedsSponsoredSalesCap,
} from '../src/utils/directory-boost-cap.ts'
import { enforceSponsoredSalesCapAfterUpsert } from '../src/utils/directory-boost-cap-enforce.ts'

function row(id, created, listing = `l-${id}`, userId = `user-${id}`) {
  return {
    listing_id: listing,
    stripe_subscription_id: id,
    subscription_created: created,
    user_id: userId,
    title: `Listing ${id}`,
  }
}

describe('rankSponsoredSalesByCreated', () => {
  test('keeps oldest four; excess are newer', () => {
    const rows = [row('sub_e', 500), row('sub_a', 100), row('sub_c', 300), row('sub_b', 200), row('sub_d', 400)]
    const { kept, excess } = rankSponsoredSalesByCreated(rows, 4)
    expect(kept.map((r) => r.stripe_subscription_id)).toEqual(['sub_a', 'sub_b', 'sub_c', 'sub_d'])
    expect(excess.map((r) => r.stripe_subscription_id)).toEqual(['sub_e'])
  })

  test('ties break by subscription id', () => {
    const rows = [row('sub_z', 100), row('sub_a', 100), row('sub_m', 100), row('sub_b', 100), row('sub_c', 100)]
    const { kept, excess } = rankSponsoredSalesByCreated(rows, 4)
    expect(kept.map((r) => r.stripe_subscription_id)).toEqual(['sub_a', 'sub_b', 'sub_c', 'sub_m'])
    expect(excess.map((r) => r.stripe_subscription_id)).toEqual(['sub_z'])
  })

  test('subscriptionExceedsSponsoredSalesCap only for ranks beyond max', () => {
    const rows = [row('sub_1', 1), row('sub_2', 2), row('sub_3', 3), row('sub_4', 4), row('sub_5', 5)]
    expect(subscriptionExceedsSponsoredSalesCap(rows, 'sub_4', 4)).toBe(false)
    expect(subscriptionExceedsSponsoredSalesCap(rows, 'sub_5', 4)).toBe(true)
    expect(subscriptionExceedsSponsoredSalesCap(rows, 'sub_1', 4)).toBe(false)
  })

  test('over-cap canceled status helper', () => {
    expect(isOverCapCanceledStatus(OVER_CAP_CANCELED_STATUS)).toBe(true)
    expect(isOverCapCanceledStatus('canceled')).toBe(false)
  })
})

describe('enforceSponsoredSalesCapAfterUpsert', () => {
  function mockStripe(options = {}) {
    const calls = []
    return {
      calls,
      client: {
        subscriptions: {
          retrieve: async (id) => {
            calls.push(['retrieve', id])
            if (options.retrieveError) throw new Error(options.retrieveError)
            return {
              status: options.subStatus || 'active',
              latest_invoice: options.invoice ?? { status: 'paid', payment_intent: 'pi_1' },
            }
          },
          cancel: async (id) => {
            calls.push(['cancel', id])
            if (options.cancelError) throw new Error(options.cancelError)
            return { status: 'canceled' }
          },
        },
        refunds: {
          create: async (params) => {
            calls.push(['refund', params])
            if (options.refundError) throw new Error(options.refundError)
            return { id: 're_1' }
          },
        },
      },
    }
  }

  test('5th payer is canceled and refunded; emails once', async () => {
    const { client, calls } = mockStripe()
    const marked = []
    const cleared = []
    const mails = []
    const statuses = { 'listing-5:sub_5': 'active' }
    const store = {
      loadCapRows: async () => [
        row('sub_1', 1),
        row('sub_2', 2),
        row('sub_3', 3),
        row('sub_4', 4),
        row('sub_5', 5, 'listing-5'),
      ],
      loadRowStatus: async (listingId, subscriptionId) => statuses[`${listingId}:${subscriptionId}`] || 'active',
      markOverCapCanceled: async (listingId, subscriptionId) => {
        marked.push([listingId, subscriptionId])
        statuses[`${listingId}:${subscriptionId}`] = OVER_CAP_CANCELED_STATUS
      },
      clearBoostPlan: async (listingId) => {
        cleared.push(listingId)
      },
    }
    const mailer = {
      notifyOwner: async (opts) => mails.push(['owner', opts]),
      notifyAdmin: async (opts) => mails.push(['admin', opts]),
    }

    const result = await enforceSponsoredSalesCapAfterUpsert(client, {
      listingId: 'listing-5',
      userId: 'user-5',
      subscriptionId: 'sub_5',
      title: 'Fifth Cafe',
      store,
      mailer,
      maxSpots: 4,
    })
    expect(result.overCap).toBe(true)
    expect(result.refunded).toBe(true)
    expect(calls.map((c) => c[0])).toEqual(['retrieve', 'cancel', 'refund'])
    expect(marked).toEqual([['listing-5', 'sub_5']])
    expect(cleared).toEqual(['listing-5'])
    expect(mails.map((m) => m[0])).toEqual(['owner', 'admin'])
  })

  test('webhook for a kept top-4 still cancels every excess row (race reconcile)', async () => {
    const { client, calls } = mockStripe()
    const marked = []
    const mails = []
    const statuses = {}
    const result = await enforceSponsoredSalesCapAfterUpsert(client, {
      listingId: 'listing-1',
      userId: 'user-1',
      subscriptionId: 'sub_1',
      store: {
        loadCapRows: async () => [
          row('sub_1', 1, 'listing-1'),
          row('sub_2', 2),
          row('sub_3', 3),
          row('sub_4', 4),
          row('sub_5', 5, 'listing-5'),
          row('sub_6', 6, 'listing-6'),
        ],
        loadRowStatus: async (listingId, subscriptionId) =>
          statuses[`${listingId}:${subscriptionId}`] || 'active',
        markOverCapCanceled: async (listingId, subscriptionId) => {
          marked.push([listingId, subscriptionId])
          statuses[`${listingId}:${subscriptionId}`] = OVER_CAP_CANCELED_STATUS
        },
        clearBoostPlan: async () => {},
      },
      mailer: {
        notifyOwner: async (opts) => mails.push(['owner', opts.ownerId]),
        notifyAdmin: async (opts) => mails.push(['admin', opts.listingId]),
      },
      maxSpots: 4,
    })
    expect(result.overCap).toBe(false)
    expect(marked).toEqual([
      ['listing-5', 'sub_5'],
      ['listing-6', 'sub_6'],
    ])
    expect(mails.filter((m) => m[0] === 'owner').length).toBe(2)
    expect(calls.filter((c) => c[0] === 'cancel').map((c) => c[1])).toEqual(['sub_5', 'sub_6'])
    // Never cancel a kept top-4 subscription.
    expect(calls.filter((c) => c[0] === 'cancel' && ['sub_1', 'sub_2', 'sub_3', 'sub_4'].includes(c[1]))).toEqual([])
  })

  test('retry when already over-cap canceled is a no-op for emails', async () => {
    const { client, calls } = mockStripe({ subStatus: 'canceled' })
    const mails = []
    const marked = []
    const result = await enforceSponsoredSalesCapAfterUpsert(client, {
      listingId: 'listing-5',
      userId: 'user-5',
      subscriptionId: 'sub_5',
      store: {
        loadCapRows: async () => [
          row('sub_1', 1),
          row('sub_2', 2),
          row('sub_3', 3),
          row('sub_4', 4),
        ],
        loadRowStatus: async () => OVER_CAP_CANCELED_STATUS,
        markOverCapCanceled: async (...args) => marked.push(args),
        clearBoostPlan: async () => marked.push('clear'),
      },
      mailer: {
        notifyOwner: async () => mails.push('owner'),
        notifyAdmin: async () => mails.push('admin'),
      },
      maxSpots: 4,
    })
    expect(result.overCap).toBe(true)
    expect(result.skipped).toBe(true)
    expect(mails).toEqual([])
    expect(marked).toEqual([])
    expect(calls.map((c) => c[0])).toContain('retrieve')
  })

  test('over-cap re-buy when cap is full is canceled and refunded once with a single email', async () => {
    // Listing previously held sub_old as canceled_over_cap; re-buy sub_new upserted while 4 spots are taken.
    const { client, calls } = mockStripe()
    const marked = []
    const cleared = []
    const mails = []
    const statuses = {
      'listing-rebuy:sub_old': OVER_CAP_CANCELED_STATUS,
      'listing-rebuy:sub_new': 'active',
    }
    const result = await enforceSponsoredSalesCapAfterUpsert(client, {
      listingId: 'listing-rebuy',
      userId: 'user-rebuy',
      subscriptionId: 'sub_new',
      title: 'Rebuy Cafe',
      store: {
        loadCapRows: async () => [
          row('sub_1', 1),
          row('sub_2', 2),
          row('sub_3', 3),
          row('sub_4', 4),
          row('sub_new', 500, 'listing-rebuy'),
        ],
        loadRowStatus: async (listingId, subscriptionId) =>
          statuses[`${listingId}:${subscriptionId}`] || 'active',
        markOverCapCanceled: async (listingId, subscriptionId) => {
          marked.push([listingId, subscriptionId])
          statuses[`${listingId}:${subscriptionId}`] = OVER_CAP_CANCELED_STATUS
        },
        clearBoostPlan: async (listingId) => {
          cleared.push(listingId)
        },
      },
      mailer: {
        notifyOwner: async (opts) => mails.push(['owner', opts]),
        notifyAdmin: async (opts) => mails.push(['admin', opts]),
      },
      maxSpots: 4,
    })
    expect(result.overCap).toBe(true)
    expect(result.refunded).toBe(true)
    expect(calls.map((c) => c[0])).toEqual(['retrieve', 'cancel', 'refund'])
    expect(marked).toEqual([['listing-rebuy', 'sub_new']])
    expect(cleared).toEqual(['listing-rebuy'])
    expect(mails.map((m) => m[0])).toEqual(['owner', 'admin'])
  })

  test('re-buy after canceled_over_cap with a free spot is not auto-canceled', async () => {
    // Listing previously held sub_old as canceled_over_cap; new sub_new was upserted as active.
    // loadRowStatus for sub_new must not inherit the old over-cap marker (keyed by subscription id).
    const { client, calls } = mockStripe()
    const marked = []
    const mails = []
    const result = await enforceSponsoredSalesCapAfterUpsert(client, {
      listingId: 'listing-rebuy',
      userId: 'user-rebuy',
      subscriptionId: 'sub_new',
      store: {
        loadCapRows: async () => [
          row('sub_1', 1),
          row('sub_2', 2),
          row('sub_3', 3),
          row('sub_new', 400, 'listing-rebuy'),
        ],
        loadRowStatus: async (listingId, subscriptionId) => {
          if (listingId === 'listing-rebuy' && subscriptionId === 'sub_old') return OVER_CAP_CANCELED_STATUS
          if (listingId === 'listing-rebuy' && subscriptionId === 'sub_new') return 'active'
          return 'active'
        },
        markOverCapCanceled: async (...args) => marked.push(args),
        clearBoostPlan: async () => marked.push('clear'),
      },
      mailer: {
        notifyOwner: async () => mails.push('owner'),
        notifyAdmin: async () => mails.push('admin'),
      },
      maxSpots: 4,
    })
    expect(result).toEqual({ overCap: false, canceledSubscriptionIds: [] })
    expect(marked).toEqual([])
    expect(mails).toEqual([])
    expect(calls.filter((c) => c[0] === 'cancel')).toEqual([])
  })

  test('mark update failure throws after successful cancel', async () => {
    const { client } = mockStripe()
    await expect(
      enforceSponsoredSalesCapAfterUpsert(client, {
        listingId: 'listing-5',
        userId: 'user-5',
        subscriptionId: 'sub_5',
        store: {
          loadCapRows: async () => [
            row('sub_1', 1),
            row('sub_2', 2),
            row('sub_3', 3),
            row('sub_4', 4),
            row('sub_5', 5, 'listing-5'),
          ],
          loadRowStatus: async () => 'active',
          markOverCapCanceled: async () => {
            throw new Error('db update failed')
          },
          clearBoostPlan: async () => {},
        },
        mailer: {
          notifyOwner: async () => {},
          notifyAdmin: async () => {},
        },
        maxSpots: 4,
      }),
    ).rejects.toThrow(/db update failed/)
  })

  test('cancel failure does not mark or email', async () => {
    const { client } = mockStripe({ cancelError: 'cancel boom' })
    const marked = []
    const mails = []
    await expect(
      enforceSponsoredSalesCapAfterUpsert(client, {
        listingId: 'listing-5',
        userId: 'user-5',
        subscriptionId: 'sub_5',
        store: {
          loadCapRows: async () => [
            row('sub_1', 1),
            row('sub_2', 2),
            row('sub_3', 3),
            row('sub_4', 4),
            row('sub_5', 5, 'listing-5'),
          ],
          loadRowStatus: async () => 'active',
          markOverCapCanceled: async (...args) => marked.push(args),
          clearBoostPlan: async () => marked.push('clear'),
        },
        mailer: {
          notifyOwner: async () => mails.push('owner'),
          notifyAdmin: async () => mails.push('admin'),
        },
        maxSpots: 4,
      }),
    ).rejects.toThrow(/cancel boom/)
    expect(marked).toEqual([])
    expect(mails).toEqual([])
  })
})
