import { describe, expect, test } from 'bun:test'
import {
  HOMEPAGE_HERO_SLOT_COUNT,
  buildHomepageHeroPool,
  isHomepageHeroPaidActive,
  loadHomepageHeroPaidSlots,
  pickHomepageHeroSwap,
  refreshHomepageHeroPaidState,
  selectHomepageHeroChips,
} from '../src/utils/homepage-hero.ts'

function entry(overrides = {}) {
  return {
    id: 'id-1',
    title: 'Alpha Co',
    category: 'App',
    description: 'Tools for nomads.',
    offer: '',
    website: 'https://example.com/',
    image: '/images/directory-logos/id-1.webp',
    location: 'Remote',
    country: '',
    ...overrides,
  }
}

function manyEntries(count, { withLogo = true, titlePrefix = 'Brand' } = {}) {
  return Array.from({ length: count }, (_, i) =>
    entry({
      id: `id-${i}`,
      title: `${titlePrefix} ${String(i).padStart(2, '0')}`.slice(0, 22),
      image: withLogo ? `/images/directory-logos/id-${i}.webp` : '',
    }),
  )
}

describe('homepage hero paid window', () => {
  test('active when today is inside inclusive start/end', () => {
    const slot = { listingId: 'x', start: '2026-01-01', end: '2026-12-31' }
    expect(isHomepageHeroPaidActive(slot, new Date('2026-01-01T12:00:00Z'))).toBe(true)
    expect(isHomepageHeroPaidActive(slot, new Date('2026-12-31T23:00:00Z'))).toBe(true)
    expect(isHomepageHeroPaidActive(slot, new Date('2025-12-31T23:00:00Z'))).toBe(false)
    expect(isHomepageHeroPaidActive(slot, new Date('2027-01-01T00:00:00Z'))).toBe(false)
  })

  test('rejects malformed or inverted ranges', () => {
    expect(isHomepageHeroPaidActive({ listingId: '', start: '2026-01-01', end: '2026-12-31' })).toBe(false)
    expect(isHomepageHeroPaidActive({ listingId: 'x', start: '01-01-2026', end: '2026-12-31' })).toBe(false)
    expect(isHomepageHeroPaidActive({ listingId: 'x', start: '2026-12-31', end: '2026-01-01' })).toBe(false)
  })

  test('shipped paid config is empty', () => {
    expect(loadHomepageHeroPaidSlots()).toEqual([])
  })
})

describe('homepage hero pool filtering', () => {
  test('keeps published logo listings and drops empty images / long titles / duplicate titles', () => {
    const pool = buildHomepageHeroPool([
      entry({ id: 'a', title: 'Zenvify', image: '/images/directory-logos/a.webp' }),
      entry({ id: 'b', title: 'No Logo', image: '' }),
      entry({
        id: 'c',
        title: 'This Title Is Way Too Long For A Chip',
        image: '/images/directory-logos/c.webp',
      }),
      entry({ id: 'd', title: 'zenvify', image: '/images/directory-logos/d.webp' }),
      entry({ id: 'e', title: 'Kilobat', image: '/images/directory-logos/e.webp' }),
    ])
    expect(pool.map((chip) => chip.id)).toEqual(['a', 'e'])
    expect(pool.every((chip) => chip.href.startsWith('/nomad_directory/#listing-'))).toBe(true)
    expect(pool.every((chip) => chip.paid === false)).toBe(true)
  })
})

