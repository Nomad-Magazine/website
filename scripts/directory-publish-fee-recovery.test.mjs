import { describe, expect, test } from 'bun:test'
import {
  buildPublishFeeRecoveryEmail,
  isEligibleForPublishFeeRecoveryEmail,
  isPublishFeeRecoveryAllowlisted,
  isPublishFeeRecoveryCohort,
  PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS,
  PUBLISH_FEE_RECOVERY_EVENT,
  PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO,
  PUBLISH_FEE_RECOVERY_FALLBACK_LISTING_COUNT,
  PUBLISH_FEE_RECOVERY_MIN_AGE_MS,
  publishFeeRecoveryCandidateOrFilter,
  publishFeeRecoveryCtaUrl,
  publishFeeRecoveryEmailSanityCheck,
  publishFeeRecoveryFirstName,
  publishFeeRecoveryListingCount,
  selectPublishFeeRecoveryCandidates,
} from '../src/utils/directory-publish-fee-recovery.ts'
import {
  isConsoleHomeReturnNext,
  unsignedConsoleHomeLoginRedirect,
} from '../src/utils/directory-console-login-redirect.ts'
import { consumeDirectoryReturn } from '../src/utils/directory-auth.ts'
import { directoryReturnTo } from '../src/utils/directory-votes.ts'

const ALLOWLIST_ID = '26c11d84-1834-4fc8-928e-bd64086a3276'
const NOW = Date.parse('2026-12-29T21:00:00.000Z')
const OLD_ENOUGH = new Date(NOW - PUBLISH_FEE_RECOVERY_MIN_AGE_MS - 60_000).toISOString()
const TOO_NEW = new Date(NOW - 5 * 60_000).toISOString()
const BEFORE_CUTOFF = '2026-12-28T12:00:00.000Z'
const AFTER_CUTOFF = '2026-12-29T19:30:00.000Z'

function baseListing(overrides = {}) {
  return {
    id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    status: 'draft',
    awaiting_publish_fee: true,
    published: null,
    owner_hidden: false,
    publish_fee_recovery_emailed_at: null,
    publish_fee_last_unpaid_at: null,
    created_at: OLD_ENOUGH,
    contact_first_name: 'Alex',
    draft: { title: 'OnwardSky' },
    has_paid_publish_fee: false,
    ...overrides,
  }
}

describe('publish fee recovery eligibility', () => {
  test('allowlist includes OnwardSky listing id', () => {
    expect(PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS).toContain(ALLOWLIST_ID)
    expect(isPublishFeeRecoveryAllowlisted(ALLOWLIST_ID)).toBe(true)
    expect(isPublishFeeRecoveryAllowlisted('other')).toBe(false)
  })

  test('cohort: after cutoff ok; before cutoff blocked unless allowlisted', () => {
    expect(isPublishFeeRecoveryCohort({ id: 'x', created_at: AFTER_CUTOFF })).toBe(true)
    expect(isPublishFeeRecoveryCohort({ id: 'x', created_at: BEFORE_CUTOFF })).toBe(false)
    expect(
      isPublishFeeRecoveryCohort({ id: ALLOWLIST_ID, created_at: BEFORE_CUTOFF }),
    ).toBe(true)
  })

  test('eligible unpaid draft after cutoff and min age', () => {
    const createdAt = AFTER_CUTOFF
    const nowMs = Date.parse(createdAt) + PUBLISH_FEE_RECOVERY_MIN_AGE_MS + 60_000
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ created_at: createdAt }), {
        ownerEmail: 'founder@example.com',
        nowMs,
      }),
    ).toEqual({ ok: true, reason: 'ok' })
  })

  test('blocks paid, published, hidden, rejected, already-emailed, too-new', () => {
    const email = { ownerEmail: 'founder@example.com', nowMs: NOW }
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ has_paid_publish_fee: true }), email)
        .reason,
    ).toBe('paid')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ published: { title: 'Live' } }), email)
        .reason,
    ).toBe('published')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ owner_hidden: true }), email).reason,
    ).toBe('hidden')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ status: 'rejected' }), email).reason,
    ).toBe('rejected')
    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({ publish_fee_recovery_emailed_at: '2026-12-29T20:00:00.000Z' }),
        email,
      ).reason,
    ).toBe('already_emailed')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ created_at: TOO_NEW }), email).reason,
    ).toBe('too_new')
  })

  test('recent Stripe unpaid nudge resets the 1h wait even when created_at is old', () => {
    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({
          created_at: OLD_ENOUGH,
          publish_fee_last_unpaid_at: TOO_NEW,
        }),
        { ownerEmail: 'a@b.co', nowMs: NOW },
      ).reason,
    ).toBe('too_new')
  })

  test('blocks before cutoff unless allowlisted; allowlist still respects 1h wait', () => {
    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({ id: 'not-allowlisted', created_at: BEFORE_CUTOFF }),
        { ownerEmail: 'a@b.co', nowMs: NOW },
      ).reason,
    ).toBe('before_cutoff')

    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({ id: ALLOWLIST_ID, created_at: BEFORE_CUTOFF }),
        { ownerEmail: 'a@b.co', nowMs: NOW },
      ),
    ).toEqual({ ok: true, reason: 'ok' })

    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({ id: ALLOWLIST_ID, created_at: TOO_NEW }),
        { ownerEmail: 'a@b.co', nowMs: NOW },
      ).reason,
    ).toBe('too_new')
  })

  test('requires draft + awaiting + owner email', () => {
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ status: 'pending' }), {
        ownerEmail: 'a@b.co',
        nowMs: NOW,
      }).reason,
    ).toBe('not_draft')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing({ awaiting_publish_fee: false }), {
        ownerEmail: 'a@b.co',
        nowMs: NOW,
      }).reason,
    ).toBe('not_awaiting')
    expect(
      isEligibleForPublishFeeRecoveryEmail(baseListing(), { ownerEmail: '', nowMs: NOW }).reason,
    ).toBe('missing_email')
  })
})

