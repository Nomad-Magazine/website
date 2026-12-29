import { escapeHtml } from './directory-console-email'

/** Explicit one-off: OnwardSky unpaid draft from 2026-12-29. */
export const PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS = new Set([
  '26c11d84-1834-4fc8-928e-bd64086a3276',
])

/**
 * Listings created at/after this instant are eligible (plus the allowlist).
 * No backfill of older unpaid drafts.
 */
export const PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO = '2026-12-29T19:00:00.000Z'

/** Cron sweep waits this long after listing creation before emailing. */
export const PUBLISH_FEE_RECOVERY_MIN_AGE_MS = 60 * 60 * 1000

export const PUBLISH_FEE_RECOVERY_FALLBACK_LISTING_COUNT = 280

export const PUBLISH_FEE_RECOVERY_EVENT = 'directory_publish_fee_unpaid'

export const PUBLISH_FEE_RECOVERY_FROM = 'hey@nomad-magazine.com'

export const PUBLISH_FEE_RECOVERY_CTA_PATH = '/console/'

export type PublishFeeRecoveryListing = {
  id: string
  status: string | null
  awaiting_publish_fee?: boolean | null
  published?: unknown
  owner_hidden?: boolean | null
  publish_fee_recovery_emailed_at?: string | null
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
}

export type PublishFeeRecoveryEmailContent = {
  subject: string
  html: string
  text: string
  ctaUrl: string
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
  return PUBLISH_FEE_RECOVERY_ALLOWLIST_IDS.has(String(listingId || '').trim())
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

export function isPublishFeeRecoveryOldEnough(
  listing: Pick<PublishFeeRecoveryListing, 'created_at'>,
  options: { nowMs?: number; minAgeMs?: number; skipMinAge?: boolean } = {},
): boolean {
  if (options.skipMinAge) return true
  const created = Date.parse(String(listing.created_at || ''))
  if (Number.isNaN(created)) return false
  const nowMs = options.nowMs ?? Date.now()
  const minAgeMs = options.minAgeMs ?? PUBLISH_FEE_RECOVERY_MIN_AGE_MS
  return nowMs - created >= minAgeMs
}

/**
 * Pure eligibility for the unpaid publish-fee recovery email.
 * Does not send; callers still claim the row before emailing.
 */
export function isEligibleForPublishFeeRecoveryEmail(
  listing: PublishFeeRecoveryListing | null | undefined,
  options: {
    ownerEmail?: string | null
    nowMs?: number
    minAgeMs?: number
    /** Stripe failure/expiry can email immediately; cron waits ~1h. */
    skipMinAge?: boolean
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
      skipMinAge: options.skipMinAge,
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
  const subject = `Your ${company} listing is saved`

  const p1 = `Your payment didn't go through when you submitted ${company} to the Nomad Directory, but your listing is saved, so you won't need to fill anything in again.`
  const p2 = `Once approved, ${company} gets a permanent listing alongside ${n}+ vetted companies for digital nomads, with your description and a direct link to your website. We review every listing, and the €19 fee keeps spam and abandoned projects out, so readers know the businesses listed there are real. It's a single payment with no subscription, edits are free, and you get a full refund if we don't approve it.`
  const p3 = `If your card keeps failing, just reply and I'll help.`

  const safeCompany = escapeHtml(company)
  const safeFirst = escapeHtml(firstName)
  const safeCta = escapeHtml(ctaUrl)
  const safeP1 = escapeHtml(p1)
  const safeP2 = escapeHtml(p2)
  const safeP3 = escapeHtml(p3)

  const html = `<div style="margin:0;padding:0;background:#f3f4f6;">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px;font-family:Georgia,'Times New Roman',serif;color:#111827;line-height:1.55;font-size:16px;">
    <p style="margin:0 0 16px;">Hi ${safeFirst},</p>
    <p style="margin:0 0 16px;">${safeP1}</p>
    <p style="margin:0 0 24px;">${safeP2}</p>
    <p style="margin:0 0 28px;">
      <a href="${safeCta}" style="display:inline-block;background:#facc15;color:#000;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:8px;">Finish my listing</a>
    </p>
    <p style="margin:0 0 16px;">${safeP3}</p>
    <p style="margin:0;">Valeria<br />Nomad Magazine</p>
  </div>
</div>`

  const text = `Hi ${firstName},

${p1}

${p2}

Finish my listing: ${ctaUrl}

${p3}

Valeria
Nomad Magazine`

  // Guardrails used in tests and before send.
  void safeCompany

  return { subject, html, text, ctaUrl }
}

export function publishFeeRecoveryEmailSanityCheck(content: PublishFeeRecoveryEmailContent): void {
  const blob = `${content.subject}\n${content.html}\n${content.text}`
  if (/\bboost\b/i.test(blob)) throw new Error('Recovery email must not use the word boost')
  if (/dofollow|pagerank|seo|ranking|traffic/i.test(blob)) {
    throw new Error('Recovery email must not promise traffic, ranking, or SEO')
  }
  if (!/Valeria/.test(content.text)) throw new Error('Recovery email must be signed as Valeria')
  if (!content.ctaUrl.includes('utm_source=bento')) {
    throw new Error('Recovery CTA must include utm_source=bento')
  }
  if (!content.ctaUrl.includes('utm_campaign=publish_fee_recovery')) {
    throw new Error('Recovery CTA must include utm_campaign=publish_fee_recovery')
  }
  if (!content.html.includes('Finish my listing')) {
    throw new Error('Recovery email must include Finish my listing CTA')
  }
}