describe('homepage hero selection', () => {
  test('fills slots with a random organic mix from the pool', () => {
    const entries = manyEntries(40)
    const first = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.1,
    })
    const second = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.9,
    })
    expect(first.chips).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
    expect(second.chips).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
    expect(first.chips.every((chip) => chip.image)).toBe(true)
    expect(first.chips.map((c) => c.id).join(',')).not.toBe(second.chips.map((c) => c.id).join(','))
  })

  test('always includes active paid listings first', () => {
    const entries = manyEntries(30)
    entries[5] = entry({
      id: 'paid-a',
      title: 'Paid Alpha',
      image: '/images/directory-logos/paid-a.webp',
    })
    entries[6] = entry({
      id: 'paid-b',
      title: 'Paid Beta',
      image: '/images/directory-logos/paid-b.webp',
    })
    const { chips, paidIds } = selectHomepageHeroChips({
      entries,
      paidSlots: [
        { listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'paid-b', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'expired', start: '2020-01-01', end: '2020-12-31' },
      ],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.2,
    })
    expect(paidIds).toEqual(['paid-a', 'paid-b'])
    expect(chips[0]).toMatchObject({ id: 'paid-a', paid: true })
    expect(chips[1]).toMatchObject({ id: 'paid-b', paid: true })
    expect(chips).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
    expect(chips.filter((chip) => chip.paid)).toHaveLength(2)
    expect(chips.some((chip) => chip.id === 'expired')).toBe(false)
  })

  test('expired paid slots drop out without being forced into the mix', () => {
    const entries = [
      entry({ id: 'paid-old', title: 'Old Paid', image: '/images/directory-logos/old.webp' }),
      ...manyEntries(20),
    ]
    const { chips, paidIds } = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-old', start: '2024-01-01', end: '2024-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.3,
    })
    expect(paidIds).toEqual([])
    expect(chips.every((chip) => chip.paid === false)).toBe(true)
  })

  test('when more paid than slots, mix is paid-only', () => {
    const entries = Array.from({ length: 15 }, (_, i) =>
      entry({
        id: `paid-${i}`,
        title: `Paid ${i}`,
        image: `/images/directory-logos/paid-${i}.webp`,
      }),
    )
    const paidSlots = entries.map((row) => ({
      listingId: row.id,
      start: '2026-01-01',
      end: '2026-12-31',
    }))
    const { chips, paidIds } = selectHomepageHeroChips({
      entries: [...entries, ...manyEntries(20, { titlePrefix: 'Org' })],
      paidSlots,
      slotCount: 10,
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.4,
    })
    expect(chips).toHaveLength(10)
    expect(chips.every((chip) => chip.paid)).toBe(true)
    expect(paidIds).toHaveLength(10)
    expect(chips.every((chip) => chip.id.startsWith('paid-'))).toBe(true)
  })
})

describe('homepage hero swap picks', () => {
  test('swaps an organic chip for an unused pool listing and skips paid slots', () => {
    const entries = manyEntries(30)
    entries[0] = entry({
      id: 'paid-a',
      title: 'Paid Alpha',
      image: '/images/directory-logos/paid-a.webp',
    })
    const selected = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.15,
    })
    const swap = pickHomepageHeroSwap({
      chips: selected.chips,
      entries,
      paidSlots: [{ listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.5,
    })
    expect(swap).not.toBeNull()
    expect(swap.slotIndex).toBeGreaterThan(0)
    expect(selected.chips[swap.slotIndex].paid).toBe(false)
    expect(selected.chips.some((chip) => chip.id === swap.next.id)).toBe(false)
    expect(swap.next.paid).toBe(false)
  })

  test('refresh clears paid flag after end date', () => {
    const chips = [
      { id: 'paid-a', title: 'Paid', image: '/x.webp', href: '/nomad_directory/#listing-paid-a', paid: true },
      { id: 'org-1', title: 'Org', image: '/y.webp', href: '/nomad_directory/#listing-org-1', paid: false },
    ]
    const refreshed = refreshHomepageHeroPaidState(
      chips,
      [
        entry({ id: 'paid-a', title: 'Paid', image: '/x.webp' }),
        entry({ id: 'org-1', title: 'Org', image: '/y.webp' }),
      ],
      [{ listingId: 'paid-a', start: '2025-01-01', end: '2025-12-31' }],
      new Date('2026-06-15T00:00:00Z'),
    )
    expect(refreshed[0].paid).toBe(false)
  })
})