describe('publish fee recovery candidate selection (no starvation)', () => {
  test('or-filter puts cutoff and allowlist in the query', () => {
    const filter = publishFeeRecoveryCandidateOrFilter()
    expect(filter).toContain(`created_at.gte.${PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO}`)
    expect(filter).toContain(`id.in.(${ALLOWLIST_ID})`)
  })

  test('200 old pre-cutoff drafts do not block one new eligible draft', () => {
    const oldRows = Array.from({ length: 200 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      created_at: BEFORE_CUTOFF,
      publish_fee_last_unpaid_at: null,
    }))
    const newId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const newRow = {
      id: newId,
      created_at: OLD_ENOUGH,
      publish_fee_last_unpaid_at: null,
    }
    // Oldest-first load would starve; selectPublishFeeRecoveryCandidates + cohort filter must keep the new one.
    const mixedOldestFirst = [...oldRows, newRow]
    const selected = selectPublishFeeRecoveryCandidates(mixedOldestFirst, {
      nowMs: NOW,
      limit: 50,
    })
    expect(selected.map((r) => r.id)).toContain(newId)
    expect(selected.every((r) => r.id === newId || r.id === ALLOWLIST_ID || !r.id.startsWith('00000000'))).toBe(
      true,
    )
    expect(selected.length).toBe(1)
    expect(selected[0].id).toBe(newId)
  })

  test('orders newest eligible first', () => {
    const older = {
      id: '11111111-1111-4111-8111-111111111111',
      created_at: new Date(NOW - PUBLISH_FEE_RECOVERY_MIN_AGE_MS - 120_000).toISOString(),
    }
    const newer = {
      id: '22222222-2222-4222-8222-222222222222',
      created_at: new Date(NOW - PUBLISH_FEE_RECOVERY_MIN_AGE_MS - 60_000).toISOString(),
    }
    const selected = selectPublishFeeRecoveryCandidates([older, newer], { nowMs: NOW, limit: 10 })
    expect(selected.map((r) => r.id)).toEqual([newer.id, older.id])
  })
})

describe('publish fee recovery email rendering', () => {
  test('renders subject, HTML, text, CTA utms, and first-name fallback', () => {
    const withName = buildPublishFeeRecoveryEmail({
      company: 'OnwardSky',
      firstName: 'Bilal',
      listingCount: 312,
    })
    expect(withName.subject).toBe('Your OnwardSky listing is almost done')
    expect(withName.text).toContain('Hi Bilal,')
    expect(withName.text).toContain(
      'Your OnwardSky listing is saved and just needs the €19 payment to go to review',
    )
    expect(withName.text).toContain('alongside 312+ vetted companies')
    expect(withName.text).toContain('full refund if we don\'t approve it')
    expect(withName.text).toContain('If anything goes wrong at checkout')
    expect(withName.text).not.toContain('card keeps failing')
    expect(withName.text).toContain('Finish my listing:')
    expect(withName.text).toContain('Valeria')
    expect(withName.html).toContain('Finish my listing')
    expect(withName.html).toContain('utm_source=bento')
    expect(withName.ctaUrl).toContain('utm_campaign=publish_fee_recovery')
    publishFeeRecoveryEmailSanityCheck(withName)

    const noName = buildPublishFeeRecoveryEmail({ company: 'OnwardSky', firstName: '' })
    expect(noName.text).toContain('Hi there,')
    expect(publishFeeRecoveryFirstName('')).toBe('there')
    expect(publishFeeRecoveryListingCount(0)).toBe(PUBLISH_FEE_RECOVERY_FALLBACK_LISTING_COUNT)
    expect(publishFeeRecoveryCtaUrl()).toBe(
      'https://nomad-magazine.com/console/?utm_source=bento&utm_medium=email&utm_campaign=publish_fee_recovery',
    )
  })

  test('sanitizer rejects boost / SEO promises and decline-only wording', () => {
    const content = buildPublishFeeRecoveryEmail({ company: 'Acme', firstName: 'Pat' })
    expect(() => publishFeeRecoveryEmailSanityCheck(content)).not.toThrow()
    expect(() =>
      publishFeeRecoveryEmailSanityCheck({
        ...content,
        text: content.text + '\nboost your ranking',
      }),
    ).toThrow(/boost/i)
  })

  test('event name and cutoff constants are stable', () => {
    expect(PUBLISH_FEE_RECOVERY_EVENT).toBe('directory_publish_fee_unpaid')
    expect(PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO).toBe('2026-12-29T19:00:00.000Z')
  })
})

