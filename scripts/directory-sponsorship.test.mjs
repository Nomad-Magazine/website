import { describe, expect, test } from 'bun:test'
import {
  boostAdminBadge,
  hasBlockingSponsorship,
  listingEligibleForBoostCheckout,
  listingVisibleOnConsoleBoost,
  shouldRefundBoostOnReject,
  sponsoredSpotsSoldOut,
  subscriptionPeriodEndUnix,
} from '../src/utils/directory-sponsorship.ts'
import {
  selectSpotlightListings,
  selectSpotlightScrollListings,
  SPOTLIGHT_MAX_SPONSORED,
} from '../src/utils/directory-spotlight.ts'
import { isSpotlightListingNew } from '../src/utils/directory-spotlight.ts'

describe('subscriptionPeriodEndUnix', () => {
  test('uses first subscription item current_period_end', () => {
    const unix = subscriptionPeriodEndUnix({
      items: { data: [{ current_period_end: 1_700_000_000 }] },
    })
    expect(unix).toBe(1_700_000_000)
  })

  test('falls back to max current_period_end across items', () => {
    const unix = subscriptionPeriodEndUnix({
      items: {
        data: [{ current_period_end: 1_700_000_000 }, { current_period_end: 1_800_000_000 }],
      },
    })
    expect(unix).toBe(1_800_000_000)
  })

  test('throws when current_period_end is missing', () => {
    expect(() =>
      subscriptionPeriodEndUnix({
        items: { data: [{ id: 'si_test' }] },
      }),
    ).toThrow(/missing current_period_end/)
  })
})

describe('selectSpotlightListings sponsored filter', () => {
  const listings = [
    { id: 'a', category: 'Coliving', country: 'Portugal', continent: 'Europe' },
    { id: 'b', category: 'Coworking', country: 'Bulgaria', continent: 'Europe' },
    { id: 'c', category: 'Coliving', country: 'Thailand', continent: 'Asia' },
    { id: 'd', category: 'Café', country: 'Portugal', continent: 'Europe' },
  ].map((row) => ({
    ...row,
    title: row.id,
    description: 'desc',
    image: '/x.webp',
    screenshot: '/y.webp',
    addedAt: '',
    logoBoxClass: '',
    logoImageClass: '',
  }))

  test('category page does not show sponsors from other categories', () => {
    const sponsored = new Set(['b', 'd'])
    const chosen = selectSpotlightListings(listings, 'category', 'Coliving', sponsored, 4, 2)
    expect(chosen.some((item) => item.id === 'b')).toBe(false)
    expect(chosen.some((item) => item.id === 'd')).toBe(false)
  })
})

describe('selectSpotlightListings maxSponsored = 4', () => {
  const make = (ids) =>
    ids.map((id) => ({
      id,
      title: id,
      category: 'App',
      description: 'desc',
      image: '/x.webp',
      screenshot: '/y.webp',
      addedAt: '',
      country: '',
      continent: '',
      logoBoxClass: '',
      logoImageClass: '',
    }))

  test('default cap is 4', () => {
    expect(SPOTLIGHT_MAX_SPONSORED).toBe(4)
  })

  test('0 sponsors fills with free listings only', () => {
    const listings = make(['f1', 'f2', 'f3', 'f4', 'f5'])
    const chosen = selectSpotlightListings(listings, 'all', '', new Set(), 4)
    expect(chosen.length).toBe(4)
    expect(chosen.every((item) => !['s1', 's2', 's3', 's4', 's5'].includes(item.id))).toBe(true)
  })

  test('2 sponsors take the first slots; free fill the rest', () => {
    const listings = make(['s1', 's2', 'f1', 'f2', 'f3'])
    const sponsored = new Set(['s1', 's2'])
    const chosen = selectSpotlightListings(listings, 'all', '', sponsored, 4)
    expect(chosen.length).toBe(4)
    expect(chosen.filter((item) => sponsored.has(item.id)).length).toBe(2)
    expect(chosen.filter((item) => !sponsored.has(item.id)).length).toBe(2)
  })

  test('4 sponsors fill the entire row', () => {
    const listings = make(['s1', 's2', 's3', 's4', 'f1', 'f2'])
    const sponsored = new Set(['s1', 's2', 's3', 's4'])
    const chosen = selectSpotlightListings(listings, 'all', '', sponsored, 4)
    expect(chosen.length).toBe(4)
    expect(chosen.every((item) => sponsored.has(item.id))).toBe(true)
  })

  test('5+ sponsors still show at most 4 sponsored cards', () => {
    const listings = make(['s1', 's2', 's3', 's4', 's5', 'f1'])
    const sponsored = new Set(['s1', 's2', 's3', 's4', 's5'])
    const chosen = selectSpotlightListings(listings, 'all', '', sponsored, 4)
    expect(chosen.length).toBe(4)
    expect(chosen.every((item) => sponsored.has(item.id))).toBe(true)
  })
})

