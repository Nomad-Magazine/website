import { describe, expect, test } from 'bun:test'
import {
  ADD_LISTING_BOOST_BENEFITS,
  ADD_LISTING_BOOST_HEADING,
  ADD_LISTING_BOOST_PAY_COPY,
  ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE,
  ADD_LISTING_BOOST_PLANS,
  ADD_LISTING_BOOST_SCARCITY,
  ADD_LISTING_BOOST_SOLD_OUT_COPY,
  ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE,
  ADD_LISTING_BOOST_SUBLINE,
  ADD_LISTING_BOOST_WAITLIST_OPT_IN_LABEL,
  ADD_LISTING_DRAFT_VERSION,
  CONSOLE_BOOST_ADD_LISTING_HREF,
  CONSOLE_BOOST_ELIGIBILITY_NOTE,
  addListingBoostSubline,
  addListingBoostWaitlistNote,
  ADD_LISTING_STEPS,
  addListingBoostNote,
  addListingPayload,
  emptyAddListing,
  migrateAddListingDraftBoost,
  migrateAddListingDraftStep,
  normalizeEmailOtp,
  normalizeWebsite,
  validateAddListing,
} from '../src/utils/directory-add-listing'
import { directoryReturnTo } from '../src/utils/directory-votes'
import { buildAdminSubmissionEmail } from '../src/utils/directory-console-email'

// Labels as in DIRECTORY_CATEGORIES (that module needs the Cloudflare runtime).
const categories = ['Coliving', 'Coworking', 'eSim']
const valid = {
  ...emptyAddListing,
  title: 'Harbor Coliving',
  category: 'Coliving',
  website: 'harbor.example',
  description: 'Bright rooms and a shared workspace for remote workers.',
}

