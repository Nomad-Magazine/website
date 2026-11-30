import { describe, expect, test } from 'bun:test'
import { hasBlockingSponsorship, subscriptionPeriodEndUnix } from '../src/utils/directory-sponsorship.ts'
import {
  selectSpotlightListings,
  selectSpotlightScrollListings,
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