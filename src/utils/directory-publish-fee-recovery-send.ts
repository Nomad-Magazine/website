import { env } from 'cloudflare:workers'
import { sendBentoTransactionalEmail, trackBentoEvent } from './bento'
import {
  applyDirectoryEmailSubject,
  resolveConsoleNotificationRecipient,
  type DirectoryEmailEnv,
} from './directory-console-email-routing'
import {
  buildPublishFeeRecoveryEmail,
  isEligibleForPublishFeeRecoveryEmail,
  isPublishFeeLastUnpaidReason,
  PUBLISH_FEE_RECOVERY_EVENT,
  parsePublishFeeRecoveryFromAddress,
  publishFeeRecoveryCompany,
  publishFeeRecoveryEmailSanityCheck,
  publishFeeRecoveryListingCount,
  resolvePublishFeeRecoveryEmailVariant,
  type PublishFeeLastUnpaidReason,
} from './directory-publish-fee-recovery'
import {
  claimPublishFeeRecoveryEmail,
  clearPublishFeeRecoveryEmailClaim,
  countPublicDirectoryListings,
  findActivePublishFeeOrderForListing,
  listPublishFeeRecoveryCandidates,
  loadPublishFeeRecoveryListing,
  nudgePublishFeeRecoveryUnpaid,
  ownerEmailForUser,
  type PublishFeeRecoveryListingRow,
} from './directory-publish-fee-recovery-store'

type SendResult = {
  sent: boolean
  reason:
    | 'sent'
    | 'ineligible'
    | 'claim_failed'
    | 'send_failed'
    | 'missing_config'
    | 'paid'
    | string
  eligibilityReason?: string
  variant?: string
}

function optionalBinding(key: string): string | undefined {
  const value = (env as unknown as Record<string, string | undefined>)[key]?.trim()
  if (!value || /_PLACEHOLDER$/i.test(value)) return undefined
  return value
}

function emailEnv(): DirectoryEmailEnv {
  return {
    DIRECTORY_EMAIL_MODE: optionalBinding('DIRECTORY_EMAIL_MODE'),
    DIRECTORY_EMAIL_TEST_TO: optionalBinding('DIRECTORY_EMAIL_TEST_TO'),
  }
}

function recoveryFromAddress(): string {
  // Bento emails API requires a bare author email, not `Name <addr>`.
  return parsePublishFeeRecoveryFromAddress(optionalBinding('DIRECTORY_FROM_EMAIL'))
}

async function withPaidFlag(
  listing: PublishFeeRecoveryListingRow,
): Promise<PublishFeeRecoveryListingRow> {
  const paid = await findActivePublishFeeOrderForListing(listing.id)
  return { ...listing, has_paid_publish_fee: Boolean(paid) }
}

/**
 * Idempotent: claims the listing, prepares the email, re-checks unpaid immediately
 * before Bento send, then sends one transactional email + analytics event.
 * Always respects the ~1h wait from submission, last unpaid nudge, or checkout start.
 * Any pre-send failure releases the claim so the next hourly cron can retry.
 */