describe('boost checkout eligibility and sold-out', () => {
  test('pending owned listing is eligible regardless of boost_plan', () => {
    expect(listingEligibleForBoostCheckout({ owner_id: 'u1', status: 'pending', published: null }, 'u1')).toEqual({
      ok: true,
    })
  })

  test('approved published listing is eligible', () => {
    expect(
      listingEligibleForBoostCheckout({ owner_id: 'u1', status: 'approved', published: { title: 'x' } }, 'u1'),
    ).toEqual({ ok: true })
  })

  test('rejected, deleted, hidden, drafts and other owners are refused', () => {
    expect(listingEligibleForBoostCheckout({ owner_id: 'u2', status: 'pending', published: null }, 'u1').ok).toBe(false)
    expect(listingEligibleForBoostCheckout({ owner_id: 'u1', status: 'draft', published: null }, 'u1').ok).toBe(false)
    expect(listingEligibleForBoostCheckout({ owner_id: 'u1', status: 'rejected', published: null }, 'u1').ok).toBe(false)
    expect(listingEligibleForBoostCheckout({ owner_id: 'u1', status: 'deleted', published: null }, 'u1').ok).toBe(false)
    expect(
      listingEligibleForBoostCheckout(
        { owner_id: 'u1', status: 'pending', published: null, owner_hidden: true },
        'u1',
      ).ok,
    ).toBe(false)
    expect(
      listingEligibleForBoostCheckout(
        { owner_id: 'u1', status: 'approved', published: { title: 'x' }, owner_hidden: true },
        'u1',
      ).error,
    ).toMatch(/hidden/i)
  })

  test('console Boost page shows pending free listings and live approved; hides rejected/hidden', () => {
    expect(listingVisibleOnConsoleBoost({ status: 'pending', published: null })).toBe(true)
    expect(listingVisibleOnConsoleBoost({ status: 'approved', published: { title: 'x' } })).toBe(true)
    expect(listingVisibleOnConsoleBoost({ status: 'approved', published: null })).toBe(false)
    expect(listingVisibleOnConsoleBoost({ status: 'draft', published: null })).toBe(false)
    expect(listingVisibleOnConsoleBoost({ status: 'rejected', published: null })).toBe(false)
    expect(listingVisibleOnConsoleBoost({ status: 'pending', published: null, owner_hidden: true })).toBe(false)
  })

  test('sold-out when active count reaches 4', () => {
    expect(sponsoredSpotsSoldOut(3)).toBe(false)
    expect(sponsoredSpotsSoldOut(4)).toBe(true)
    expect(sponsoredSpotsSoldOut(5)).toBe(true)
  })
})

describe('shouldRefundBoostOnReject', () => {
  test('refunds only brand-new listings with active paid Boost', () => {
    expect(shouldRefundBoostOnReject(false, { status: 'active', current_period_end: '2099-01-01T00:00:00Z' })).toBe(true)
    expect(shouldRefundBoostOnReject(true, { status: 'active', current_period_end: '2099-01-01T00:00:00Z' })).toBe(false)
    expect(shouldRefundBoostOnReject(false, null)).toBe(false)
    expect(shouldRefundBoostOnReject(false, { status: 'canceled', current_period_end: '2099-01-01T00:00:00Z' })).toBe(false)
  })
})

describe('boostAdminBadge', () => {
  test('shows Paid only for active/trialing; incomplete is Unpaid', () => {
    expect(boostAdminBadge('yearly', { status: 'active', current_period_end: '2099-01-01T00:00:00Z' })).toBe('paid')
    expect(boostAdminBadge('monthly', null)).toBe('unpaid')
    expect(boostAdminBadge('yearly', { status: 'canceled', current_period_end: '2099-01-01T00:00:00Z' })).toBe('refunded')
    expect(boostAdminBadge('yearly', { status: 'incomplete', current_period_end: '2099-01-01T00:00:00Z' })).toBe('unpaid')
    expect(boostAdminBadge('yearly', { status: 'past_due', current_period_end: '2099-01-01T00:00:00Z' })).toBe('unpaid')
    expect(boostAdminBadge('free', null)).toBe(null)
  })
})

describe('selectSpotlightScrollListings head order', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const recent = '2026-11-20T00:00:00Z'
  const old = '2025-01-01T00:00:00Z'

  const baseListings = ['n1', 'n2', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'tail1', 'tail2'].map((id, i) => ({
    id,
    title: id,
    category: 'App',
    description: 'desc',
    image: '/x.webp',
    screenshot: '/y.webp',
    addedAt: id.startsWith('n') ? recent : old,
    country: '',
    continent: '',
    logoBoxClass: '',
    logoImageClass: '',
  }))

  test('no sponsors: first four are 2 NEW then 2 FEATURED', () => {
    const chosen = selectSpotlightScrollListings(baseListings, 'all', '', new Set(), 10, 2, now)
    expect(chosen.length).toBe(10)
    const head = chosen.slice(0, 4)
    const labels = head.map((item) =>
      isSpotlightListingNew(item.addedAt, now) ? 'NEW' : 'FEATURED',
    )
    expect(labels).toEqual(['NEW', 'NEW', 'FEATURED', 'FEATURED'])
  })

  test('one sponsor: sponsored first then 2 NEW + 1 FEATURED', () => {
    const sponsored = new Set(['s1'])
    const withSponsor = [
      {
        id: 's1',
        title: 's1',
        category: 'App',
        description: 'desc',
        image: '/x.webp',
        screenshot: '/y.webp',
        addedAt: old,
        country: '',
        continent: '',
        logoBoxClass: '',
        logoImageClass: '',
      },
      ...baseListings,
    ]
    const chosen = selectSpotlightScrollListings(withSponsor, 'all', '', sponsored, 10, 2, now)
    expect(chosen[0].id).toBe('s1')
    const head = chosen.slice(0, 4)
    expect(head.filter((item) => isSpotlightListingNew(item.addedAt, now)).length).toBe(2)
    expect(head.filter((item) => !sponsored.has(item.id) && !isSpotlightListingNew(item.addedAt, now)).length).toBe(1)
  })
})

describe('hasBlockingSponsorship', () => {
  test('blocks incomplete subscriptions', () => {
    expect(hasBlockingSponsorship({ status: 'incomplete', current_period_end: '2099-01-01T00:00:00Z' })).toBe(true)
  })
})