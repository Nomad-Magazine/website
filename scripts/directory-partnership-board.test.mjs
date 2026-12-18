import { describe, expect, test } from 'bun:test'
import {
  bindRequesterEmail,
  cleanPartnershipPayload,
  filterMemberPartnerships,
  formatPartnershipUnreadBadge,
  introRateLimited,
  INTRO_EMAIL_PER_POST_CAP,
  INTRO_IP_DAILY_CAP,
  isDirectoryMember,
  isPartnershipNewForVisit,
  listingContactName,
  partnershipCanRenew,
  partnershipIsExpired,
  partnershipIsLive,
  partnershipOutboundRel,
  partnershipRejectsContact,
  requesterNameFromListings,
  validatePartnershipIntroPayload,
} from '../src/utils/directory-partnership.ts'

describe('partnership payload validation', () => {
  test('accepts a valid barter invite', () => {
    const result = cleanPartnershipPayload({
      type: 'barter',
      headline: 'Looking for a coworking swap',
      offer: 'We can offer free desk days for visiting teams in Lisbon.',
      looking_for: 'Quiet meeting rooms or day passes in Chiang Mai.',
      commission: '',
      url: 'https://example.com/barter/',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.payload.commission).toBe('')
      expect(result.payload.looking_for.length).toBeGreaterThan(19)
    }
  })

  test('accepts a valid affiliate invite', () => {
    const result = cleanPartnershipPayload({
      type: 'affiliate',
      headline: 'Join our travel insurance affiliate programme',
      offer: 'Promote our nomad insurance plans with tracked affiliate links and monthly payouts.',
      looking_for: 'should be cleared',
      commission: '30% recurring for 12 months',
      url: 'https://example.com/affiliates/',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.payload.looking_for).toBe('')
      expect(result.payload.commission).toContain('30%')
    }
  })

  test('blocks contact info in headline and offer', () => {
    expect(partnershipRejectsContact('Email us at team@example.com please')).toBe(true)
    expect(partnershipRejectsContact('Ping on telegram @nomadswap')).toBe(true)
    expect(partnershipRejectsContact('WhatsApp +44 7700 900123')).toBe(true)
    expect(
      cleanPartnershipPayload({
        type: 'barter',
        headline: 'Reach me at hello@brand.com soon',
        offer: 'We can offer free desk days for visiting teams in Lisbon.',
        looking_for: 'Quiet meeting rooms or day passes in Chiang Mai.',
      }).ok,
    ).toBe(false)
  })

  test('enforces lengths and https-only urls', () => {
    expect(
      cleanPartnershipPayload({
        type: 'barter',
        headline: 'Too short',
        offer: 'We can offer free desk days for visiting teams in Lisbon.',
        looking_for: 'Quiet meeting rooms or day passes in Chiang Mai.',
      }).ok,
    ).toBe(false)
    expect(
      cleanPartnershipPayload({
        type: 'affiliate',
        headline: 'Join our travel insurance affiliate programme',
        offer: 'Promote our nomad insurance plans with tracked affiliate links and monthly payouts.',
        commission: '30% recurring for 12 months',
        url: 'http://insecure.example/',
      }).ok,
    ).toBe(false)
  })
})

