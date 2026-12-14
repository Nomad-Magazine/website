import { describe, expect, test } from 'bun:test'
import {
  assertListingVisibilityAction,
  canHideListing,
  canShowListing,
  isListingOwnerHidden,
  isListingPubliclyVisible,
  listingTitleForVisibility,
  parseVisibilityAction,
} from '../src/utils/directory-listing-visibility.ts'
import { listingStatusChip } from '../src/utils/directory-workspace.ts'
import { cancelBoostSubscriptionAtPeriodEnd } from '../src/utils/directory-sponsorship-cancel.ts'
import { buildAdminVisibilityEmail } from '../src/utils/directory-console-email.ts'

const OWNER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000099'

const liveListing = {
  id: '10000000-0000-4000-8000-000000000001',
  owner_id: OWNER,
  published: {
    title: 'Harbor Coliving',
    description: 'Bright rooms',
    website: 'https://example.com/',
    category: 'Coliving',
    location: 'Lisbon',
    special_offer: '',
    image: '',
  },
  draft: {
    title: 'Harbor Coliving draft',
    description: 'Bright rooms',
    website: 'https://example.com/',
    category: 'Coliving',
    location: 'Lisbon',
    special_offer: '',
    image: '',
  },
  status: 'approved',
  version: 3,
  owner_hidden: false,
}

describe('directory listing visibility ownership', () => {
  test('rejects non-owners for hide and show', () => {
    expect(canHideListing(liveListing, OTHER)).toEqual({
      ok: false,
      error: 'Listing unavailable.',
      status: 403,
    })
    expect(canShowListing({ ...liveListing, owner_hidden: true }, OTHER).status).toBe(403)
    expect(assertListingVisibilityAction(null, OWNER, 'hide').status).toBe(403)
  })

  test('hide requires a published, visible listing', () => {
    expect(canHideListing({ ...liveListing, published: null }, OWNER).status).toBe(400)
    expect(canHideListing({ ...liveListing, owner_hidden: true }, OWNER).status).toBe(409)
    expect(canHideListing(liveListing, OWNER)).toEqual({ ok: true })
  })

  test('show requires a previously published hidden listing', () => {
    expect(canShowListing(liveListing, OWNER).status).toBe(409)
    expect(canShowListing({ ...liveListing, published: null, owner_hidden: true }, OWNER).status).toBe(400)
    expect(canShowListing({ ...liveListing, owner_hidden: true }, OWNER)).toEqual({ ok: true })
  })

  test('parseVisibilityAction accepts only hide/show', () => {
    expect(parseVisibilityAction('hide')).toBe('hide')
    expect(parseVisibilityAction('show')).toBe('show')
    expect(parseVisibilityAction('delete')).toBeNull()
    expect(parseVisibilityAction(1)).toBeNull()
  })
})

describe('directory listing visibility state', () => {
  test('public visibility and hidden chip', () => {
    expect(isListingPubliclyVisible(liveListing)).toBe(true)
    expect(isListingOwnerHidden(liveListing)).toBe(false)
    expect(isListingPubliclyVisible({ ...liveListing, owner_hidden: true })).toBe(false)
    expect(listingStatusChip({ ...liveListing, review_notes: '' }).label).toBe('Live')
    expect(listingStatusChip({ ...liveListing, owner_hidden: true, review_notes: '' })).toEqual({
      label: 'Hidden',
      tone: 'hidden',
    })
  })

  test('title prefers published name', () => {
    expect(listingTitleForVisibility(liveListing)).toBe('Harbor Coliving')
    expect(listingTitleForVisibility({ draft: liveListing.draft, published: null })).toBe('Harbor Coliving draft')
  })

  test('assertListingVisibilityAction wires ownership and transitions', () => {
    const hide = assertListingVisibilityAction(liveListing, OWNER, 'hide')
    expect(hide.ok).toBe(true)
    const showDenied = assertListingVisibilityAction(liveListing, OWNER, 'show')
    expect(showDenied.ok).toBe(false)
    const show = assertListingVisibilityAction({ ...liveListing, owner_hidden: true }, OWNER, 'show')
    expect(show.ok).toBe(true)
  })
})

describe('Boost cancel on hide', () => {
  test('skips when no active sponsorship', async () => {
    const result = await cancelBoostSubscriptionAtPeriodEnd({
      sponsorship: null,
      stripeSecretKey: 'sk_test',
      listingId: liveListing.id,
    })
    expect(result).toEqual({ attempted: false, canceled: false })
  })

  test('logs notice when Stripe is unset', async () => {
    const result = await cancelBoostSubscriptionAtPeriodEnd({
      sponsorship: {
        status: 'active',
        current_period_end: '2099-01-01T00:00:00Z',
        stripe_subscription_id: 'sub_test',
      },
      stripeSecretKey: undefined,
      listingId: liveListing.id,
    })
    expect(result.attempted).toBe(true)
    expect(result.canceled).toBe(false)
    expect(result.notice).toMatch(/Stripe not configured/)
  })
})

describe('admin visibility email', () => {
  test('hide and show copy', () => {
    const hide = buildAdminVisibilityEmail({
      title: 'Harbor <Coliving>',
      action: 'hide',
      consoleUrl: 'https://nomad-magazine.com/console/',
      ownerEmail: 'owner@example.com',
    })
    expect(hide.subject).toBe('Directory listing hidden: Harbor <Coliving>')
    expect(hide.html).toContain('Harbor &lt;Coliving&gt;')
    expect(hide.text).toContain('hid')

    const show = buildAdminVisibilityEmail({
      title: 'Harbor Coliving',
      action: 'show',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(show.subject).toBe('Directory listing shown again: Harbor Coliving')
    expect(show.text).toContain('showed again')
  })
})
