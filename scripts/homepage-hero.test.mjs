import { describe, expect, test } from 'bun:test'
import {
  HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
  HOMEPAGE_HERO_MOBILE_VISIBLE_INDEXES,
  HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES,
  HOMEPAGE_HERO_SLOT_COUNT,
  HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM,
  HOMEPAGE_HERO_SWAP_ANIM_MS,
  HOMEPAGE_HERO_SWAP_MS,
  HOMEPAGE_HERO_WIDEST_SLOT_INDEX,
  HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
  assignHomepageHeroSlots,
  buildHomepageHeroClientListings,
  buildHomepageHeroPool,
  estimateHomepageHeroTitleWidthEm,
  fitHomepageHeroOrganicTitle,
  homepageHeroLabelEndsWithStopwordOrSeparator,
  homepageHeroLogoAvailable,
  homepageHeroNeedsDarkLogo,
  homepageHeroTitleFitsSlot,
  homepageHeroTitleFitsWidestSlot,
  isHomepageHeroDisplayLabelSafe,
  isHomepageHeroGenericStubLabel,
  isHomepageHeroPaidActive,
  isMeaningfulHomepageHeroPaidTitle,
  isMeaningfulHomepageHeroTitle,
  loadHomepageHeroPaidSlots,
  loadHomepageHeroShortLabel,
  pickHomepageHeroSwap,
  reconcileHomepageHeroChips,
  resetHomepageHeroPaidShortenWarnings,
  selectHomepageHeroChips,
  serializeHomepageHeroClientData,
  shortenHomepageHeroTitleToWidth,
} from '../src/utils/homepage-hero.ts'
import { readFileSync } from 'node:fs'
import logoFiles from '../src/utils/directory-logo-files.json'
import { directoryLogoUrlOverrides } from '../src/const/nomadDirectoryWhiteLogos.ts'

function loadRealDirectoryEntries() {
  const localLogos = new Set(logoFiles)
  const { records } = JSON.parse(
    readFileSync('src/utils/nomad_cache_table_6857167d82358a0f5e038c3f.json', 'utf8'),
  )
  return records
    .filter((record) => record.sf4ad525dd && record.title)
    .map((record) => {
      const localLogo = `/images/directory-logos/${record.id}.webp`
      return {
        id: String(record.id),
        title: String(record.title),
        image: record.managedImage
          ? record.image
          : directoryLogoUrlOverrides[record.title] ||
            (localLogos.has(`${record.id}.webp`) ? localLogo : ''),
      }
    })
}

function titleLengthGroups(pool) {
  const scored = [...pool].sort(
    (a, b) => estimateHomepageHeroTitleWidthEm(a.title) - estimateHomepageHeroTitleWidthEm(b.title),
  )
  const n = scored.length
  const third = Math.max(1, Math.floor(n / 3))
  return {
    short: scored.slice(0, third),
    medium: scored.slice(third, n - third),
    long: scored.slice(n - third),
  }
}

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

  test('shorten keeps leading whole words only (never mid-word)', () => {
    const short = shortenHomepageHeroTitleToWidth(
      'START2BEE COWORKING SPACE NETWORK',
      HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
    )
    expect(short).toBe('START2BEE')
    expect(homepageHeroTitleFitsWidestSlot(short)).toBe(true)
    expect(isMeaningfulHomepageHeroPaidTitle('START2BEE COWORKING SPACE NETWORK', short)).toBe(true)
    expect(short.includes('…')).toBe(false)
    // Too narrow for the first whole word → empty, not a mid-word cut like "START2B".
    expect(shortenHomepageHeroTitleToWidth('START2BEE COWORKING', 3)).toBe('')
    expect(isMeaningfulHomepageHeroPaidTitle('Nomad Shophouse', 'Nomad')).toBe(false)
  })
})