describe('console member model and feed filtering', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const rows = [
    {
      id: '1',
      listing_id: 'a',
      listing_title: 'Harbor Desk',
      category: 'Coliving',
      image: '',
      payload: {
        type: 'barter',
        headline: 'Looking for a coworking swap',
        offer: 'We can offer free desk days for visiting teams in Lisbon.',
        looking_for: 'Quiet meeting rooms or day passes in Chiang Mai.',
        commission: '',
        url: '',
      },
      published_at: '2026-11-01T12:00:00Z',
      expires_at: '2027-01-30T12:00:00Z',
      is_own: false,
    },
    {
      id: '2',
      listing_id: 'b',
      listing_title: 'Nomad Cover',
      category: 'Insurance',
      image: '',
      payload: {
        type: 'affiliate',
        headline: 'Join our travel insurance affiliate programme',
        offer: 'Promote our nomad insurance plans with tracked affiliate links and monthly payouts.',
        looking_for: '',
        commission: '30% recurring for 12 months',
        url: 'https://example.com/affiliates/',
      },
      published_at: '2026-08-01T12:00:00Z',
      expires_at: '2026-10-30T12:00:00Z',
      is_own: true,
    },
  ]

  test('membership: published listing or admin', () => {
    expect(isDirectoryMember({ isAdmin: true, listings: [] })).toBe(true)
    expect(isDirectoryMember({ isAdmin: false, listings: [{ published: null }] })).toBe(false)
    expect(isDirectoryMember({ isAdmin: false, listings: [{ published: { title: 'Live' } }] })).toBe(true)
  })

  test('unread badge formatting', () => {
    expect(formatPartnershipUnreadBadge(0)).toBeNull()
    expect(formatPartnershipUnreadBadge(3)).toBe('3')
    expect(formatPartnershipUnreadBadge(9)).toBe('9')
    expect(formatPartnershipUnreadBadge(12)).toBe('9+')
  })

  test('new-for-visit uses last_seen cursor and skips own posts', () => {
    expect(isPartnershipNewForVisit({ published_at: '2026-12-10T10:00:00Z', is_own: true }, null)).toBe(false)
    expect(isPartnershipNewForVisit({ published_at: '2026-12-10T10:00:00Z', is_own: false }, null)).toBe(true)
    expect(
      isPartnershipNewForVisit(
        { published_at: '2026-12-10T10:00:00Z', is_own: false },
        '2026-12-09T10:00:00Z',
      ),
    ).toBe(true)
    expect(
      isPartnershipNewForVisit(
        { published_at: '2026-12-10T10:00:00Z', is_own: false },
        '2026-12-11T10:00:00Z',
      ),
    ).toBe(false)
  })

  test('drops expired posts and filters by type/category', () => {
    expect(filterMemberPartnerships(rows, { now }).map((r) => r.id)).toEqual(['1'])
    expect(filterMemberPartnerships(rows, { now: Date.parse('2026-09-01T12:00:00Z'), type: 'affiliate' }).map((r) => r.id)).toEqual([
      '2',
    ])
    expect(filterMemberPartnerships(rows, { now, category: 'Coliving' }).map((r) => r.id)).toEqual(['1'])
  })

  test('live / renew helpers', () => {
    expect(partnershipIsExpired('2026-08-01T12:00:00Z', now)).toBe(true)
    expect(partnershipIsLive('approved', '2026-11-01T12:00:00Z', now)).toBe(true)
    expect(partnershipIsLive('pending', null, now)).toBe(true)
    expect(partnershipCanRenew('approved', '2026-08-01T12:00:00Z', now)).toBe(true)
    expect(partnershipCanRenew('approved', '2026-10-03T12:00:00Z', now)).toBe(true)
    expect(partnershipCanRenew('approved', '2026-11-01T12:00:00Z', now)).toBe(false)
  })
})

describe('partnership outbound rel attributes', () => {
  test('affiliate is sponsored ugc; barter is ugc nofollow', () => {
    expect(partnershipOutboundRel('affiliate')).toBe('sponsored ugc noopener noreferrer')
    expect(partnershipOutboundRel('barter')).toBe('ugc nofollow noopener noreferrer')
  })
})

describe('partnership intro validation (member console, no Turnstile)', () => {
  test('validates intro fields and honeypot without turnstile or client email', () => {
    const ok = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Alex Rider',
      company: 'https://example.com/',
      message: 'We run a coliving in Bali and would love to swap member perks for a month.',
      website: '',
    })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.payload).not.toHaveProperty('email')
      expect(ok.payload).not.toHaveProperty('turnstile_token')
    }

    const honeypot = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Bot',
      company: '',
      message: 'We run a coliving in Bali and would love to swap member perks for a month.',
      website: 'https://spam.example/',
    })
    expect(honeypot.ok).toBe(false)
    if (!honeypot.ok) expect(honeypot.status).toBe(200)

    const short = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Alex',
      message: 'Too short',
    })
    expect(short.ok).toBe(false)
  })

  test('binds requester email from the signed-in account', () => {
    expect(bindRequesterEmail('Alex@Example.COM')).toBe('alex@example.com')
    expect(bindRequesterEmail('not-an-email')).toBeNull()
    expect(bindRequesterEmail('')).toBeNull()
  })

  test('formats listing contact name for intro prefill', () => {
    expect(listingContactName({ contact_first_name: 'Alex', contact_last_name: 'Rivera' })).toBe('Alex Rivera')
    expect(listingContactName({ contact_first_name: '  Maya ', contact_last_name: '' })).toBe('Maya')
    expect(listingContactName({ contact_first_name: '', contact_last_name: '' })).toBe('')
    expect(
      requesterNameFromListings([
        { published: null, contact_first_name: 'Draft', contact_last_name: 'Only' },
        { published: { title: 'Live' }, contact_first_name: 'Alex', contact_last_name: 'Rivera' },
      ]),
    ).toBe('Alex Rivera')
  })

  test('rate-limit caps', () => {
    expect(introRateLimited({ ipToday: INTRO_IP_DAILY_CAP, emailOnPost: 0 })).toBe(true)
    expect(introRateLimited({ ipToday: 0, emailOnPost: INTRO_EMAIL_PER_POST_CAP })).toBe(true)
    expect(introRateLimited({ ipToday: INTRO_IP_DAILY_CAP - 1, emailOnPost: INTRO_EMAIL_PER_POST_CAP - 1 })).toBe(false)
  })
})
