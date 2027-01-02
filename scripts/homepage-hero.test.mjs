import { describe, expect, test } from 'bun:test'
import {
  HOMEPAGE_HERO_SLOT_COUNT,
  buildHomepageHeroClientListings,
  buildHomepageHeroPool,
  homepageHeroLogoAvailable,
  homepageHeroNeedsDarkLogo,
  isHomepageHeroPaidActive,
  loadHomepageHeroPaidSlots,
  pickHomepageHeroSwap,
  reconcileHomepageHeroChips,
  selectHomepageHeroChips,
  serializeHomepageHeroClientData,
} from '../src/utils/homepage-hero.ts'

function entry(overrides = {}) {
  return {
    id: 'id-1',
    title: 'Alpha Co',
    category: 'App',
    description: 'Tools for nomads.',
    offer: '',
    website: 'https://example.com/',
    image: '/images/madeira-remote-logo.webp',
    location: 'Remote',
    country: '',
    ...overrides,
  }
}

function manyEntries(count, { titlePrefix = 'Brand' } = {}) {
  return Array.from({ length: count }, (_, i) =>
    entry({
      id: `id-${i}`,
      title: `${titlePrefix}${String(i).padStart(2, '0')}`.slice(0, 16),
      image: '/images/madeira-remote-logo.webp',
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
  test('keeps logo listings and drops empty images / long titles / duplicate titles', () => {
    const pool = buildHomepageHeroPool([
      entry({ id: 'a', title: 'Zenvify', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'b', title: 'No Logo', image: '' }),
      entry({
        id: 'c',
        title: 'This Title Is Way Too Long',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({ id: 'd', title: 'zenvify', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'e', title: 'Kilobat', image: '/images/madeira-remote-logo.webp' }),
    ])
    expect(pool.map((chip) => chip.id)).toEqual(['a', 'e'])
    expect(pool.every((chip) => chip.href.startsWith('/nomad_directory/#listing-'))).toBe(true)
    expect(pool.every((chip) => chip.paid === false)).toBe(true)
  })

  test('skips missing local directory-logo files and marks white logos dark', () => {
    expect(homepageHeroLogoAvailable('/images/directory-logos/does-not-exist.webp')).toBe(false)
    expect(homepageHeroLogoAvailable('/images/madeira-remote-logo.webp')).toBe(true)
    expect(homepageHeroNeedsDarkLogo('Anytime Mailbox')).toBe(true)
    expect(homepageHeroNeedsDarkLogo('Planit')).toBe(true)
    expect(homepageHeroNeedsDarkLogo('Zenvify')).toBe(false)
    const pool = buildHomepageHeroPool([
      entry({ id: 'missing', title: 'Missing', image: '/images/directory-logos/does-not-exist.webp' }),
      entry({ id: 'suma', title: 'SUMA', image: '/images/madeira-remote-logo.webp' }),
    ])
    expect(pool.map((chip) => chip.id)).toEqual(['suma'])
    expect(pool[0].darkLogo).toBe(true)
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
      image: '/images/madeira-remote-logo.webp',
    })
    entries[6] = entry({
      id: 'paid-b',
      title: 'Paid Beta',
      image: '/images/madeira-remote-logo.webp',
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
      entry({ id: 'paid-old', title: 'Old Paid', image: '/images/madeira-remote-logo.webp' }),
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
        image: '/images/madeira-remote-logo.webp',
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
      image: '/images/madeira-remote-logo.webp',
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

  test('visibleIndexes never picks a hidden slot', () => {
    const entries = manyEntries(30)
    const selected = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.2,
    })
    const visible = [0, 1, 3, 4, 5, 6, 7, 8, 9] // skip sticker-3 (index 2)
    for (let i = 0; i < 20; i += 1) {
      const swap = pickHomepageHeroSwap({
        chips: selected.chips,
        entries,
        paidSlots: [],
        random: () => i / 20,
        visibleIndexes: visible,
      })
      if (!swap) continue
      expect(swap.slotIndex).not.toBe(2)
      expect(visible.includes(swap.slotIndex)).toBe(true)
    }
  })
})

describe('homepage hero reconcile paid window', () => {
  test('replaces expired paid chips and inserts newly active paid slots', () => {
    const entries = manyEntries(30)
    entries[0] = entry({ id: 'paid-old', title: 'Old Paid', image: '/images/madeira-remote-logo.webp' })
    entries[1] = entry({ id: 'paid-new', title: 'New Paid', image: '/images/madeira-remote-logo.webp' })
    const initial = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-old', start: '2026-01-01', end: '2026-06-30' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.2,
    })
    expect(initial.chips[0].id).toBe('paid-old')

    const reconciled = reconcileHomepageHeroChips({
      chips: initial.chips,
      entries,
      paidSlots: [
        { listingId: 'paid-old', start: '2026-01-01', end: '2026-06-30' },
        { listingId: 'paid-new', start: '2026-07-01', end: '2026-12-31' },
      ],
      now: new Date('2026-07-02T00:00:00Z'),
      random: () => 0.3,
    })
    expect(reconciled.some((chip) => chip.id === 'paid-old')).toBe(false)
    expect(reconciled[0]).toMatchObject({ id: 'paid-new', paid: true })
    expect(reconciled).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
  })
})

describe('homepage hero client payload', () => {
  test('client listings are slim and JSON escapes script breakers', () => {
    const listings = buildHomepageHeroClientListings([
      entry({ id: 'a', title: 'Safe', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'b', title: 'Nope', image: '' }),
    ])
    expect(listings).toEqual([
      {
        id: 'a',
        title: 'Safe',
        image: '/images/madeira-remote-logo.webp',
        href: '/nomad_directory/#listing-a',
      },
    ])
    const json = serializeHomepageHeroClientData({
      listings: [{ id: 'x', title: '</script>Hi', image: '/x.webp', href: '/nomad_directory/#listing-x' }],
    })
    expect(json.includes('<')).toBe(false)
    expect(json.includes('\\u003c/script>')).toBe(true)
  })
})
