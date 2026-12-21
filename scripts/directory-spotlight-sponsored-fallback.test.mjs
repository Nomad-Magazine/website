import { describe, expect, test } from 'bun:test'
import {
  buildSpotlightListings,
  selectSpotlightListings,
  spotlightFallbackHost,
} from '../src/utils/directory-spotlight.ts'

const MISSING_SHOT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const WITH_SHOT_ID = '67e582db1f229a9d1645ba45' // present in directory-screenshots.json

function entry(overrides = {}) {
  return {
    id: MISSING_SHOT_ID,
    title: 'Nomad Cruise',
    category: 'Community',
    description: 'Community cruises for remote workers.',
    offer: '',
    website: 'https://www.nomadcruise.com/',
    image: '/images/directory-logos/nomad-cruise.webp',
    location: 'Remote',
    country: '',
    ...overrides,
  }
}

describe('buildSpotlightListings sponsored without screenshot', () => {
  test('drops organic listings without a static screenshot', () => {
    const listings = buildSpotlightListings([entry()], new Map())
    expect(listings.find((row) => row.id === MISSING_SHOT_ID)).toBeUndefined()
  })

  test('always includes active sponsored listings without a screenshot', () => {
    const sponsored = new Set([MISSING_SHOT_ID])
    const badges = new Map([[MISSING_SHOT_ID, 'Featured']])
    const listings = buildSpotlightListings([entry()], new Map(), {
      sponsoredIds: sponsored,
      badgeLabels: badges,
    })
    expect(listings).toHaveLength(1)
    expect(listings[0]).toMatchObject({
      id: MISSING_SHOT_ID,
      title: 'Nomad Cruise',
      screenshot: null,
      badgeLabel: 'Featured',
      website: 'https://www.nomadcruise.com/',
    })
  })

  test('selectSpotlightListings keeps sponsored card with null screenshot and custom badge', () => {
    const sponsored = new Set([MISSING_SHOT_ID])
    const built = buildSpotlightListings(
      [
        entry(),
        entry({
          id: WITH_SHOT_ID,
          title: 'Kiez',
          description: 'Coworking with a static shot.',
          image: '/images/x.webp',
          website: 'https://example.com/',
        }),
        entry({
          id: 'free-1',
          title: 'Free One',
          description: 'Needs shot so excluded unless present.',
          image: '/images/x.webp',
        }),
        entry({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          title: 'Free Two',
          description: 'Also missing shot.',
          image: '/images/x.webp',
        }),
      ],
      new Map(),
      {
        sponsoredIds: sponsored,
        badgeLabels: new Map([[MISSING_SHOT_ID, 'Partner']]),
      },
    )

    expect(built.some((row) => row.id === MISSING_SHOT_ID)).toBe(true)
    expect(built.find((row) => row.id === MISSING_SHOT_ID)?.badgeLabel).toBe('Partner')

    // Pad pool with the known-shot listing so select has enough cards.
    const pool = [
      ...built,
      {
        id: 'pad-1',
        title: 'Pad 1',
        category: 'App',
        description: 'Pad',
        image: '/x.webp',
        screenshot: '/y.webp',
        website: '',
        addedAt: '',
        country: '',
        continent: '',
        logoBoxClass: '',
        logoImageClass: '',
      },
      {
        id: 'pad-2',
        title: 'Pad 2',
        category: 'App',
        description: 'Pad',
        image: '/x.webp',
        screenshot: '/y.webp',
        website: '',
        addedAt: '',
        country: '',
        continent: '',
        logoBoxClass: '',
        logoImageClass: '',
      },
      {
        id: 'pad-3',
        title: 'Pad 3',
        category: 'App',
        description: 'Pad',
        image: '/x.webp',
        screenshot: '/y.webp',
        website: '',
        addedAt: '',
        country: '',
        continent: '',
        logoBoxClass: '',
        logoImageClass: '',
      },
    ]

    const chosen = selectSpotlightListings(pool, 'all', '', sponsored, 4)
    expect(chosen.some((row) => row.id === MISSING_SHOT_ID)).toBe(true)
    expect(chosen.find((row) => row.id === MISSING_SHOT_ID)?.badgeLabel).toBe('Partner')
    expect(chosen.find((row) => row.id === MISSING_SHOT_ID)?.screenshot).toBeNull()
  })

  test('spotlightFallbackHost prefers website hostname', () => {
    expect(
      spotlightFallbackHost({ website: 'https://www.nomadcruise.com/deck', title: 'Nomad Cruise' }),
    ).toBe('nomadcruise.com')
    expect(spotlightFallbackHost({ website: '', title: 'Nomad Cruise' })).toBe('Nomad Cruise')
  })
})

describe('spotlight card fallback wiring', () => {
  test('DirectorySpotlightRow renders branded fallback + custom badge_label', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const source = readFileSync(join(import.meta.dir, '../src/components/DirectorySpotlightRow.astro'), 'utf8')
    expect(source).toContain('data-spotlight-fallback')
    expect(source).toContain('spotlightFallbackHost')
    expect(source).toContain('item.badgeLabel')
    expect(source).toContain('spotlightCardLink')
    expect(source).toContain('sponsoredListing: sponsored')
  })

  test('homepage and directory pages pass sponsoredIds into buildSpotlightListings', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    for (const rel of [
      '../src/pages/index.astro',
      '../src/pages/nomad_directory/index.astro',
      '../src/pages/nomad_directory/[slug].astro',
    ]) {
      const page = readFileSync(join(import.meta.dir, rel), 'utf8')
      expect(page).toContain('sponsoredIds:')
      expect(page).toContain('badgeLabels:')
      expect(page).toContain('buildSpotlightListings')
    }
  })
})
