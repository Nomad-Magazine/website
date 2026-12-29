import { escapeHtml } from './directory-console-email'

/** Explicit one-off: OnwardSky unpaid draft from 2026-12-29 (known payment failure). */
export const PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS = [
  '26c11d84-1834-4fc8-928e-bd64086a3276',
] as const

export const PUBLISH_FEE_RECOVERY_ALLOWLIST_ID_SET = new Set<string>(PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS)

/**
 * Listings created at/after this instant are eligible (plus the allowlist).
 * No backfill of older unpaid drafts.
 */
export const PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO = '2026-12-29T19:00:00.000Z'

/** Cron sweep waits this long after submission or the last unpaid nudge. */
export const PUBLISH_FEE_RECOVERY_MIN_AGE_MS = 60 * 60 * 1000

export const PUBLISH_FEE_RECOVERY_FALLBACK_LISTING_COUNT = 280

export const PUBLISH_FEE_RECOVERY_EVENT = 'directory_publish_fee_unpaid'

export const PUBLISH_FEE_RECOVERY_FROM = 'hey@nomad-magazine.com'

export const PUBLISH_FEE_RECOVERY_CTA_PATH = '/console/'

/**
 * Bento `/batch/emails` expects `from` as a bare author email (not `Name <addr>`).
 * Parses DIRECTORY_FROM_EMAIL-style values down to the address only.
 */
export function parsePublishFeeRecoveryFromAddress(raw?: string | null): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return PUBLISH_FEE_RECOVERY_FROM
  const angle = trimmed.match(/<([^<>]+)>/)
  if (angle?.[1]) {
    const email = angle[1].trim()
    if (email.includes('@')) return email
  }
  // Bare address (optionally with surrounding quotes / whitespace already trimmed).
  if (/^[^\s<>]+@[^\s<>]+$/.test(trimmed)) return trimmed
  return PUBLISH_FEE_RECOVERY_FROM
}

/** Stored on the listing when Checkout starts or Stripe reports unpaid. */
export type PublishFeeLastUnpaidReason = 'failed' | 'expired' | 'checkout_started'

/** Email wording variant chosen at send time. */
export type PublishFeeRecoveryEmailVariant = 'failed' | 'abandoned'

export type PublishFeeRecoveryListing = {
  id: string
  status: string | null
  awaiting_publish_fee?: boolean | null
  published?: unknown
  owner_hidden?: boolean | null
  publish_fee_recovery_emailed_at?: string | null
  publish_fee_last_unpaid_at?: string | null
  publish_fee_last_unpaid_reason?: PublishFeeLastUnpaidReason | string | null
  created_at?: string | null
  contact_first_name?: string | null
  draft?: { title?: string | null } | null
  has_paid_publish_fee?: boolean | null
}

export type PublishFeeRecoveryEligibilityReason =
  | 'ok'
  | 'missing'
  | 'not_draft'
  | 'not_awaiting'
  | 'published'
  | 'hidden'
  | 'rejected'
  | 'paid'
  | 'already_emailed'
  | 'too_new'
  | 'before_cutoff'
  | 'missing_email'

export type PublishFeeRecoveryEligibility = {
  ok: boolean
  reason: PublishFeeRecoveryEligibilityReason
}

export type BuildPublishFeeRecoveryEmailOptions = {
  company: string
  firstName?: string | null
  listingCount?: number
  ctaUrl?: string
  siteOrigin?: string
  variant: PublishFeeRecoveryEmailVariant
}

export type PublishFeeRecoveryEmailContent = {
  subject: string
  html: string
  text: string
  ctaUrl: string
  variant: PublishFeeRecoveryEmailVariant
  ctaLabel: string
}

export type PublishFeeRecoveryCandidateRow = {
  id: string
  created_at: string
  publish_fee_last_unpaid_at?: string | null
}

function siteOrigin(origin?: string): string {
  const trimmed = String(origin || '').trim()
  if (trimmed && /^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, '')
  return 'https://nomad-magazine.com'
}

export function publishFeeRecoveryListingCount(count?: number | null): number {
  return Number.isFinite(count) && (count as number) > 0
    ? Math.floor(count as number)
    : PUBLISH_FEE_RECOVERY_FALLBACK_LISTING_COUNT
}

export function publishFeeRecoveryFirstName(firstName?: string | null): string {
  const trimmed = String(firstName || '').trim()
  return trimmed || 'there'
}

export function publishFeeRecoveryCompany(title?: string | null): string {
  const trimmed = String(title || '').trim()
  return trimmed || 'Your listing'
}

export function publishFeeRecoveryCtaUrl(origin?: string): string {
  const base = siteOrigin(origin)
  const url = new URL(`${base}${PUBLISH_FEE_RECOVERY_CTA_PATH}`)
  url.searchParams.set('utm_source', 'bento')
  url.searchParams.set('utm_medium', 'email')
  url.searchParams.set('utm_campaign', 'publish_fee_recovery')
  return url.toString()
}

