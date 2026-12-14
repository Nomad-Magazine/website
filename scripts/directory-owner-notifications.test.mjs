import { describe, expect, test } from 'bun:test'
import {
  formatOwnerNotification,
  formatRelativeTime,
  listingDisplayTitle,
  notificationTone,
  sponsorshipBecameActive,
  sponsorshipBecameInactive,
} from '../src/utils/directory-owner-notifications.ts'

describe('listingDisplayTitle', () => {
  test('falls back when empty', () => {
    expect(listingDisplayTitle('')).toBe('Your listing')
    expect(listingDisplayTitle('  ')).toBe('Your listing')
    expect(listingDisplayTitle(null)).toBe('Your listing')
  })

  test('trims title', () => {
    expect(listingDisplayTitle('  Nomad Magazine  ')).toBe('Nomad Magazine')
  })
})

describe('formatOwnerNotification', () => {
  test('listing published', () => {
    const n = formatOwnerNotification({ type: 'listing_published', listingTitle: 'Nomad Magazine' })
    expect(n.title).toBe('Nomad Magazine is now live in the Nomad Directory')
    expect(n.link).toBe('/console/')
  })

  test('edit approved', () => {
    const n = formatOwnerNotification({ type: 'listing_edit_approved', listingTitle: 'Nomad Magazine' })
    expect(n.title).toBe('Your edit to Nomad Magazine was approved')
  })

  test('changes requested includes admin note', () => {
    const n = formatOwnerNotification({
      type: 'changes_requested',
      listingTitle: 'Nomad Magazine',
      reviewNotes: 'Add a clearer website URL',
    })
    expect(n.title).toBe('Changes requested on Nomad Magazine: Add a clearer website URL')
    expect(n.body).toBe('Add a clearer website URL')
  })

  test('not approved', () => {
    const n = formatOwnerNotification({
      type: 'listing_not_approved',
      listingTitle: 'Nomad Magazine',
      reviewNotes: 'Needs a logo',
    })
    expect(n.title).toBe('Nomad Magazine was not approved')
    expect(n.body).toBe('Needs a logo')
  })

  test('boost activated and ended', () => {
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X' }).title).toBe('Boost is active for X')
    expect(formatOwnerNotification({ type: 'boost_ended', listingTitle: 'X' }).title).toBe('Boost ended for X')
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X' }).link).toBe('/console/boost/')
  })
})

describe('notificationTone', () => {
  test('maps event types', () => {
    expect(notificationTone('listing_published')).toBe('success')
    expect(notificationTone('changes_requested')).toBe('warning')
    expect(notificationTone('boost_ended')).toBe('neutral')
    expect(notificationTone('unknown')).toBe('info')
  })
})

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-12-14T12:00:00Z')

  test('just now and minutes', () => {
    expect(formatRelativeTime('2026-12-14T11:59:40Z', now)).toBe('just now')
    expect(formatRelativeTime('2026-12-14T11:50:00Z', now)).toBe('10m ago')
  })

  test('hours days months', () => {
    expect(formatRelativeTime('2026-12-14T09:00:00Z', now)).toBe('3h ago')
    expect(formatRelativeTime('2026-12-12T12:00:00Z', now)).toBe('2d ago')
    expect(formatRelativeTime('2026-10-14T12:00:00Z', now)).toBe('2mo ago')
  })

  test('invalid returns empty', () => {
    expect(formatRelativeTime('not-a-date', now)).toBe('')
  })
})

describe('sponsorship transitions', () => {
  const active = { status: 'active', current_period_end: '2027-01-01T00:00:00Z' }
  const canceled = { status: 'canceled', current_period_end: '2027-01-01T00:00:00Z' }
  const now = Date.parse('2026-12-14T12:00:00Z')

  test('became active from none', () => {
    expect(sponsorshipBecameActive(null, active, now)).toBe(true)
    expect(sponsorshipBecameActive(canceled, active, now)).toBe(true)
    expect(sponsorshipBecameActive(active, active, now)).toBe(false)
  })

  test('became inactive', () => {
    expect(sponsorshipBecameInactive(active, canceled, now)).toBe(true)
    expect(sponsorshipBecameInactive(null, canceled, now)).toBe(false)
    expect(sponsorshipBecameInactive(active, active, now)).toBe(false)
  })
})