export async function sendPublishFeeRecoveryForListing(
  listingId: string,
  options: { siteOrigin?: string; nowMs?: number } = {},
): Promise<SendResult> {
  const loaded = await loadPublishFeeRecoveryListing(listingId)
  if (!loaded) return { sent: false, reason: 'ineligible', eligibilityReason: 'missing' }

  const listing = await withPaidFlag(loaded)
  const ownerEmail = await ownerEmailForUser(listing.owner_id)
  const eligibility = isEligibleForPublishFeeRecoveryEmail(listing, {
    ownerEmail,
    nowMs: options.nowMs,
  })
  if (!eligibility.ok) {
    return { sent: false, reason: 'ineligible', eligibilityReason: eligibility.reason }
  }

  const claimed = await claimPublishFeeRecoveryEmail(listingId)
  if (!claimed) {
    return { sent: false, reason: 'claim_failed', eligibilityReason: 'already_emailed' }
  }

  try {
    const listingCount = publishFeeRecoveryListingCount(await countPublicDirectoryListings())
    const company = publishFeeRecoveryCompany(listing.draft?.title)
    const variant = resolvePublishFeeRecoveryEmailVariant(listing)
    const content = buildPublishFeeRecoveryEmail({
      company,
      firstName: listing.contact_first_name,
      listingCount,
      siteOrigin: options.siteOrigin,
      variant,
    })
    publishFeeRecoveryEmailSanityCheck(content)

    const routing = emailEnv()
    const { to, testMode } = resolveConsoleNotificationRecipient(routing, ownerEmail!)
    const subject = applyDirectoryEmailSubject(content.subject, testMode)

    // Re-check payment immediately before Bento send (Checkout may have completed meanwhile).
    const paidNow = await findActivePublishFeeOrderForListing(listingId)
    if (paidNow) {
      await clearPublishFeeRecoveryEmailClaim(listingId)
      return { sent: false, reason: 'paid', eligibilityReason: 'paid' }
    }

    const emailResult = await sendBentoTransactionalEmail({
      to,
      from: recoveryFromAddress(),
      subject,
      html: content.html,
      text: content.text,
      transactional: true,
    })

    if (!emailResult.ok) {
      await clearPublishFeeRecoveryEmailClaim(listingId)
      console.error('[publish-fee-recovery] bento send failed', {
        listingId,
        error: emailResult.error,
        status: emailResult.status,
        // Non-2xx body (no secrets) — e.g. rejected / unknown author.
        body: emailResult.body,
      })
      return {
        sent: false,
        reason: emailResult.error === 'missing_config' ? 'missing_config' : 'send_failed',
      }
    }

    const eventResult = await trackBentoEvent({
      email: to,
      type: PUBLISH_FEE_RECOVERY_EVENT,
      fields: {
        listing_id: listingId,
        company,
        first_name: String(listing.contact_first_name || '').trim(),
        variant,
        unpaid_reason: String(listing.publish_fee_last_unpaid_reason || ''),
      },
      details: {
        listing_id: listingId,
        company,
        listing_count: listingCount,
        cta_url: content.ctaUrl,
        variant,
        unpaid_reason: listing.publish_fee_last_unpaid_reason ?? null,
        test_mode: testMode,
      },
    })
    if (!eventResult.ok) {
      console.error('[publish-fee-recovery] bento event failed after email', {
        listingId,
        error: eventResult.error,
      })
    }

    console.info('[publish-fee-recovery] sent', { listingId, testMode, variant })
    return { sent: true, reason: 'sent', variant }
  } catch (error) {
    await clearPublishFeeRecoveryEmailClaim(listingId).catch(() => {})
    console.error('[publish-fee-recovery] pre-send/send failed; claim released', {
      listingId,
      message: error instanceof Error ? error.message : 'unknown',
    })
    return { sent: false, reason: 'send_failed' }
  }
}

/** Hourly cron / secured API sweep — only sender. */
export async function runPublishFeeRecoverySweep(options: {
  limit?: number
  nowMs?: number
  siteOrigin?: string
} = {}): Promise<{ scanned: number; sent: number; skipped: number }> {
  const candidates = await listPublishFeeRecoveryCandidates({
    limit: options.limit ?? 50,
    nowMs: options.nowMs,
  })
  let sent = 0
  let skipped = 0
  for (const row of candidates) {
    const result = await sendPublishFeeRecoveryForListing(row.id, {
      nowMs: options.nowMs,
      siteOrigin: options.siteOrigin,
    })
    if (result.sent) sent += 1
    else skipped += 1
  }
  console.info('[publish-fee-recovery] sweep done', {
    scanned: candidates.length,
    sent,
    skipped,
  })
  return { scanned: candidates.length, sent, skipped }
}

/**
 * Stripe unpaid path: record nudge + reason only. Never send while the buyer may still retry Checkout.
 * - failed: payment_intent.payment_failed / async_payment_failed
 * - expired: checkout.session.expired
 */
export async function nudgePublishFeeRecoveryFromStripeListingId(
  listingId: string | null | undefined,
  reason: PublishFeeLastUnpaidReason,
): Promise<{ nudged: boolean }> {
  const id = String(listingId || '').trim()
  if (!id || !isPublishFeeLastUnpaidReason(reason)) return { nudged: false }
  const nudged = await nudgePublishFeeRecoveryUnpaid(id, reason)
  return { nudged }
}
