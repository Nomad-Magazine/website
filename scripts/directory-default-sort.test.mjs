import { describe, expect, test } from 'bun:test'
import {
  compareDirectoryListingPriority,
  directoryEntryPublishAt,
  directoryListingPublishedMs,
  sortDirectoryEntriesByPriority,
} from '../src/utils/directory-verified-offer.ts'

describe('directoryEntryPublishAt first-added fallbacks', () => {
  test('prefers SmartSuite first_created over first_published_at, created_at, and edit published_at', () => {
    expect(
      directoryEntryPublishAt({
        published_at: '2026-12-30T11:12:00Z',
        first_published_at: '2026-12-23T17:14:00Z',
        created_at: '2026-12-23T17:14:00Z',
        first_created: { on: '2026-11-25T13:34:23.755Z' },
      }),
    ).toBe('2026-11-25T13:34:23.755Z')
  })

  test('ignores edit-approval published_at when choosing sort date', () => {
    expect(
      directoryEntryPublishAt({
        published_at: '2026-12-30T11:12:53Z',
        created_at: '2026-12-30T04:51:45Z',
      }),
    ).toBe('2026-12-30T04:51:45Z')
  })

  test('uses first_published_at before created_at when SmartSuite is absent', () => {
    expect(
      directoryEntryPublishAt({
        first_published_at: '2026-12-30T11:06:57Z',
        created_at: '2026-12-30T04:51:45Z',
        published_at: '2026-12-30T12:00:00Z',
      }),
    ).toBe('2026-12-30T11:06:57Z')
  })

  test('returns null when no stable first-added date exists', () => {
    expect(directoryEntryPublishAt({ published_at: '2026-12-30T11:12:53Z' })).toBeNull()
    expect(directoryEntryPublishAt({ first_created: { on: 'not-a-date' } })).toBeNull()
    expect(directoryEntryPublishAt({})).toBeNull()
  })
})

describe('directory default sort (partners then newest first-added)', () => {
  test('directoryListingPublishedMs parses ISO and rejects junk', () => {
    expect(directoryListingPublishedMs('2026-12-30T11:06:00Z')).toBe(Date.parse('2026-12-30T11:06:00Z'))
    expect(directoryListingPublishedMs('nope')).toBeNull()
    expect(directoryListingPublishedMs(null)).toBeNull()
  })

  test('edit-bumped published_at must not outrank a later first-added listing', () => {
    const sorted = sortDirectoryEntriesByPriority(
      [
        {
          id: 'tax-help',
          title: 'Nomad Tax Help',
          // Sort date is first-added (Nov), not Dec edit approval
          publishedAt: '2026-11-25T13:34:23Z',
        },
        {
          id: 'onward',
          title: 'Onward Sky',
          publishedAt: '2026-12-30T04:51:45Z',
        },
        { id: 'sponsor-z', title: 'Zulu Partner' },
        { id: 'sponsor-a', title: 'Alpha Partner' },
        { id: 'legacy', title: 'Legacy Tool' },
      ],
      { sponsoredIds: new Set(['sponsor-z', 'sponsor-a']) },
    )
    expect(sorted.map((e) => e.id)).toEqual(['sponsor-a', 'sponsor-z', 'onward', 'tax-help', 'legacy'])
  })

  test('sponsored stay A–Z; non-partners newest first-added with undated last', () => {
    const sorted = sortDirectoryEntriesByPriority(
      [
        { id: 'legacy', title: 'Legacy Tool' },
        { id: 'onward', title: 'Onward Sky', publishedAt: '2026-12-30T04:51:45Z' },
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
