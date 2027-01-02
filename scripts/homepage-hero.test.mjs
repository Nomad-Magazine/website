import { describe, expect, test } from 'bun:test'
import {
  HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
  HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES,
  HOMEPAGE_HERO_SLOT_COUNT,
  HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM,
  HOMEPAGE_HERO_WIDEST_SLOT_INDEX,
  HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
  assignHomepageHeroSlots,
  buildHomepageHeroClientListings,
  buildHomepageHeroPool,
  estimateHomepageHeroTitleWidthEm,
  homepageHeroLogoAvailable,
  homepageHeroNeedsDarkLogo,
  homepageHeroTitleFitsSlot,
  homepageHeroTitleFitsWidestSlot,
  isHomepageHeroPaidActive,
  loadHomepageHeroPaidSlots,
  pickHomepageHeroSwap,
  reconcileHomepageHeroChips,
  resetHomepageHeroPaidShortenWarnings,
  selectHomepageHeroChips,
  serializeHomepageHeroClientData,
  shortenHomepageHeroTitleToWidth,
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
      title: `${titlePrefix}${String(i).padStart(2, '0')}`.slice(0, 12),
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

describe('homepage hero slot footprints', () => {
  test('slot max widths come from original titles and widest is Remote First Jobs', () => {
    expect(HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
    expect(HOMEPAGE_HERO_WIDEST_SLOT_INDEX).toBe(4)
    expect(HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM[4]).toBe(HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM)
    expect(homepageHeroTitleFitsSlot('Remote First Jobs', 4)).toBe(true)
    expect(homepageHeroTitleFitsWidestSlot('START2BEE COWORKING')).toBe(false)
    expect(
      estimateHomepageHeroTitleWidthEm('START2BEE COWORKING'),
    ).toBeGreaterThan(estimateHomepageHeroTitleWidthEm('start2bee coworking'))
  })

  test('shorten keeps leading words that fit the widest slot', () => {
    const short = shortenHomepageHeroTitleToWidth(
      'START2BEE COWORKING SPACE NETWORK',
      HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
    )
    expect(homepageHeroTitleFitsWidestSlot(short)).toBe(true)
    expect(short.length).toBeGreaterThan(0)
    expect(short.includes('…')).toBe(false)
  })
})

describe('homepage hero pool filtering', () => {
  test('keeps logo listings and drops empty images / wide titles / duplicate titles', () => {
    const pool = buildHomepageHeroPool([
      entry({ id: 'a', title: 'Zenvify', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'b', title: 'No Logo', image: '' }),
      entry({
        id: 'c',
        title: 'START2BEE COWORKING SPACE',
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
    expect(homepageHeroNeedsDarkLogo("LET'S GO eSIM")).toBe(true)
    expect(homepageHeroNeedsDarkLogo('Falmouth University')).toBe(true)
    expect(homepageHeroNeedsDarkLogo('Falmouth')).toBe(false)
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
  test('fills slots with a random organic mix from the pool within per-slot width limits', () => {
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
    first.chips.forEach((chip, index) => {
      expect(homepageHeroTitleFitsSlot(chip.title, index)).toBe(true)
    })
    expect(first.chips.map((c) => c.id).join(',')).not.toBe(second.chips.map((c) => c.id).join(','))
  })

  test('places active paid into visible slots, keeps brand darkLogo with label, skips sticker-3', () => {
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
    entries[7] = entry({
      id: 'paid-c',
      title: 'Falmouth University',
      image: '/images/madeira-remote-logo.webp',
    })
    const { chips, paidIds } = selectHomepageHeroChips({
      entries,
      paidSlots: [
        { listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'paid-b', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'paid-c', start: '2026-01-01', end: '2026-12-31', label: 'Falmouth' },
      ],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.2,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(paidIds.sort()).toEqual(['paid-a', 'paid-b', 'paid-c'])
    expect(chips[2].paid).toBe(false)
    expect(chips.filter((chip) => chip.paid)).toHaveLength(3)
    const falmouth = chips.find((chip) => chip.id === 'paid-c')
    expect(falmouth?.title).toBe('Falmouth')
    expect(falmouth?.darkLogo).toBe(true)
  })

  test('oversized paid without label is auto-shortened to fit the widest slot', () => {
    resetHomepageHeroPaidShortenWarnings()
    const entries = [
      entry({
        id: 'paid-long',
        title: 'START2BEE COWORKING SPACE NETWORK',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(20),
    ]
    const { chips } = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-long', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    const paid = chips.find((chip) => chip.id === 'paid-long')
    expect(paid?.paid).toBe(true)
    expect(homepageHeroTitleFitsWidestSlot(paid.title)).toBe(true)
    expect(paid.title).not.toBe('START2BEE COWORKING SPACE NETWORK')
    expect(chips[2].paid).toBe(false)
  })

  test('competing long paid titles never land in a too-narrow slot (shorten or skip)', () => {
    resetHomepageHeroPaidShortenWarnings()
    const longTitles = [
      'START2BEE COWORKING SPACE NETWORK',
      'REMOTE FIRST JOBS BOARD PREMIUM',
      'FIND YOUR COLIVING COMMUNITY TODAY',
      'DIGITAL NOMAD INSURANCE WORLDWIDE',
    ]
    const paidChips = longTitles.map((title, i) => ({
      id: `paid-long-${i}`,
      title,
      image: '/images/madeira-remote-logo.webp',
      href: `/nomad_directory/#listing-paid-long-${i}`,
      paid: true,
      darkLogo: false,
    }))
    const organic = manyEntries(20).map((row) => ({
      id: row.id,
      title: row.title,
      image: row.image,
      href: `/nomad_directory/#listing-${row.id}`,
      paid: false,
      darkLogo: false,
    }))
    // Only three visible seats — four long paid must shorten or be skipped, never overflow.
    const chips = assignHomepageHeroSlots({
      paidChips,
      organicChips: organic,
      visibleIndexes: [0, 1, 3],
      random: () => 0.35,
    })
    expect(chips[2].paid).toBe(false)
    const paidPlaced = chips.filter((chip) => chip.paid)
    expect(paidPlaced.length).toBeLessThanOrEqual(3)
    paidPlaced.forEach((chip, _i, _arr) => {
      const slotIndex = chips.findIndex((row) => row.id === chip.id)
      expect(homepageHeroTitleFitsSlot(chip.title, slotIndex)).toBe(true)
    })
  })

  test('auto-shorten warning logs once per listing id across repeated resolves', () => {
    resetHomepageHeroPaidShortenWarnings()
    const entries = [
      entry({
        id: 'paid-long',
        title: 'START2BEE COWORKING SPACE NETWORK',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(10),
    ]
    const paidSlots = [{ listingId: 'paid-long', start: '2026-01-01', end: '2026-12-31' }]
    const now = new Date('2026-06-15T00:00:00Z')
    const warns = []
    const originalWarn = console.warn
    console.warn = (...args) => {
      warns.push(args.join(' '))
    }
    try {
      for (let i = 0; i < 5; i += 1) {
        selectHomepageHeroChips({
          entries,
          paidSlots,
          now,
          random: () => 0.1 + i * 0.01,
        })
      }
    } finally {
      console.warn = originalWarn
    }
    expect(warns.filter((line) => line.includes('paid-long')).length).toBe(1)
  })

  test('assignHomepageHeroSlots never puts paid into hidden indexes', () => {
    const paid = [
      {
        id: 'p1',
        title: 'P1',
        image: '/x.webp',
        href: '/n/#listing-p1',
        paid: true,
        darkLogo: false,
      },
      {
        id: 'p2',
        title: 'P2',
        image: '/x.webp',
        href: '/n/#listing-p2',
        paid: true,
        darkLogo: false,
      },
    ]
    const organic = manyEntries(12).map((row) => ({
      id: row.id,
      title: row.title,
      image: row.image,
      href: `/nomad_directory/#listing-${row.id}`,
      paid: false,
      darkLogo: false,
    }))
    const chips = assignHomepageHeroSlots({
      paidChips: paid,
      organicChips: organic,
      visibleIndexes: [0, 1, 3],
      random: () => 0,
    })
    expect(chips[0].paid).toBe(true)
    expect(chips[1].paid).toBe(true)
    expect(chips[2].paid).toBe(false)
    expect(chips[3].paid).toBe(false)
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

  test('when more paid than visible slots, only visible slots are paid', () => {
    const entries = Array.from({ length: 15 }, (_, i) =>
      entry({
        id: `paid-${i}`,
        title: `Paid ${i}`,
        image: `/images/madeira-remote-logo.webp`,
      }),
    )
    const paidSlots = entries.map((row) => ({
      listingId: row.id,
      start: '2026-01-01',
      end: '2026-12-31',
    }))
    const { chips } = selectHomepageHeroChips({
      entries: [...entries, ...manyEntries(20, { titlePrefix: 'Org' })],
      paidSlots,
      slotCount: 10,
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.4,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(chips).toHaveLength(10)
    expect(chips[2].paid).toBe(false)
    expect(chips.filter((chip) => chip.paid).length).toBe(HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.length)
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
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(swap).not.toBeNull()
    expect(selected.chips[swap.slotIndex].paid).toBe(false)
    expect(selected.chips.some((chip) => chip.id === swap.next.id)).toBe(false)
    expect(swap.next.paid).toBe(false)
    expect(swap.slotIndex).not.toBe(2)
    expect(homepageHeroTitleFitsSlot(swap.next.title, swap.slotIndex)).toBe(true)
  })

  test('visibleIndexes never picks a hidden slot', () => {
    const entries = manyEntries(30)
    const selected = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.2,
    })
    const visible = [0, 1, 3, 4, 5, 6, 7, 8, 9]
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
  test('replaces expired paid chips and inserts newly active paid into visible slots', () => {
    const entries = manyEntries(30)
    entries[0] = entry({ id: 'paid-old', title: 'Old Paid', image: '/images/madeira-remote-logo.webp' })
    entries[1] = entry({
      id: 'paid-new',
      title: 'Remote First Jobs',
      image: '/images/madeira-remote-logo.webp',
    })
    const initial = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-old', start: '2026-01-01', end: '2026-06-30' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.2,
    })
    expect(initial.chips.some((chip) => chip.id === 'paid-old' && chip.paid)).toBe(true)

    const reconciled = reconcileHomepageHeroChips({
      chips: initial.chips,
      entries,
      paidSlots: [
        { listingId: 'paid-old', start: '2026-01-01', end: '2026-06-30' },
        { listingId: 'paid-new', start: '2026-07-01', end: '2026-12-31' },
      ],
      now: new Date('2026-07-02T00:00:00Z'),
      random: () => 0.3,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(reconciled.some((chip) => chip.id === 'paid-old')).toBe(false)
    expect(reconciled.some((chip) => chip.id === 'paid-new' && chip.paid)).toBe(true)
    expect(reconciled[2].paid).toBe(false)
    expect(reconciled).toHaveLength(HOMEPAGE_HERO_SLOT_COUNT)
  })

  test('keeps Falmouth University dark tile when display label is Falmouth after reconcile', () => {
    const entries = [
      entry({
        id: 'falmouth',
        title: 'Falmouth University',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(20),
    ]
    const selected = selectHomepageHeroChips({
      entries,
      paidSlots: [
        { listingId: 'falmouth', start: '2026-01-01', end: '2026-12-31', label: 'Falmouth' },
      ],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.2,
    })
    expect(selected.chips.find((chip) => chip.id === 'falmouth')?.darkLogo).toBe(true)

    // Simulate client DOM chips that only know the display label on the title node.
    const domLike = selected.chips.map((chip) =>
      chip.id === 'falmouth' ? { ...chip, title: 'Falmouth', darkLogo: false } : chip,
    )
    const listings = buildHomepageHeroClientListings(entries)
    const reconciled = reconcileHomepageHeroChips({
      chips: domLike,
      entries: listings,
      paidSlots: [
        { listingId: 'falmouth', start: '2026-01-01', end: '2026-12-31', label: 'Falmouth' },
      ],
      now: new Date('2026-06-15T00:00:00Z'),
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      random: () => 0.2,
    })
    const falmouth = reconciled.find((chip) => chip.id === 'falmouth')
    expect(falmouth?.title).toBe('Falmouth')
    expect(falmouth?.darkLogo).toBe(true)
  })

  test('moves paid chips out of hidden sticker slots', () => {
    const entries = manyEntries(20)
    entries[0] = entry({ id: 'paid-a', title: 'Paid A', image: '/images/madeira-remote-logo.webp' })
    const chips = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.1,
    }).chips
    chips[2] = {
      id: 'paid-a',
      title: 'Paid A',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-paid-a',
      paid: true,
      darkLogo: false,
    }
    const reconciled = reconcileHomepageHeroChips({
      chips,
      entries,
      paidSlots: [{ listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      random: () => 0.2,
    })
    expect(reconciled[2].paid).toBe(false)
    expect(reconciled.some((chip, index) => chip.id === 'paid-a' && chip.paid && index !== 2)).toBe(true)
  })
})

describe('homepage hero client payload', () => {
  test('client listings are slim, include darkLogo, and JSON escapes script breakers', () => {
    const listings = buildHomepageHeroClientListings([
      entry({ id: 'a', title: 'Safe', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'b', title: 'Nope', image: '' }),
      entry({ id: 'c', title: 'Falmouth University', image: '/images/madeira-remote-logo.webp' }),
    ])
    expect(listings).toEqual([
      {
        id: 'a',
        title: 'Safe',
        image: '/images/madeira-remote-logo.webp',
        href: '/nomad_directory/#listing-a',
        darkLogo: false,
      },
      {
        id: 'c',
        title: 'Falmouth University',
        image: '/images/madeira-remote-logo.webp',
        href: '/nomad_directory/#listing-c',
        darkLogo: true,
      },
    ])
    const json = serializeHomepageHeroClientData({
      listings: [
        {
          id: 'x',
          title: '</script>Hi',
          image: '/x.webp',
          href: '/nomad_directory/#listing-x',
          darkLogo: false,
        },
      ],
    })
    expect(json.includes('<')).toBe(false)
    expect(json.includes('\\u003c/script>')).toBe(true)
  })
})

describe('homepage hero distribution balance', () => {
  /** Short titles fit every slot; long titles only fit the widest 1–2 desktop seats. */
  function balancedWidthPool() {
    const short = Array.from({ length: 36 }, (_, i) => {
      const a = String.fromCharCode(97 + (i % 26))
      const b = String.fromCharCode(97 + ((i * 3) % 26))
      return entry({
        id: `short-${i}`,
        title: `${a}${b}${i % 10}`,
        image: '/images/madeira-remote-logo.webp',
      })
    })
    // Near the widest original footprint without exceeding it.
    const longSeeds = [
      'Remote First Jobs',
      'Remote First Jobz',
      'Remote First Jobx',
      'Remote First Joby',
      'Mubboo Flights X',
      'Mubboo Flights Y',
      'Mubboo Flights Z',
      'Nomad Love Labs',
      'SWAP Coworkings',
      'Find Colivings',
      'Remote Tribe Lab',
      'Nomad Desk Labs',
    ]
    const long = longSeeds
      .filter((title) => homepageHeroTitleFitsWidestSlot(title))
      .map((title, i) =>
        entry({
          id: `long-${i}`,
          title,
          image: '/images/madeira-remote-logo.webp',
        }),
      )
    return [...short, ...long]
  }

  test(
    'initial loads: longest-title group exposure within ~3x of shortest group',
    () => {
      const entries = balancedWidthPool()
      const poolIds = new Set(buildHomepageHeroPool(entries).map((chip) => chip.id))
      const shortIds = entries.filter((row) => row.id.startsWith('short-') && poolIds.has(row.id))
      const longIds = entries.filter((row) => row.id.startsWith('long-') && poolIds.has(row.id))
      expect(shortIds.length).toBeGreaterThan(20)
      expect(longIds.length).toBeGreaterThan(6)

      const counts = new Map()
      const loads = 2000
      for (let i = 0; i < loads; i += 1) {
        let seed = (i * 1103515245 + 12345) >>> 0
        const random = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0
          return seed / 0x100000000
        }
        const { chips } = selectHomepageHeroChips({
          entries,
          paidSlots: [],
          random,
          visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
        })
        chips.forEach((chip) => {
          if (!poolIds.has(chip.id)) return
          counts.set(chip.id, (counts.get(chip.id) || 0) + 1)
        })
      }

      const shortAvg =
        shortIds.reduce((sum, row) => sum + (counts.get(row.id) || 0), 0) / shortIds.length
      const longAvg = longIds.reduce((sum, row) => sum + (counts.get(row.id) || 0), 0) / longIds.length
      const ratio = shortAvg / Math.max(longAvg, 0.0001)
      expect(shortAvg).toBeGreaterThan(0)
      expect(longAvg).toBeGreaterThan(0)
      // Target: longest within ~2-3x of shortest (ratio short/long ≤ 3), not ~20x.
      expect(ratio).toBeLessThanOrEqual(3.2)
    },
    { timeout: 60000 },
  )

  test(
    'swaps: no single desktop slot exceeds ~22% over 20k picks; avoids back-to-back repeats',
    () => {
      const entries = balancedWidthPool()
      let seed = 42
      const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      let selected = selectHomepageHeroChips({
        entries,
        paidSlots: [],
        random,
        visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      })
      const slotHits = Object.fromEntries(HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.map((i) => [i, 0]))
      let lastSlotIndex
      let backToBack = 0
      const appearanceCounts = {}
      selected.chips.forEach((chip) => {
        appearanceCounts[chip.id] = (appearanceCounts[chip.id] || 0) + 1
      })
      const swaps = 20000
      for (let i = 0; i < swaps; i += 1) {
        const pick = pickHomepageHeroSwap({
          chips: selected.chips,
          entries,
          paidSlots: [],
          random,
          visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
          lastSlotIndex,
          appearanceCounts,
        })
        expect(pick).not.toBeNull()
        if (lastSlotIndex !== undefined && pick.slotIndex === lastSlotIndex) backToBack += 1
        slotHits[pick.slotIndex] += 1
        selected.chips[pick.slotIndex] = pick.next
        appearanceCounts[pick.next.id] = (appearanceCounts[pick.next.id] || 0) + 1
        lastSlotIndex = pick.slotIndex
      }
      const shares = HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.map((i) => slotHits[i] / swaps)
      const maxShare = Math.max(...shares)
      const minShare = Math.min(...shares)
      expect(maxShare).toBeLessThanOrEqual(0.22)
      expect(minShare).toBeGreaterThanOrEqual(0.04)
      expect(maxShare / minShare).toBeLessThanOrEqual(4)
      expect(backToBack / swaps).toBeLessThanOrEqual(0.05)
    },
    { timeout: 60000 },
  )
})