export function isPublishFeeRecoveryAllowlisted(listingId: string | null | undefined): boolean {
  return PUBLISH_FEE_RECOVERY_ALLOWLIST_ID_SET.has(String(listingId || '').trim())
}

export function isPublishFeeLastUnpaidReason(
  value: string | null | undefined,
): value is PublishFeeLastUnpaidReason {
  return value === 'failed' || value === 'expired' || value === 'checkout_started'
}

/**
 * A) failed — Stripe payment failure recorded, or known allowlisted failure (OnwardSky).
 * B) abandoned — Checkout expired / started / no failure recorded.
 */
export function resolvePublishFeeRecoveryEmailVariant(
  listing: Pick<PublishFeeRecoveryListing, 'id' | 'publish_fee_last_unpaid_reason'>,
): PublishFeeRecoveryEmailVariant {
  if (isPublishFeeRecoveryAllowlisted(listing.id)) return 'failed'
  if (listing.publish_fee_last_unpaid_reason === 'failed') return 'failed'
  return 'abandoned'
}

export function isPublishFeeRecoveryCohort(
  listing: Pick<PublishFeeRecoveryListing, 'id' | 'created_at'>,
  cutoffIso: string = PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO,
): boolean {
  if (isPublishFeeRecoveryAllowlisted(listing.id)) return true
  const created = Date.parse(String(listing.created_at || ''))
  const cutoff = Date.parse(cutoffIso)
  if (Number.isNaN(created) || Number.isNaN(cutoff)) return false
  return created >= cutoff
}

/** Age clock: later of submission time and last unpaid nudge. */
export function publishFeeRecoveryAgeAnchorMs(
  listing: Pick<PublishFeeRecoveryListing, 'created_at' | 'publish_fee_last_unpaid_at'>,
): number | null {
  const created = Date.parse(String(listing.created_at || ''))
  const nudged = Date.parse(String(listing.publish_fee_last_unpaid_at || ''))
  const times = [created, nudged].filter((n) => !Number.isNaN(n))
  if (!times.length) return null
  return Math.max(...times)
}

export function isPublishFeeRecoveryOldEnough(
  listing: Pick<PublishFeeRecoveryListing, 'created_at' | 'publish_fee_last_unpaid_at'>,
  options: { nowMs?: number; minAgeMs?: number } = {},
): boolean {
  const anchor = publishFeeRecoveryAgeAnchorMs(listing)
  if (anchor == null) return false
  const nowMs = options.nowMs ?? Date.now()
  const minAgeMs = options.minAgeMs ?? PUBLISH_FEE_RECOVERY_MIN_AGE_MS
  return nowMs - anchor >= minAgeMs
}

/**
 * PostgREST `.or()` filter so old pre-cutoff drafts never starve the sweep.
 * Shape: created_at.gte.<cutoff>,id.in.(allowlist...)
 */
export function publishFeeRecoveryCandidateOrFilter(
  cutoffIso: string = PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO,
  allowlist: readonly string[] = PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS,
): string {
  const ids = allowlist.map((id) => id.trim()).filter(Boolean)
  if (!ids.length) return `created_at.gte.${cutoffIso}`
  return `created_at.gte.${cutoffIso},id.in.(${ids.join(',')})`
}

/**
 * Pure candidate selection used by the store (after DB query) and tests.
 * Newest first; age gate uses max(created_at, last_unpaid_at).
 */