describe('publish fee recovery idempotency helpers', () => {
  test('already-emailed is not eligible even when otherwise perfect', () => {
    const listing = baseListing({
      publish_fee_recovery_emailed_at: '2026-12-29T20:00:00.000Z',
      created_at: OLD_ENOUGH,
    })
    const first = isEligibleForPublishFeeRecoveryEmail(listing, {
      ownerEmail: 'a@b.co',
      nowMs: NOW,
    })
    expect(first.ok).toBe(false)
    expect(first.reason).toBe('already_emailed')
  })
})

describe('publish fee recovery send path contracts', () => {
  test('paid re-check sits immediately before Bento send; claim released on pre-send throw', () => {
    const { readFileSync } = require('node:fs')
    const { join } = require('node:path')
    const source = readFileSync(
      join(import.meta.dir, '../src/utils/directory-publish-fee-recovery-send.ts'),
      'utf8',
    )
    const countIdx = source.indexOf('await countPublicDirectoryListings()')
    const paidRecheckIdx = source.indexOf(
      '// Re-check payment immediately before Bento send',
    )
    const bentoCallIdx = source.indexOf('await sendBentoTransactionalEmail(')
    expect(countIdx).toBeGreaterThan(-1)
    expect(paidRecheckIdx).toBeGreaterThan(countIdx)
    expect(bentoCallIdx).toBeGreaterThan(paidRecheckIdx)
    expect(source.slice(paidRecheckIdx, bentoCallIdx)).toContain(
      'findActivePublishFeeOrderForListing(listingId)',
    )
    expect(source).toContain('clearPublishFeeRecoveryEmailClaim(listingId).catch')
    expect(source).toContain('pre-send/send failed; claim released')
  })
})

describe('unsigned /console/ login redirect preserves UTMs and returns to console', () => {
  test('redirect includes next=/console/ with utm params and top-level utm_* for GA4', () => {
    const params = new URLSearchParams({
      utm_source: 'bento',
      utm_medium: 'email',
      utm_campaign: 'publish_fee_recovery',
      confirm: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    })
    const href = unsignedConsoleHomeLoginRedirect(params)
    expect(href.startsWith('/nomad-directory-edit/?')).toBe(true)
    const loginUrl = new URL(href, 'https://nomad-magazine.com')
    const next = loginUrl.searchParams.get('next')
    expect(next).toBeTruthy()
    expect(isConsoleHomeReturnNext(next)).toBe(true)
    expect(directoryReturnTo(next)).toContain('utm_source=bento')
    expect(directoryReturnTo(next)).toContain('utm_campaign=publish_fee_recovery')
    expect(directoryReturnTo(next).startsWith('/console/')).toBe(true)
    // GA4 reads landing-page query; utm_* must also be top-level (not only inside next=).
    expect(loginUrl.searchParams.get('utm_source')).toBe('bento')
    expect(loginUrl.searchParams.get('utm_medium')).toBe('email')
    expect(loginUrl.searchParams.get('utm_campaign')).toBe('publish_fee_recovery')
    expect(loginUrl.searchParams.get('confirm')).toBeNull()
  })

  test('bare /console/ still gets next=/console/ so login returns home', () => {
    const href = unsignedConsoleHomeLoginRedirect(new URLSearchParams())
    const loginUrl = new URL(href, 'https://nomad-magazine.com')
    expect(loginUrl.searchParams.get('next')).toBe('/console/')
    expect(isConsoleHomeReturnNext('/console/')).toBe(true)
  })

  test('auth callback consumeDirectoryReturn lands on /console/ with utms', () => {
    const next = directoryReturnTo(
      '/console/?utm_source=bento&utm_medium=email&utm_campaign=publish_fee_recovery',
    )
    const cookies = {
      get: () => ({ value: next }),
      delete: () => {},
    }
    const landed = consumeDirectoryReturn(
      cookies,
      new URL('https://nomad-magazine.com/auth/callback/?code=test'),
    )
    expect(landed).toBe(
      '/console/?utm_source=bento&utm_medium=email&utm_campaign=publish_fee_recovery',
    )
    expect(isConsoleHomeReturnNext(landed)).toBe(true)
  })
})
