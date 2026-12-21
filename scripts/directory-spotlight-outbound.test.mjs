import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DIRECTORY_OUTBOUND_SPONSORED,
  DIRECTORY_OUTBOUND_UGC,
} from '../src/utils/directory-outbound-rel.ts'
import {
  buildSpotlightListings,
  spotlightCardLink,
  spotlightDirectoryHref,
  spotlightSafeWebsite,
} from '../src/utils/directory-spotlight.ts'

const WITH_SHOT_ID = '67e582db1f229a9d1645ba45'

function entry(overrides = {}) {
  return {
    id: WITH_SHOT_ID,
    title: 'Kiez',
    category: 'Coworking',
    description: 'Coworking space with a static screenshot.',
    offer: '',
    website: 'https://example.com/',
    image: '/images/directory-logos/kiez.webp',
    location: 'Berlin',
    country: 'Germany',
    ...overrides,
  }
}

describe('spotlightSafeWebsite', () => {
  test('keeps validated http(s) URLs', () => {
    expect(spotlightSafeWebsite('https://example.com/path')).toBe('https://example.com/path')
    expect(spotlightSafeWebsite('http://www.kiez-buero.de/')).toBe('http://www.kiez-buero.de/')
  })

  test('rejects empty, javascript:, and malformed values', () => {
    expect(spotlightSafeWebsite('')).toBeNull()
    expect(spotlightSafeWebsite('   ')).toBeNull()
    expect(spotlightSafeWebsite(null)).toBeNull()
    expect(spotlightSafeWebsite(undefined)).toBeNull()
    expect(spotlightSafeWebsite('javascript:alert(1)')).toBeNull()
    expect(spotlightSafeWebsite('not a url')).toBeNull()
    expect(spotlightSafeWebsite('/relative/path')).toBeNull()
  })
})

describe('spotlightCardLink outbound destinations', () => {
  test('valid https websites become direct target=_blank links', () => {
    const link = spotlightCardLink(
      { id: 'abc', website: 'https://nomadmap.io/' },
      { directoryHref: '/nomad_directory/#listing-abc' },
    )
    expect(link.external).toBe(true)
    expect(link.href).toBe('https://nomadmap.io/')
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe(DIRECTORY_OUTBOUND_UGC)
    expect(link.rel).toContain('noopener noreferrer')
  })

  test('sponsored cards carry rel="sponsored noopener noreferrer"', () => {
    const link = spotlightCardLink(
      { id: 'abc', website: 'https://example.com/' },
      { sponsoredListing: true, directoryHref: '/nomad_directory/#listing-abc' },
    )
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe(DIRECTORY_OUTBOUND_SPONSORED)
    expect(link.rel).toBe('sponsored noopener noreferrer')
  })

  test('affiliate partner URLs carry rel="sponsored noopener noreferrer"', () => {
    const affiliate = 'https://www.nomadcruise.com/?ref=7432&utm_source=aff'
    const link = spotlightCardLink(
      { id: 'cruise', website: affiliate },
      { sponsoredListing: false, directoryHref: '/nomad_directory/#listing-cruise' },
    )
    expect(link.href).toBe(affiliate)
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe(DIRECTORY_OUTBOUND_SPONSORED)
    expect(link.rel).toBe('sponsored noopener noreferrer')
  })

  test('organic non-affiliate cards carry noopener noreferrer (ugc outbound)', () => {
    const link = spotlightCardLink(
      { id: 'org', website: 'https://example.com/' },
      { sponsoredListing: false, directoryHref: '/nomad_directory/#listing-org' },
    )
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe(DIRECTORY_OUTBOUND_UGC)
    expect(link.rel).toContain('noopener noreferrer')
    expect(link.rel).not.toContain('sponsored')
  })

  test('invalid or missing websites fall back to /nomad_directory/', () => {
    for (const website of ['', 'javascript:alert(1)', 'not a url', null, undefined]) {
      const link = spotlightCardLink(
        { id: 'bad', website: website ?? '' },
        { directoryHref: spotlightDirectoryHref('bad') },
      )
      expect(link.external).toBe(false)
      expect(link.href).toBe('/nomad_directory/#listing-bad')
      expect(link.target).toBeNull()
      expect(link.rel).toBeNull()
    }
  })
})

describe('buildSpotlightListings website validation', () => {
  test('stores validated website URLs and clears invalid ones', () => {
    const good = buildSpotlightListings(
      [entry({ website: 'https://example.com/ok' })],
      new Map(),
      { sponsoredIds: new Set([WITH_SHOT_ID]) },
    )
    expect(good[0]?.website).toBe('https://example.com/ok')

    const bad = buildSpotlightListings(
      [entry({ website: 'javascript:alert(1)' })],
      new Map(),
      { sponsoredIds: new Set([WITH_SHOT_ID]) },
    )
    expect(bad[0]?.website).toBe('')
  })
})

describe('DirectorySpotlightRow outbound wiring', () => {
  test('component uses spotlightCardLink + directoryOutboundRel path and GA4 attrs', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/components/DirectorySpotlightRow.astro'),
      'utf8',
    )
    expect(source).toContain('spotlightCardLink')
    expect(source).toContain('link.target')
    expect(source).toContain('targetAttr')
    expect(source).toContain('data-track-placement="directory spotlight"')
    expect(source).toContain('data-track-label')
    expect(source).toContain('opens in new tab')
    expect(source).toContain('sponsoredListing: sponsored')
  })
})