describe('add-listing wizard', () => {
  test('steps start with value overview and end with upsell + email verification', () => {
    expect(ADD_LISTING_STEPS.map((step) => step.id)).toEqual([
      'intro',
      'business',
      'about',
      'logo',
      'featured',
      'boost',
      'verify',
    ])
    expect(ADD_LISTING_STEPS.find((step) => step.id === 'boost')?.label).toBe('Promote')
    expect(ADD_LISTING_STEPS.find((step) => step.id === 'featured')?.label).toBe('Profile')
    expect(ADD_LISTING_STEPS.find((step) => step.id === 'intro')?.label).toBe('Overview')
  })

  test('boost plans keep Stripe prices and preselect standard listing', () => {
    expect(emptyAddListing.boost).toBe('free')
    expect(ADD_LISTING_BOOST_PLANS.monthly.price).toBe('€9 / month')
    expect(ADD_LISTING_BOOST_PLANS.monthly.priceMain).toBe('€9')
    expect(ADD_LISTING_BOOST_PLANS.monthly.label).toBe('Monthly Spotlight')
    expect(ADD_LISTING_BOOST_PLANS.monthly.recommended).toBeFalsy()
    expect(ADD_LISTING_BOOST_PLANS.yearly.price).toBe('€90 / year')
    expect(ADD_LISTING_BOOST_PLANS.yearly.priceMain).toBe('€7.50')
    expect(ADD_LISTING_BOOST_PLANS.yearly.billedAs).toBe('€90 billed yearly')
    expect(ADD_LISTING_BOOST_PLANS.yearly.label).toBe('Annual Spotlight')
    expect(ADD_LISTING_BOOST_PLANS.yearly.recommended).toBeFalsy()
    expect(ADD_LISTING_BOOST_PLANS.yearly.savingsBadge).toBe('Save 2 months')
    expect(ADD_LISTING_BOOST_PLANS.monthly.blurb).toMatch(/launch|cohort|peak season/i)
    expect(ADD_LISTING_BOOST_PLANS.yearly.blurb).toContain('save €18')
    expect(ADD_LISTING_BOOST_PLANS.free.label).toBe('Standard listing')
    expect(ADD_LISTING_BOOST_PLANS.free.recommended).toBe(true)
    expect(ADD_LISTING_BOOST_PLANS.free.priceMain).toBe('€0')
    expect(ADD_LISTING_BOOST_PLANS.free.blurb).toMatch(/no Spotlight spot/i)
    expect(ADD_LISTING_BOOST_HEADING).toBe('Skip the scroll: take one of 4 Spotlight spots')
    expect(ADD_LISTING_BOOST_SUBLINE).toMatch(/homepage directory/i)
    expect(ADD_LISTING_BOOST_SUBLINE).toMatch(/Spotlight/i)
    expect(addListingBoostSubline(287)).toMatch(/Spotlight/i)
    expect(addListingBoostSubline(0)).toMatch(/category pages/i)
    expect(ADD_LISTING_BOOST_SCARCITY).toBe('Only 4 Spotlight spots')
    expect(ADD_LISTING_BOOST_SOLD_OUT_COPY).toBe(
      'All 4 Spotlight spots are taken. Continue with a standard listing.',
    )
    expect(ADD_LISTING_BOOST_WAITLIST_OPT_IN_LABEL).toContain('Spotlight')
    expect(ADD_LISTING_BOOST_PAY_COPY).toContain('Stripe')
    expect(ADD_LISTING_BOOST_PAY_COPY).toMatch(/full refund/i)
    expect(ADD_LISTING_BOOST_PAY_COPY).toMatch(/Cancel anytime/i)
    expect(ADD_LISTING_BOOST_PAY_COPY).not.toMatch(/authorized|not charged until/i)
    expect(ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE).toMatch(/labelled Sponsored/i)
    expect(ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE).not.toMatch(/guaranteed|visits or sales(?!)/i)
    expect(ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE).toContain("can't promise a specific number of visits or sales")
    expect(ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE).toMatch(/approved/)
    expect(ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE).toMatch(/Full refund/)
    expect(CONSOLE_BOOST_ELIGIBILITY_NOTE).toMatch(/pending review/i)
    expect(CONSOLE_BOOST_ADD_LISTING_HREF).toBe('/nomad-directory-add/?plan=monthly')
    expect(addListingBoostWaitlistNote('yearly')).toContain('Spotlight waitlist')
    expect(addListingBoostWaitlistNote('yearly')).toContain('Annual Spotlight')
    expect(ADD_LISTING_BOOST_BENEFITS.length).toBe(4)
    expect(ADD_LISTING_BOOST_BENEFITS.some((line) => /At the front, not in the list/i.test(line))).toBe(true)
    expect(ADD_LISTING_BOOST_BENEFITS.every((line) => !/\bboost\b|clicks|traffic|dofollow/i.test(line))).toBe(true)
  })

  test('website is normalised to HTTPS', () => {
    expect(normalizeWebsite('example.com')).toBe('https://example.com')
    expect(normalizeWebsite(' http://example.com/a ')).toBe('https://example.com/a')
    expect(normalizeWebsite('HTTPS://example.com')).toBe('https://example.com')
    expect(normalizeWebsite('')).toBe('')
  })

  test('each step only reports its own fields', () => {
    const empty = { ...emptyAddListing }
    expect(validateAddListing(empty, categories, 'intro')).toEqual({})
    expect(Object.keys(validateAddListing(empty, categories, 'business')).sort()).toEqual(['category', 'title', 'website'])
    expect(Object.keys(validateAddListing(empty, categories, 'about'))).toEqual(['description'])
    expect(validateAddListing(empty, categories, 'logo', { hasLogo: false }).logo).toBeTruthy()
    expect(validateAddListing(empty, categories, 'logo', { hasLogo: true })).toEqual({})
    expect(validateAddListing(empty, categories, 'boost')).toEqual({})
    // Email is optional on verify (signed-in users don't need it), but names are required
    expect(Object.keys(validateAddListing(empty, categories, 'verify')).sort()).toEqual(['contact_first_name', 'contact_last_name'])
    // Unsigned visitors must see an inline email error (not only a top alert)
    expect(validateAddListing(empty, categories, 'verify', { requireEmail: true }).email).toBe('Enter your email address.')
    expect(validateAddListing({ ...empty, email: 'invalid' }, categories, 'verify', { requireEmail: true }).email).toBe(
      'Enter a valid email address.',
    )
    // Email validated only if provided when not required
    expect(Object.keys(validateAddListing({ ...empty, email: 'invalid' }, categories, 'verify')).sort()).toEqual(['contact_first_name', 'contact_last_name', 'email'])
  })

  test('normalizes email OTP codes', () => {
    expect(normalizeEmailOtp('123456')).toBe('123456')
    expect(normalizeEmailOtp('123 456')).toBe('123456')
    expect(normalizeEmailOtp('12-34-56')).toBe('123456')
    expect(normalizeEmailOtp('12345')).toBeNull()
    expect(normalizeEmailOtp('abcdef')).toBeNull()
  })

  test('matches the database limits', () => {
    expect(validateAddListing(valid, categories)).toEqual({})
    expect(validateAddListing({ ...valid, title: 'A' }, categories).title).toBeTruthy()
    expect(validateAddListing({ ...valid, description: 'Short is ok now' }, categories).description).toBeFalsy()
    expect(validateAddListing({ ...valid, description: '' }, categories).description).toBeTruthy()
    expect(validateAddListing({ ...valid, category: 'Not a category' }, categories).category).toBeTruthy()
    expect(validateAddListing({ ...valid, website: 'ftp://x.example' }, categories).website).toBeTruthy()
    expect(validateAddListing({ ...valid, website: 'has space.com' }, categories).website).toBeTruthy()
    expect(validateAddListing({ ...valid, boost: 'lifetime' }, categories).boost).toBeTruthy()
    expect(validateAddListing({ ...valid, email: 'nope' }, categories, 'verify').email).toBeTruthy()
    expect(validateAddListing({ ...valid, email: 'owner@example.test', contact_first_name: 'John', contact_last_name: 'Doe' }, categories, 'verify')).toEqual({})
    expect(validateAddListing({ ...valid, email: 'owner@example.test', contact_first_name: '', contact_last_name: 'Doe' }, categories, 'verify').contact_first_name).toBeTruthy()
    expect(validateAddListing({ ...valid, email: 'owner@example.test', contact_first_name: 'John', contact_last_name: '' }, categories, 'verify').contact_last_name).toBeTruthy()
    expect(validateAddListing({ ...valid, email: 'owner@example.test', contact_first_name: 'J', contact_last_name: 'D' }, categories, 'verify')).toEqual({})
  })

  test('payload has exactly the console listing fields', () => {
    const payload = addListingPayload({ ...valid, location: ' Lisbon ', boost: 'monthly', email: 'x@example.test' }, 'storage://a/b.webp')
    expect(payload).toEqual({
      title: 'Harbor Coliving',
      description: 'Bright rooms and a shared workspace for remote workers.',
      website: 'https://harbor.example',
      category: 'Coliving',
      location: 'Lisbon',
      special_offer: '',
      image: 'storage://a/b.webp',
    })
  })

  test('boost choice becomes an admin note for every plan', () => {
    expect(addListingBoostNote('free')).toContain('Standard listing')
    expect(addListingBoostNote('monthly')).toContain('Monthly Spotlight')
    expect(addListingBoostNote('monthly')).toContain('payment pending')
    expect(addListingBoostNote('yearly')).toContain('€90 / year')
    expect(addListingBoostNote('yearly', 'paid')).toContain('paid')
    expect(addListingBoostNote('yearly')).not.toMatch(/abandoned checkout/i)
  })

  test('admin email includes the note only when given', () => {
    const base = { title: 'Harbor', submissionType: 'New listing', reviewQueueUrl: 'https://nomad-magazine.com/console/admin/directory/' }
    const plain = buildAdminSubmissionEmail(base)
    expect(plain.text).toBe('A new listing is waiting in the Nomad Directory console.\n\nHarbor (New listing)\n\nReview queue: https://nomad-magazine.com/console/admin/directory/')
    const noted = buildAdminSubmissionEmail({ ...base, note: 'Owner is interested in <Boost>' })
    expect(noted.text).toContain('Owner is interested in <Boost>')
    expect(noted.html).toContain('Owner is interested in &lt;Boost&gt;')
  })

  test('draft resume maps pre-Overview step indexes and resets Spotlight default', () => {
    expect(ADD_LISTING_DRAFT_VERSION).toBe(2)
    // Old multi_step: business=0 … verify=4 → shift +1 after intro
    expect(migrateAddListingDraftStep({ step: 0, draftVersion: 1, maxStep: 5 })).toBe(1)
    expect(migrateAddListingDraftStep({ step: 3, draftVersion: 1, maxStep: 5 })).toBe(4)
    expect(migrateAddListingDraftStep({ step: 4, draftVersion: 1, maxStep: 5 })).toBe(5)
    // Current version keeps the stored index
    expect(migrateAddListingDraftStep({ step: 2, draftVersion: 2, maxStep: 5 })).toBe(2)
    expect(migrateAddListingDraftStep({ step: 9, draftVersion: 2, maxStep: 5 })).toBe(5)
    expect(migrateAddListingDraftBoost('monthly', 1)).toBe('free')
    expect(migrateAddListingDraftBoost('yearly', 1)).toBe('free')
    expect(migrateAddListingDraftBoost('monthly', 2)).toBe('monthly')
    expect(migrateAddListingDraftBoost('free', 2)).toBe('free')
  })

  test('magic link may return to the wizard', () => {
    expect(directoryReturnTo('/nomad-directory-add/?verified=1')).toBe('/nomad-directory-add/?verified=1')
    expect(directoryReturnTo('/nomad-directory-add-evil/')).toBe('/console/')
  })

  test('magic link may return to console Sponsored Spotlight', () => {
    expect(directoryReturnTo('/console/boost/')).toBe('/console/boost/')
    expect(directoryReturnTo('/console/')).toBe('/console/')
    expect(directoryReturnTo('/console/?confirm=10000000-0000-4000-8000-000000000001')).toBe(
      '/console/?confirm=10000000-0000-4000-8000-000000000001',
    )
    expect(directoryReturnTo('/console/evil/')).toBe('/console/')
  })
})
