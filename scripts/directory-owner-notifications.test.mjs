import { describe, expect, test } from 'bun:test'
import {
  formatOwnerNotification,
  formatRelativeTime,
  isEndedSponsorshipStatus,
  isNotificationActiveSponsorshipStatus,
  isPaidSponsorshipStatus,
  isReviewQueueLinkField,
  listingDisplayTitle,
  notificationTone,
  safeHttpUrl,
  sponsorshipBecameActive,
  sponsorshipBecameInactive,
  sponsorshipPlanChanged,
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

  test('listing submitted', () => {
    const n = formatOwnerNotification({ type: 'listing_submitted', listingTitle: 'Nomad Magazine' })
    expect(n.title).toBe('Nomad Magazine was submitted for review')
    expect(n.link).toBe('/console/')
  })

  test('admin new listing submitted', () => {
    const n = formatOwnerNotification({ type: 'admin_listing_submitted', listingTitle: "LET'S GO eSIM" })
    expect(n.title).toBe("LET'S GO eSIM submitted a new listing for review")
    expect(n.link).toBe('/console/admin/directory/')
  })

  test('admin listing edit submitted', () => {
    const n = formatOwnerNotification({ type: 'admin_listing_edit_submitted', listingTitle: 'Try Glintz' })
    expect(n.title).toBe('Try Glintz sent an edit for review')
    expect(n.link).toBe('/console/admin/directory/')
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

  test('not approved (real rejection copy)', () => {
    const n = formatOwnerNotification({
      type: 'listing_not_approved',
      listingTitle: 'Nomad Magazine',
      reviewNotes: 'Needs a logo',
    })
    expect(n.title).toBe('Nomad Magazine was not approved')
    expect(n.body).toBe('Needs a logo')
  })

  test('boost activated when listing is live', () => {
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X', listingIsLive: true }).title).toBe(
      'Featured is active for X',
    )
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X' }).title).toBe('Featured is active for X')
  })

  test('boost payment received when listing is not yet published', () => {
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X', listingIsLive: false }).title).toBe(
      'Featured payment received for X, live once your listing is approved',
    )
  })

  test('boost ended', () => {
    expect(formatOwnerNotification({ type: 'boost_ended', listingTitle: 'X' }).title).toBe('Featured ended for X')
    expect(formatOwnerNotification({ type: 'boost_activated', listingTitle: 'X' }).link).toBe('/console/boost/')
  })
})

describe('notificationTone', () => {
  test('maps event types', () => {
    expect(notificationTone('listing_published')).toBe('success')
    expect(notificationTone('listing_submitted')).toBe('info')
    expect(notificationTone('admin_listing_submitted')).toBe('info')
    expect(notificationTone('admin_listing_edit_submitted')).toBe('info')
    expect(notificationTone('changes_requested')).toBe('warning')
    expect(notificationTone('boost_ended')).toBe('neutral')
    expect(notificationTone('unknown')).toBe('info')
  })
})

