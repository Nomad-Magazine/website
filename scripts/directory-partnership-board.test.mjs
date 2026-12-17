import { describe, expect, test } from 'bun:test'
import {
  cleanPartnershipPayload,
  filterPublicPartnerships,
  introRateLimited,
  INTRO_EMAIL_PER_POST_CAP,
  INTRO_IP_DAILY_CAP,
  partnershipCanRenew,
  partnershipIsExpired,
  partnershipIsLive,
  partnershipOutboundRel,
  partnershipRejectsContact,
  partnershipRobotsDirective,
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

describe('partnership feed filtering and expiry', () => {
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
    },
  ]

  test('drops expired posts and filters by type/category', () => {
    expect(filterPublicPartnerships(rows, { now }).map((r) => r.id)).toEqual(['1'])
    expect(filterPublicPartnerships(rows, { now: Date.parse('2026-09-01T12:00:00Z'), type: 'affiliate' }).map((r) => r.id)).toEqual([
      '2',
    ])
    expect(filterPublicPartnerships(rows, { now, category: 'Coliving' }).map((r) => r.id)).toEqual(['1'])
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

describe('partnership intro validation and rate limits', () => {
  test('validates intro fields and honeypot', () => {
    const ok = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Alex Rider',
      email: 'alex@example.com',
      company: 'https://example.com/',
      message: 'We run a coliving in Bali and would love to swap member perks for a month.',
      turnstile_token: 'token',
      website: '',
    })
    expect(ok.ok).toBe(true)

    const honeypot = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Bot',
      email: 'bot@example.com',
      company: '',
      message: 'We run a coliving in Bali and would love to swap member perks for a month.',
      turnstile_token: 'token',
      website: 'https://spam.example/',
    })
    expect(honeypot.ok).toBe(false)
    if (!honeypot.ok) expect(honeypot.status).toBe(200)

    const short = validatePartnershipIntroPayload({
      post_id: '11111111-1111-4111-8111-111111111111',
      name: 'Alex',
      email: 'alex@example.com',
      message: 'Too short',
      turnstile_token: 'token',
    })
    expect(short.ok).toBe(false)
  })

  test('rate-limit caps', () => {
    expect(introRateLimited({ ipToday: INTRO_IP_DAILY_CAP, emailOnPost: 0 })).toBe(true)
    expect(introRateLimited({ ipToday: 0, emailOnPost: INTRO_EMAIL_PER_POST_CAP })).toBe(true)
    expect(introRateLimited({ ipToday: INTRO_IP_DAILY_CAP - 1, emailOnPost: INTRO_EMAIL_PER_POST_CAP - 1 })).toBe(false)
  })

  test('robots switches after 10 live posts', () => {
    expect(partnershipRobotsDirective(9)).toBe('noindex, follow')
    expect(partnershipRobotsDirective(10)).toBe('index, follow')
  })
})
