import { describe, expect, test } from 'bun:test'
import {
  compareDirectoryListingPriority,
  directoryEntryPublishAt,
  directoryListingPublishedMs,
  sortDirectoryEntriesByPriority,
} from '../src/utils/directory-verified-offer.ts'

describe('directoryEntryPublishAt fallbacks', () => {
  test('prefers published_at over created_at and SmartSuite first_created', () => {
    expect(
      directoryEntryPublishAt({
        published_at: '2026-12-30T11:06:57.379Z',
        created_at: '2026-12-30T04:51:45.575Z',
        first_created: { on: '2026-12-01T00:00:00Z' },
      }),
    ).toBe('2026-12-30T11:06:57.379Z')
  })

  test('falls back to created_at then first_created.on', () => {
    expect(directoryEntryPublishAt({ created_at: '2026-12-30T04:51:45.575Z' })).toBe(
      '2026-12-30T04:51:45.575Z',
    )
    expect(directoryEntryPublishAt({ first_created: { on: '2026-12-21T21:41:53.218Z' } })).toBe(
      '2026-12-21T21:41:53.218Z',
    )
    expect(directoryEntryPublishAt({})).toBeNull()
    expect(directoryEntryPublishAt({ published_at: 'not-a-date' })).toBeNull()
  })
})

describe('directory default sort (partners then newest)', () => {
  test('directoryListingPublishedMs parses ISO and rejects junk', () => {
    expect(directoryListingPublishedMs('2026-12-30T11:06:00Z')).toBe(Date.parse('2026-12-30T11:06:00Z'))
    expect(directoryListingPublishedMs('nope')).toBeNull()
    expect(directoryListingPublishedMs(null)).toBeNull()
  })

  test('sponsored stay A–Z; non-partners newest first with undated last', () => {
    const sorted = sortDirectoryEntriesByPriority(
      [
        { id: 'legacy', title: 'Legacy Tool' },
        { id: 'onward', title: 'Onward Sky', publishedAt: '2026-12-30T11:06:57Z' },
        { id: 'sponsor-z', title: 'Zulu Partner' },
        { id: 'sponsor-a', title: 'Alpha Partner' },
        { id: 'older', title: 'Older App', publishedAt: '2025-01-01T00:00:00Z' },
      ],
      { sponsoredIds: new Set(['sponsor-z', 'sponsor-a']) },
    )
    expect(sorted.map((e) => e.id)).toEqual(['sponsor-a', 'sponsor-z', 'onward', 'older', 'legacy'])
  })

  test('equal publish times fall back to title', () => {
    expect(
      compareDirectoryListingPriority(
        { title: 'Beta', publishedMs: 1000 },
        { title: 'Alpha', publishedMs: 1000 },
      ),
    ).toBeGreaterThan(0)
  })
})