describe('homepage hero pool filtering', () => {
  test('keeps logo listings, shortens wide organic titles, drops empty images / duplicates', () => {
    const pool = buildHomepageHeroPool([
      entry({ id: 'a', title: 'Zenvify', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'b', title: 'No Logo', image: '' }),
      entry({
        id: '67e58262b1702d6bc713a53d',
        title: 'START2BEE COWORKING SPACE',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({ id: 'd', title: 'zenvify', image: '/images/madeira-remote-logo.webp' }),
      entry({ id: 'e', title: 'Kilobat', image: '/images/madeira-remote-logo.webp' }),
      entry({
        id: 'f',
        title: 'Nomad Photographer',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: 'g',
        title: 'SmartStackHubPro',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: 'h',
        title: 'How to Be a Digital Nomad',
        image: '/images/madeira-remote-logo.webp',
      }),
    ])
    expect(pool.map((chip) => chip.id)).toEqual(['67e58262b1702d6bc713a53d', 'a', 'e'])
    const start2bee = pool.find((chip) => chip.id === '67e58262b1702d6bc713a53d')
    expect(start2bee?.title).toBe('START2BEE')
    expect(start2bee?.brandTitle).toBe('START2BEE COWORKING SPACE')
    expect(homepageHeroTitleFitsWidestSlot(start2bee.title)).toBe(true)
    expect(pool.every((chip) => chip.href.startsWith('/nomad_directory/#listing-'))).toBe(true)
    expect(pool.every((chip) => chip.paid === false)).toBe(true)
  })

  test('skips missing local directory-logo files and marks white logos dark from brand title', () => {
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
      entry({
        id: '68efb861417b3f2b09552228',
        title: 'Falmouth University',
        image: '/images/madeira-remote-logo.webp',
      }),
    ])
    expect(pool.map((chip) => chip.id).sort()).toEqual(['68efb861417b3f2b09552228', 'suma'])
    const falmouth = pool.find((chip) => chip.id === '68efb861417b3f2b09552228')
    expect(falmouth?.title).toBe('Falmouth')
    expect(falmouth?.brandTitle).toBe('Falmouth University')
    expect(falmouth?.darkLogo).toBe(true)
    expect(pool.find((chip) => chip.id === 'suma')?.darkLogo).toBe(true)
  })

  test('organic fit uses curated / separator rules and rejects misleading stubs', () => {
    expect(fitHomepageHeroOrganicTitle('Kilobat')).toBe('Kilobat')
    expect(
      fitHomepageHeroOrganicTitle('START2BEE COWORKING', undefined, {
        listingId: '67e58262b1702d6bc713a53d',
      }),
    ).toBe('START2BEE')
    expect(fitHomepageHeroOrganicTitle('Nomad Photographer')).toBeNull()
    expect(fitHomepageHeroOrganicTitle('SmartStackHubPro')).toBeNull()
    expect(fitHomepageHeroOrganicTitle('How to Be a Digital Nomad')).toBeNull()
    expect(fitHomepageHeroOrganicTitle('Portugal Residency Advisors')).toBeNull()
    expect(fitHomepageHeroOrganicTitle('BaybayinHUB (Philippines)')).toBe('BaybayinHUB')
    expect(
      fitHomepageHeroOrganicTitle('The Broke Backpacker', undefined, {
        listingId: '692396acf0da83bbdcd575d8',
      }),
    ).toBe('Broke Backpacker')
    expect(loadHomepageHeroShortLabel('6a9960455095165d7a188fd9')).toBe('PLACE Phuket')
    expect(isMeaningfulHomepageHeroTitle('Coliving Community', 'Coliving')).toBe(false)
    expect(isHomepageHeroDisplayLabelSafe('How to Be', { shortened: true })).toBe(false)
    expect(homepageHeroLabelEndsWithStopwordOrSeparator('Scaglia y')).toBe(true)
    expect(isHomepageHeroGenericStubLabel('Digital Nomad')).toBe(true)
  })

  test('real-data pool labels never end on stopwords and stay unique', () => {
    const entries = loadRealDirectoryEntries()
    const pool = buildHomepageHeroPool(entries)
    expect(pool.length).toBeGreaterThan(180)
    const shown = pool.map((chip) => chip.title)
    expect(new Set(shown.map((label) => label.toLowerCase())).size).toBe(shown.length)
    for (const chip of pool) {
      expect(homepageHeroLabelEndsWithStopwordOrSeparator(chip.title)).toBe(false)
      if (chip.title !== chip.brandTitle && !loadHomepageHeroShortLabel(chip.id)) {
        expect(isHomepageHeroGenericStubLabel(chip.title)).toBe(false)
      }
    }
  })

  test('multi-location Unicorn curated labels stay distinct; Betahaus collapses to one', () => {
    const pool = buildHomepageHeroPool([
      entry({
        id: '67e59764ebd46aa13ae0a55c',
        title: 'Unicorn Workspaces Avenidas Novas',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: '67e59768a466d1d03d13a5f1',
        title: 'Unicorn Workspaces Liberdade',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: '67e597481dd60da06b60599a',
        title: 'Unicorn Workspaces Marquês',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: '67e5947643d85b86a426441a',
        title: 'Betahaus Kreuzberg',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: '67e5963699f083857445ba2a',
        title: 'Betahaus Moritzplatz',
        image: '/images/madeira-remote-logo.webp',
      }),
    ])
    expect(pool.filter((chip) => chip.brandTitle.startsWith('Unicorn')).map((chip) => chip.title).sort()).toEqual([
      'Unicorn Avenidas',
      'Unicorn Liberdade',
      'Unicorn Marquês',
    ])
    expect(pool.filter((chip) => chip.brandTitle.startsWith('Betahaus'))).toHaveLength(1)
    expect(pool.find((chip) => chip.brandTitle.startsWith('Betahaus'))?.title).toBe('Betahaus')
  })

  test('real-data pool breakdown: logos, safe shorten, duplicates', () => {
    const entries = loadRealDirectoryEntries()
    const live = entries.length
    const pool = buildHomepageHeroPool(entries)
    let missingLogo = 0
    for (const row of entries) {
      if (!homepageHeroLogoAvailable(row.image)) missingLogo += 1
    }
    const shortened = pool.filter((chip) => chip.title !== chip.brandTitle)
    expect(live).toBeGreaterThan(250)
    expect(pool.length).toBeGreaterThan(180)
    expect(pool.length).toBeLessThan(live)
    expect(shortened.length).toBeGreaterThan(20)
    expect(missingLogo).toBeGreaterThan(0)
    expect(pool.some((chip) => chip.darkLogo)).toBe(true)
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

  test('oversized paid without label shortens to a meaningful whole-word name', () => {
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
    expect(paid.title).toBe('START2BEE')
    expect(homepageHeroTitleFitsWidestSlot(paid.title)).toBe(true)
    expect(chips[2].paid).toBe(false)
  })

  test('paid title that would become a generic singleton is skipped', () => {
    resetHomepageHeroPaidShortenWarnings()
    const entries = [
      entry({
        id: 'paid-nomad',
        // Wider than every seat as a full title; word-boundary shorten yields generic "Nomad".
        title: 'Nomad Supercalifragilisticexpialidocious Hub',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(20),
    ]
    const warns = []
    const originalWarn = console.warn
    console.warn = (...args) => {
      warns.push(args.join(' '))
    }
    try {
      const { chips, paidIds } = selectHomepageHeroChips({
        entries,
        paidSlots: [{ listingId: 'paid-nomad', start: '2026-01-01', end: '2026-12-31' }],
        now: new Date('2026-06-15T00:00:00Z'),
        random: () => 0,
        visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      })
      expect(paidIds.includes('paid-nomad')).toBe(false)
      expect(chips.some((chip) => chip.id === 'paid-nomad')).toBe(false)
      expect(warns.some((line) => line.includes('paid-nomad') && line.includes('skipping'))).toBe(true)
    } finally {
      console.warn = originalWarn
    }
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
    // Only three visible seats — four long paid must shorten meaningfully or be skipped, never overflow.
    const chips = assignHomepageHeroSlots({
      paidChips,
      organicChips: organic,
      visibleIndexes: [0, 1, 3],
      random: () => 0.35,
    })
    expect(chips[2].paid).toBe(false)
    const paidPlaced = chips.filter((chip) => chip.paid)
    expect(paidPlaced.length).toBeLessThanOrEqual(3)
    paidPlaced.forEach((chip) => {
      const slotIndex = chips.findIndex((row) => row.id === chip.id)
      expect(homepageHeroTitleFitsSlot(chip.title, slotIndex)).toBe(true)
      expect(chip.title.includes('START2B') && chip.title !== 'START2BEE' ? false : true).toBe(true)
      const original = longTitles.find((_, i) => `paid-long-${i}` === chip.id)
      if (original && chip.title !== original) {
        expect(isMeaningfulHomepageHeroPaidTitle(original, chip.title)).toBe(true)
      }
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
  test('swap timing constants are ~5.5s interval with 400–600ms crossfade', () => {
    expect(HOMEPAGE_HERO_SWAP_MS).toBe(5500)
    expect(HOMEPAGE_HERO_SWAP_ANIM_MS).toBeGreaterThanOrEqual(400)
    expect(HOMEPAGE_HERO_SWAP_ANIM_MS).toBeLessThanOrEqual(600)
  })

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

  test('active paid chips stay pinned across many swap picks', () => {
    const entries = manyEntries(40)
    entries[0] = entry({ id: 'paid-a', title: 'Paid Alpha', image: '/images/madeira-remote-logo.webp' })
    entries[1] = entry({ id: 'paid-b', title: 'Paid Beta', image: '/images/madeira-remote-logo.webp' })
    const paidSlots = [
      { listingId: 'paid-a', start: '2026-01-01', end: '2026-12-31' },
      { listingId: 'paid-b', start: '2026-01-01', end: '2026-12-31' },
    ]
    const now = new Date('2026-06-15T00:00:00Z')
    let selected = selectHomepageHeroChips({
      entries,
      paidSlots,
      now,
      random: () => 0.2,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(selected.chips.filter((chip) => chip.paid).map((chip) => chip.id).sort()).toEqual([
      'paid-a',
      'paid-b',
    ])
    const paidSlotIndexes = selected.chips
      .map((chip, index) => (chip.paid ? index : -1))
      .filter((index) => index >= 0)
    const appearanceCounts = {}
    selected.chips.forEach((chip) => {
      appearanceCounts[chip.id] = (appearanceCounts[chip.id] || 0) + 1
    })
    let lastSlotIndex
    for (let i = 0; i < 80; i += 1) {
      let seed = (i * 1664525 + 1013904223) >>> 0
      const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      const swap = pickHomepageHeroSwap({
        chips: selected.chips,
        entries,
        paidSlots,
        now,
        random,
        visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
        lastSlotIndex,
        appearanceCounts,
      })
      expect(swap).not.toBeNull()
      expect(paidSlotIndexes.includes(swap.slotIndex)).toBe(false)
      expect(selected.chips[swap.slotIndex].paid).toBe(false)
      expect(swap.next.paid).toBe(false)
      expect(['paid-a', 'paid-b'].includes(swap.next.id)).toBe(false)
      selected.chips[swap.slotIndex] = swap.next
      appearanceCounts[swap.next.id] = (appearanceCounts[swap.next.id] || 0) + 1
      lastSlotIndex = swap.slotIndex
    }
    expect(selected.chips.filter((chip) => chip.paid).map((chip) => chip.id).sort()).toEqual([
      'paid-a',
      'paid-b',
    ])
  })

  test('returns null when every visible seat is an active paid chip', () => {
    const entries = manyEntries(20)
    const paidSlots = HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.map((index) => ({
      listingId: `id-${index}`,
      start: '2026-01-01',
      end: '2026-12-31',
    }))
    // Ensure each paid id exists in the entry pool.
    paidSlots.forEach((slot, i) => {
      entries[i] = entry({
        id: slot.listingId,
        title: `Paid${i}`,
        image: '/images/madeira-remote-logo.webp',
      })
    })
    const selected = selectHomepageHeroChips({
      entries,
      paidSlots,
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.1,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(
      HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.every((index) => selected.chips[index].paid),
    ).toBe(true)
    const swap = pickHomepageHeroSwap({
      chips: selected.chips,
      entries,
      paidSlots,
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.4,
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
    })
    expect(swap).toBeNull()
  })

  test('mobile visible indexes always include active paid chips that fit', () => {
    const entries = manyEntries(30)
    entries[0] = entry({
      id: 'paid-mobile',
      title: 'Paid Mobile',
      image: '/images/madeira-remote-logo.webp',
    })
    const { chips, paidIds } = selectHomepageHeroChips({
      entries,
      paidSlots: [{ listingId: 'paid-mobile', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      random: () => 0.25,
      visibleIndexes: HOMEPAGE_HERO_MOBILE_VISIBLE_INDEXES,
    })
    expect(paidIds).toEqual(['paid-mobile'])
    expect(chips.some((chip) => chip.id === 'paid-mobile' && chip.paid)).toBe(true)
    chips.forEach((chip, index) => {
      expect(homepageHeroTitleFitsSlot(chip.title, index)).toBe(true)
    })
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

  test('reconcile keeps slot-fitted paid titles instead of restoring overflow full titles', () => {
    resetHomepageHeroPaidShortenWarnings()
    const entries = [
      entry({
        id: 'paid-start',
        title: 'START2BEE COWORKING SPACE NETWORK',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: 'paid-casa',
        title: 'Casa Gori Coliving',
        image: '/images/madeira-remote-logo.webp',
      }),
      entry({
        id: 'paid-nomad',
        title: 'Nomad Shophouse',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(20),
    ]
    // Server already fitted titles into concrete seats.
    const chips = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.1,
    }).chips
    chips[1] = {
      id: 'paid-start',
      title: 'START2BEE',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-paid-start',
      paid: true,
      darkLogo: false,
    }
    chips[5] = {
      id: 'paid-casa',
      title: 'Casa Gori',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-paid-casa',
      paid: true,
      darkLogo: false,
    }
    chips[7] = {
      id: 'paid-nomad',
      title: 'Nomad',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-paid-nomad',
      paid: true,
      darkLogo: false,
    }
    const reconciled = reconcileHomepageHeroChips({
      chips,
      entries: buildHomepageHeroClientListings(entries),
      paidSlots: [
        { listingId: 'paid-start', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'paid-casa', start: '2026-01-01', end: '2026-12-31' },
        { listingId: 'paid-nomad', start: '2026-01-01', end: '2026-12-31' },
      ],
      now: new Date('2026-06-15T00:00:00Z'),
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      random: () => 0.2,
    })
    reconciled.forEach((chip, index) => {
      expect(homepageHeroTitleFitsSlot(chip.title, index)).toBe(true)
    })
    const start = reconciled.find((chip) => chip.id === 'paid-start')
    expect(start?.title).toBe('START2BEE')
    const casa = reconciled.find((chip) => chip.id === 'paid-casa')
    // May stay as Casa Gori in a medium seat or move to a wider seat as full title —
    // never the overflow "Casa Gori Coliving" in a seat that cannot hold it.
    if (casa) {
      const slot = reconciled.findIndex((chip) => chip.id === 'paid-casa')
      expect(homepageHeroTitleFitsSlot(casa.title, slot)).toBe(true)
      if (casa.title === 'Casa Gori Coliving') {
        expect(homepageHeroTitleFitsSlot('Casa Gori Coliving', slot)).toBe(true)
      }
    }
    // "Nomad" alone is not a meaningful keep for "Nomad Shophouse" — relocate or skip.
    const nomad = reconciled.find((chip) => chip.id === 'paid-nomad' && chip.paid)
    if (nomad) {
      expect(nomad.title).not.toBe('Nomad')
      const slot = reconciled.findIndex((chip) => chip.id === 'paid-nomad')
      expect(homepageHeroTitleFitsSlot(nomad.title, slot)).toBe(true)
    }
  })

  test('moving paid out of sticker-3 only uses a width-fitting visible seat', () => {
    const entries = [
      entry({
        id: 'paid-wide',
        title: 'Remote First Jobs',
        image: '/images/madeira-remote-logo.webp',
      }),
      ...manyEntries(20),
    ]
    const chips = selectHomepageHeroChips({
      entries,
      paidSlots: [],
      random: () => 0.1,
    }).chips
    // Force a wide paid title into hidden sticker-3.
    chips[2] = {
      id: 'paid-wide',
      title: 'Remote First Jobs',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-paid-wide',
      paid: true,
      darkLogo: false,
    }
    // Make every visible organic seat too narrow except the widest (slot 4).
    for (const index of HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES) {
      if (index === 4) continue
      chips[index] = {
        id: `narrow-${index}`,
        title: 'Go',
        image: '/images/madeira-remote-logo.webp',
        href: `/nomad_directory/#listing-narrow-${index}`,
        paid: false,
        darkLogo: false,
      }
    }
    chips[4] = {
      id: 'organic-wide',
      title: 'WideSeat',
      image: '/images/madeira-remote-logo.webp',
      href: '/nomad_directory/#listing-organic-wide',
      paid: false,
      darkLogo: false,
    }
    const reconciled = reconcileHomepageHeroChips({
      chips,
      entries,
      paidSlots: [{ listingId: 'paid-wide', start: '2026-01-01', end: '2026-12-31' }],
      now: new Date('2026-06-15T00:00:00Z'),
      visibleIndexes: HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES,
      random: () => 0.2,
    })
    expect(reconciled[2].paid).toBe(false)
    expect(reconciled[4].id).toBe('paid-wide')
    expect(reconciled[4].title).toBe('Remote First Jobs')
    reconciled.forEach((chip, index) => {
      expect(homepageHeroTitleFitsSlot(chip.title, index)).toBe(true)
    })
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
  function desktopFitCount(title) {
    return HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.filter((index) =>
      homepageHeroTitleFitsSlot(title, index),
    ).length
  }

  test(
    'real-data initial loads: every eligible can appear; length groups near structural bound',
    () => {
      const entries = loadRealDirectoryEntries()
      const pool = buildHomepageHeroPool(entries)
      expect(pool.length).toBeGreaterThan(100)
      const groups = titleLengthGroups(pool)
      expect(groups.short.length).toBeGreaterThan(20)
      expect(groups.long.length).toBeGreaterThan(20)
      const counts = new Map()
      const seen = new Map()
      const loads = 3000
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
          seen.set(chip.id, (seen.get(chip.id) || 0) + 1)
        })
        // Ratio uses desktop-visible seats only — sticker-3 is hidden on desktop SSR.
        HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.forEach((index) => {
          const chip = chips[index]
          if (!chip) return
          counts.set(chip.id, (counts.get(chip.id) || 0) + 1)
        })
      }

      const avg = (rows) =>
        rows.reduce((sum, row) => sum + (counts.get(row.id) || 0), 0) / Math.max(rows.length, 1)
      const shortAvg = avg(groups.short)
      const longAvg = avg(groups.long)
      const widthRatio = shortAvg / Math.max(longAvg, 0.0001)
      expect(shortAvg).toBeGreaterThan(0)
      expect(longAvg).toBeGreaterThan(0)
      // Longest third mostly shares only 1–2 desktop seats with mid-length names.
      // Reserving the exclusive wide seat + fair shuffle drops the prior ~5.3x+ starvation;
      // geometric floor with this collage is about 4–6x for equal width terciles once unsafe
      // long titles are excluded from the pool.
      expect(widthRatio).toBeLessThanOrEqual(5.6)
      // Medium-width titles (middle tercile) must not be permanently crowded out.
      const mediumNever = groups.medium.filter((chip) => !seen.get(chip.id))
      expect(mediumNever.map((chip) => chip.title)).toEqual([])
      const neverShown = pool.filter((chip) => !seen.get(chip.id))
      expect(neverShown.map((chip) => chip.title)).toEqual([])
      // Spot-check: exclusive widest-only titles each get a fair turn at slot 4.
      const exclusiveWide = groups.long.filter((chip) => desktopFitCount(chip.title) === 1)
      expect(exclusiveWide.length).toBeGreaterThan(10)
      const exclusiveAvg = avg(exclusiveWide)
      expect(exclusiveAvg).toBeGreaterThanOrEqual((loads / exclusiveWide.length) * 0.75)
    },
    { timeout: 120000 },
  )

  test(
    'real-data swaps: uniform slots, no back-to-back, length exposure improved',
    () => {
      const entries = loadRealDirectoryEntries()
      const pool = buildHomepageHeroPool(entries)
      const groups = titleLengthGroups(pool)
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
      const swapCounts = new Map()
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
        swapCounts.set(pick.next.id, (swapCounts.get(pick.next.id) || 0) + 1)
        lastSlotIndex = pick.slotIndex
      }
      const shares = HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES.map((i) => slotHits[i] / swaps)
      const maxShare = Math.max(...shares)
      const minShare = Math.min(...shares)
      expect(maxShare).toBeLessThanOrEqual(0.25)
      expect(minShare).toBeGreaterThanOrEqual(0.04)
      expect(maxShare / minShare).toBeLessThanOrEqual(5)
      expect(backToBack / swaps).toBeLessThanOrEqual(0.05)

      const avgSwaps = (rows) =>
        rows.reduce((sum, row) => sum + (swapCounts.get(row.id) || 0), 0) / rows.length
      const shortAvg = avgSwaps(groups.short)
      const longAvg = avgSwaps(groups.long)
      const ratio = shortAvg / Math.max(longAvg, 0.0001)
      expect(shortAvg).toBeGreaterThan(0)
      expect(longAvg).toBeGreaterThan(0)
      // Was ~13x with scarcity×rarity weighting; least-shown + neediest-seat bias targets ≤3x.
      expect(ratio).toBeLessThanOrEqual(3)
    },
    { timeout: 120000 },
  )
})
