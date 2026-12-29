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
  publishFeeRecoveryCtaUrl,
  publishFeeRecoveryEmailSanityCheck,
  publishFeeRecoveryFirstName,
  publishFeeRecoveryListingCount,
} from '../src/utils/directory-publish-fee-recovery.ts'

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
    created_at: OLD_ENOUGH,
    contact_first_name: 'Alex',
    draft: { title: 'OnwardSky' },
    has_paid_publish_fee: false,
    ...overrides,
  }
}

describe('publish fee recovery eligibility', () => {
  test('allowlist includes OnwardSky listing id', () => {
    expect(PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS.has(ALLOWLIST_ID)).toBe(true)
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

  test('blocks before cutoff unless allowlisted; allowlist still respects too-new unless skipped', () => {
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

    expect(
      isEligibleForPublishFeeRecoveryEmail(
        baseListing({ id: ALLOWLIST_ID, created_at: TOO_NEW }),
        { ownerEmail: 'a@b.co', nowMs: NOW, skipMinAge: true },
      ),
    ).toEqual({ ok: true, reason: 'ok' })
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

describe('publish fee recovery email rendering', () => {
  test('renders subject, HTML, text, CTA utms, and first-name fallback', () => {
    const withName = buildPublishFeeRecoveryEmail({
      company: 'OnwardSky',
      firstName: 'Sam',
      listingCount: 312,
    })
    expect(withName.subject).toBe('Your OnwardSky listing is saved')
    expect(withName.text).toContain('Hi Sam,')
    expect(withName.text).toContain('alongside 312+ vetted companies')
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

  test('sanitizer rejects boost / SEO promises', () => {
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
      skipMinAge: true,
    })
    expect(first.ok).toBe(false)
    expect(first.reason).toBe('already_emailed')
  })
})