export function selectPublishFeeRecoveryCandidates(
  rows: PublishFeeRecoveryCandidateRow[],
  options: {
    nowMs?: number
    cutoffIso?: string
    minAgeMs?: number
    limit?: number
  } = {},
): Array<{ id: string }> {
  const nowMs = options.nowMs ?? Date.now()
  const cutoffIso = options.cutoffIso ?? PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO
  const minAgeMs = options.minAgeMs ?? PUBLISH_FEE_RECOVERY_MIN_AGE_MS
  const limit = options.limit ?? 50

  const eligible = rows
    .filter((row) => {
      if (!isPublishFeeRecoveryCohort(row, cutoffIso)) return false
      return isPublishFeeRecoveryOldEnough(row, { nowMs, minAgeMs })
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

  return eligible.slice(0, limit).map((row) => ({ id: row.id }))
}

/**
 * Pure eligibility for the unpaid publish-fee recovery email.
 * Always respects the ~1h wait.
 */
export function isEligibleForPublishFeeRecoveryEmail(
  listing: PublishFeeRecoveryListing | null | undefined,
  options: {
    ownerEmail?: string | null
    nowMs?: number
    minAgeMs?: number
    cutoffIso?: string
  } = {},
): PublishFeeRecoveryEligibility {
  if (!listing?.id) return { ok: false, reason: 'missing' }

  const status = String(listing.status || '').trim()
  if (status === 'rejected') return { ok: false, reason: 'rejected' }
  if (status !== 'draft') return { ok: false, reason: 'not_draft' }
  if (!listing.awaiting_publish_fee) return { ok: false, reason: 'not_awaiting' }
  if (listing.published) return { ok: false, reason: 'published' }
  if (listing.owner_hidden) return { ok: false, reason: 'hidden' }
  if (listing.has_paid_publish_fee) return { ok: false, reason: 'paid' }
  if (listing.publish_fee_recovery_emailed_at) return { ok: false, reason: 'already_emailed' }

  const email = String(options.ownerEmail || '').trim()
  if (!email) return { ok: false, reason: 'missing_email' }

  if (!isPublishFeeRecoveryCohort(listing, options.cutoffIso)) {
    return { ok: false, reason: 'before_cutoff' }
  }

  if (
    !isPublishFeeRecoveryOldEnough(listing, {
      nowMs: options.nowMs,
      minAgeMs: options.minAgeMs,
    })
  ) {
    return { ok: false, reason: 'too_new' }
  }

  return { ok: true, reason: 'ok' }
}

export function buildPublishFeeRecoveryEmail(
  options: BuildPublishFeeRecoveryEmailOptions,
): PublishFeeRecoveryEmailContent {
  const company = publishFeeRecoveryCompany(options.company)
  const firstName = publishFeeRecoveryFirstName(options.firstName)
  const n = publishFeeRecoveryListingCount(options.listingCount)
  const ctaUrl = options.ctaUrl?.trim() || publishFeeRecoveryCtaUrl(options.siteOrigin)
  const variant = options.variant

  const subject =
    variant === 'failed'
      ? `Your €19 payment for ${company} failed`
      : `Your ${company} listing is almost done`

  const p1 =
    variant === 'failed'
      ? `Your €19 payment for ${company} didn't go through, but your listing is saved.`
      : `You didn't finish the €19 payment for ${company}, but your listing is saved.`

  const p2 =
    variant === 'failed'
      ? `Try again and we'll review it, then ${company} joins ${n}+ vetted companies for digital nomads. One payment, full refund if we don't approve it.`
      : `Finish it and we'll review it, then ${company} joins ${n}+ vetted companies for digital nomads. One payment, full refund if we don't approve it.`

  const ctaLabel = variant === 'failed' ? 'Retry payment' : 'Finish my listing'

  const safeFirst = escapeHtml(firstName)
  const safeCta = escapeHtml(ctaUrl)
  const safeP1 = escapeHtml(p1)
  const safeP2 = escapeHtml(p2)
  const safeCtaLabel = escapeHtml(ctaLabel)

  const html = `<div style="margin:0;padding:0;background:#f3f4f6;">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px;font-family:Georgia,'Times New Roman',serif;color:#111827;line-height:1.55;font-size:16px;">
    <p style="margin:0 0 16px;">Hi ${safeFirst},</p>
    <p style="margin:0 0 16px;">${safeP1}</p>
    <p style="margin:0 0 24px;">${safeP2}</p>
    <p style="margin:0 0 28px;">
      <a href="${safeCta}" style="display:inline-block;background:#facc15;color:#000;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:8px;">${safeCtaLabel}</a>
    </p>
    <p style="margin:0;">Valeria<br />Nomad Magazine</p>
  </div>
</div>`

  const text = `Hi ${firstName},

${p1}

${p2}

${ctaLabel}: ${ctaUrl}

Valeria
Nomad Magazine`

  return { subject, html, text, ctaUrl, variant, ctaLabel }
}

export function publishFeeRecoveryEmailSanityCheck(content: PublishFeeRecoveryEmailContent): void {
  const blob = `${content.subject}\n${content.html}\n${content.text}`
  if (/\bboost\b/i.test(blob)) throw new Error('Recovery email must not use the word boost')
  if (/dofollow|pagerank|seo|ranking|traffic/i.test(blob)) {
    throw new Error('Recovery email must not promise traffic, ranking, or SEO')
  }
  if (!/Valeria/.test(content.text)) throw new Error('Recovery email must be signed as Valeria')
  if (/If anything goes wrong/i.test(blob)) {
    throw new Error('Recovery email must not include the separate help line')
  }
  if (content.variant === 'failed') {
    if (!/payment for .+ failed/.test(content.subject)) {
      throw new Error('Failed variant subject must say payment failed')
    }
    if (!/didn't go through/.test(content.text)) {
      throw new Error('Failed variant must say payment did not go through')
    }
    if (!content.html.includes('Retry payment')) {
      throw new Error('Failed variant must use Retry payment CTA')
    }
  } else {
    if (!/almost done/.test(content.subject)) {
      throw new Error('Abandoned variant subject must say listing is almost done')
    }
    if (!/didn't finish the €19 payment/.test(content.text)) {
      throw new Error('Abandoned variant must say payment was not finished')
    }
    if (!content.html.includes('Finish my listing')) {
      throw new Error('Abandoned variant must use Finish my listing CTA')
    }
  }
  if (!content.ctaUrl.includes('utm_source=bento')) {
    throw new Error('Recovery CTA must include utm_source=bento')
  }
  if (!content.ctaUrl.includes('utm_campaign=publish_fee_recovery')) {
    throw new Error('Recovery CTA must include utm_campaign=publish_fee_recovery')
  }
}