describe('safeHttpUrl', () => {
  test('allows http and https only', () => {
    expect(safeHttpUrl('https://tryglintz.com')).toBe('https://tryglintz.com/')
    expect(safeHttpUrl('http://example.com/path')).toBe('http://example.com/path')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('ftp://files.example.com')).toBeNull()
    expect(safeHttpUrl('not a url')).toBeNull()
    expect(safeHttpUrl('')).toBeNull()
  })

  test('link field keys', () => {
    expect(isReviewQueueLinkField('website')).toBe(true)
    expect(isReviewQueueLinkField('url')).toBe(true)
    expect(isReviewQueueLinkField('program_url')).toBe(true)
    expect(isReviewQueueLinkField('title')).toBe(false)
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

describe('sponsorship transitions (status-based)', () => {
  test('status helpers', () => {
    expect(isPaidSponsorshipStatus('active')).toBe(true)
    expect(isPaidSponsorshipStatus('trialing')).toBe(true)
    expect(isPaidSponsorshipStatus('past_due')).toBe(false)
    expect(isPaidSponsorshipStatus('canceled')).toBe(false)
    expect(isNotificationActiveSponsorshipStatus('past_due')).toBe(true)
    expect(isNotificationActiveSponsorshipStatus('incomplete')).toBe(false)
    expect(isEndedSponsorshipStatus('canceled')).toBe(true)
    expect(isEndedSponsorshipStatus('unpaid')).toBe(true)
    expect(isEndedSponsorshipStatus('past_due')).toBe(false)
  })

  test('became active from none or canceled', () => {
    expect(sponsorshipBecameActive(null, { status: 'active', plan: 'monthly' })).toBe(true)
    expect(sponsorshipBecameActive({ status: 'canceled', plan: 'monthly' }, { status: 'active', plan: 'monthly' })).toBe(
      true,
    )
    expect(sponsorshipBecameActive({ status: 'active', plan: 'monthly' }, { status: 'active', plan: 'monthly' })).toBe(
      false,
    )
  })

  test('renewal does not re-fire active even if stored period end would already be past', () => {
    const previous = { status: 'active', plan: 'monthly' }
    const next = { status: 'active', plan: 'monthly', cancel_at_period_end: false }
    expect(sponsorshipBecameActive(previous, next)).toBe(false)
    expect(sponsorshipBecameInactive(previous, next)).toBe(false)
  })

  test('cancel-at-period-end while still active does not end; deleted/canceled does', () => {
    const active = { status: 'active', plan: 'monthly' }
    const cancelScheduled = { status: 'active', plan: 'monthly', cancel_at_period_end: true }
    expect(sponsorshipBecameInactive(active, cancelScheduled)).toBe(false)
    expect(sponsorshipBecameActive(active, cancelScheduled)).toBe(false)

    const deleted = { status: 'canceled', plan: 'monthly', cancel_at_period_end: false }
    expect(sponsorshipBecameInactive(cancelScheduled, deleted)).toBe(true)
    expect(sponsorshipBecameActive(cancelScheduled, deleted)).toBe(false)
  })

  test('incomplete checkout expiry does not say Boost ended', () => {
    const incomplete = { status: 'incomplete', plan: 'monthly' }
    expect(sponsorshipBecameInactive(incomplete, { status: 'incomplete_expired', plan: 'monthly' })).toBe(false)
    expect(sponsorshipBecameInactive(incomplete, { status: 'canceled', plan: 'monthly' })).toBe(false)
    expect(sponsorshipBecameActive(null, { status: 'incomplete', plan: 'monthly' })).toBe(false)
  })

  test('past_due then back to active does not end or re-activate', () => {
    const active = { status: 'active', plan: 'monthly' }
    const pastDue = { status: 'past_due', plan: 'monthly' }
    expect(sponsorshipBecameInactive(active, pastDue)).toBe(false)
    expect(sponsorshipBecameActive(active, pastDue)).toBe(false)
    expect(sponsorshipBecameInactive(pastDue, active)).toBe(false)
    expect(sponsorshipBecameActive(pastDue, active)).toBe(false)
    expect(sponsorshipBecameInactive(pastDue, { status: 'canceled', plan: 'monthly' })).toBe(true)
    expect(sponsorshipBecameInactive(active, { status: 'unpaid', plan: 'monthly' })).toBe(true)
  })

  test('transition to canceled ends Boost only after a paid/notification-active status', () => {
    expect(
      sponsorshipBecameInactive({ status: 'active', plan: 'yearly' }, { status: 'canceled', plan: 'yearly' }),
    ).toBe(true)
    expect(sponsorshipBecameInactive(null, { status: 'canceled', plan: 'yearly' })).toBe(false)
    expect(
      sponsorshipBecameInactive({ status: 'canceled', plan: 'yearly' }, { status: 'canceled', plan: 'yearly' }),
    ).toBe(false)
  })

  test('plan change while paid does not fire active or ended', () => {
    const previous = { status: 'active', plan: 'monthly' }
    const next = { status: 'active', plan: 'yearly', cancel_at_period_end: false }
    expect(sponsorshipPlanChanged(previous, next)).toBe(true)
    expect(sponsorshipBecameActive(previous, next)).toBe(false)
    expect(sponsorshipBecameInactive(previous, next)).toBe(false)
  })
})
