import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  CONSOLE_BOOST_ADD_LISTING_HREF,
  CONSOLE_BOOST_ELIGIBILITY_NOTE,
  addListingBoostWaitlistNote,
  ADD_LISTING_STEPS,
  addListingBoostNote,
  addListingPayload,
  emptyAddListing,
  normalizeEmailOtp,
  normalizeWebsite,
  DIRECTORY_LISTING_DESCRIPTION_MAX,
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
  test('steps end with the upsell and email verification', () => {
    expect(ADD_LISTING_STEPS.map((step) => step.id)).toEqual(['business', 'about', 'logo', 'boost', 'verify'])
    expect(ADD_LISTING_STEPS.find((step) => step.id === 'boost')?.label).toBe('Promote')
  })

  test('boost plans keep Stripe prices and recommend monthly by default', () => {
    expect(emptyAddListing.boost).toBe('monthly')
    expect(ADD_LISTING_BOOST_PLANS.monthly.price).toBe('€19 / month')
    expect(ADD_LISTING_BOOST_PLANS.monthly.label).toBe('Monthly Spotlight')
    expect(ADD_LISTING_BOOST_PLANS.monthly.recommended).toBe(true)
    expect(ADD_LISTING_BOOST_PLANS.yearly.price).toBe('€190 / year')
    expect(ADD_LISTING_BOOST_PLANS.yearly.priceMain).toBe('€15.83')
    expect(ADD_LISTING_BOOST_PLANS.yearly.label).toBe('Annual Spotlight')
    expect(ADD_LISTING_BOOST_PLANS.yearly.recommended).toBeFalsy()
    expect(ADD_LISTING_BOOST_PLANS.yearly.savingsBadge).toContain('2 months')
    expect(ADD_LISTING_BOOST_PLANS.free.label).toBe('Free listing')
    expect(ADD_LISTING_BOOST_PLANS.free.priceMain).toBe('€0')
    expect(ADD_LISTING_BOOST_PLANS.free.blurb).toMatch(/no Featured spot/i)
    expect(ADD_LISTING_BOOST_HEADING).toMatch(/discovered first/i)
    expect(ADD_LISTING_BOOST_SUBLINE).toContain('260+')
    expect(ADD_LISTING_BOOST_SUBLINE).toContain('Featured')
    expect(ADD_LISTING_BOOST_SCARCITY).toBe('Only 4 Featured spots')
    expect(ADD_LISTING_BOOST_SOLD_OUT_COPY).toBe('All 4 Featured spots are taken. Submit free now.')
    expect(ADD_LISTING_BOOST_WAITLIST_OPT_IN_LABEL).toContain('Featured')
    expect(ADD_LISTING_BOOST_PAY_COPY).toContain('Stripe')
    expect(ADD_LISTING_BOOST_PAY_COPY).toContain('full refund')
    expect(ADD_LISTING_BOOST_PAY_COPY).not.toMatch(/authorized|not charged until/i)
    expect(ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE).toMatch(/SPONSORED/)
    expect(ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE).not.toMatch(/guaranteed/i)
    expect(ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE).toMatch(/approved/)
    expect(ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE).toMatch(/Full refund/)
    expect(CONSOLE_BOOST_ELIGIBILITY_NOTE).toMatch(/pending review/i)
    expect(CONSOLE_BOOST_ADD_LISTING_HREF).toBe('/nomad-directory-add/?plan=monthly')
    expect(addListingBoostWaitlistNote('yearly')).toContain('Featured waitlist')
    expect(addListingBoostWaitlistNote('yearly')).toContain('Annual Spotlight')
    expect(ADD_LISTING_BOOST_BENEFITS.length).toBe(3)
    expect(ADD_LISTING_BOOST_BENEFITS.some((line) => /homepage & directory placement/i.test(line))).toBe(true)
    expect(ADD_LISTING_BOOST_BENEFITS.every((line) => !/clicks|traffic|dofollow/i.test(line))).toBe(true)
  })

  test('website is normalised to HTTPS', () => {
    expect(normalizeWebsite('example.com')).toBe('https://example.com')
    expect(normalizeWebsite(' http://example.com/a ')).toBe('https://example.com/a')
    expect(normalizeWebsite('HTTPS://example.com')).toBe('https://example.com')
    expect(normalizeWebsite('')).toBe('')
  })

  test('each step only reports its own fields', () => {
    const empty = { ...emptyAddListing }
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

  test('enforces the shared description length cap', () => {
    expect(DIRECTORY_LISTING_DESCRIPTION_MAX).toBe(300)
    const atLimit = 'a'.repeat(DIRECTORY_LISTING_DESCRIPTION_MAX)
    const overLimit = 'a'.repeat(DIRECTORY_LISTING_DESCRIPTION_MAX + 1)
    const paddedOver = `  ${'b'.repeat(DIRECTORY_LISTING_DESCRIPTION_MAX + 5)}  `
    const paddedOk = `  ${'c'.repeat(DIRECTORY_LISTING_DESCRIPTION_MAX)}  `
    expect(validateAddListing({ ...valid, description: atLimit }, categories).description).toBeFalsy()
    expect(validateAddListing({ ...valid, description: overLimit }, categories).description).toBe(
      `Keep the description under ${DIRECTORY_LISTING_DESCRIPTION_MAX} characters.`,
    )
    expect(validateAddListing({ ...valid, description: paddedOver }, categories).description).toBe(
      `Keep the description under ${DIRECTORY_LISTING_DESCRIPTION_MAX} characters.`,
    )
    expect(validateAddListing({ ...valid, description: paddedOk }, categories).description).toBeFalsy()
    expect(validateAddListing({ ...valid, description: overLimit }, categories, 'about').description).toBeTruthy()
    expect(validateAddListing({ ...valid, description: overLimit }, categories, 'details').description).toBeTruthy()
    expect(validateAddListing({ ...valid, description: overLimit }, categories, 'business').description).toBeFalsy()
  })

  test('SQL migration enforces the same description cap', () => {
    const sql = readFileSync(
      join(import.meta.dir, '../supabase/migrations/20261222000002_directory_listing_description_max.sql'),
      'utf8',
    )
    expect(sql).toContain("length(result->>'description') > 300")
    expect(sql).toContain('Keep the description under 300 characters')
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
    expect(addListingBoostNote('free')).toContain('Free listing')
    expect(addListingBoostNote('monthly')).toContain('Monthly Spotlight')
    expect(addListingBoostNote('monthly')).toContain('payment pending')
    expect(addListingBoostNote('yearly')).toContain('€190 / year')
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
