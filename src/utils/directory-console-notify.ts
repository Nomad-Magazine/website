import { env } from 'cloudflare:workers'
import { serviceClient } from './directory-vote-cast'
import {
  buildAdminBoostOverCapRefundEmail,
  buildAdminBoostWaitlistEmail,
  buildAdminReviewOrderEmail,
  buildAdminSubmissionEmail,
  buildAdminVisibilityEmail,
  buildOwnerApprovalEmail,
  buildOwnerBoostOverCapRefundEmail,
  buildOwnerBoostWaitlistSpotOpenEmail,
  buildOwnerChangesRequestedEmail,
  buildOwnerListingRejectedEmail,
  buildOwnerReviewOrderConfirmationEmail,
  type ApprovalEmailContent,
} from './directory-console-email'
import type { ReviewOffer } from './directory-review-offer'
import { ADD_LISTING_BOOST_PLANS } from './directory-add-listing'
import { PUBLISH_FEE_COPY, readPublishFeeTiersEnabledFromEnv } from './directory-publish-fee'
import {
  applyDirectoryEmailSubject,
  isDirectoryEmailLive,
  resolveConsoleNotificationRecipient,
  type DirectoryEmailEnv,
} from './directory-console-email-routing'
import { notifyAdminsListingSubmittedInApp, notifyOwnerInApp } from './directory-owner-notifications'

type ResendResult = { ok: boolean; status?: number; error?: string }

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

function siteOrigin(origin?: string): string {
  const trimmed = origin?.trim()
  if (trimmed && /^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, '')
  return 'https://nomad-magazine.com'
}

async function ownerInbox(ownerId: string): Promise<string | null> {
  try {
    const { data, error } = await serviceClient().auth.admin.getUserById(ownerId)
    if (error) {
      console.error('[directory-email] owner lookup failed', { code: error.code ?? error.name })
      return null
    }
    const email = data.user?.email?.trim()
    return email || null
  } catch (err) {
    console.error('[directory-email] owner lookup error', { message: err instanceof Error ? err.message : 'unknown' })
    return null
  }
}

async function sendResend(
  to: string,
  content: ApprovalEmailContent,
  options: { testMode: boolean },
): Promise<ResendResult> {
  const apiKey = optionalBinding('RESEND_API_KEY')
  const from = optionalBinding('DIRECTORY_FROM_EMAIL') ?? 'Valeria at Nomad Magazine <hey@nomad-magazine.com>'
  if (!apiKey) {
    console.error('[directory-email] send skipped: RESEND_API_KEY not configured')
    return { ok: false, error: 'missing_api_key' }
  }
  const subject = applyDirectoryEmailSubject(content.subject, options.testMode)
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html: content.html,
        text: content.text,
      }),
    })
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      console.error('[directory-email] resend failed', {
        status: response.status,
        testMode: options.testMode,
        detail: body.slice(0, 200),
      })
      return { ok: false, status: response.status, error: 'resend_error' }
    }
    console.info('[directory-email] resend sent', { status: response.status, testMode: options.testMode })
    return { ok: true, status: response.status }
  } catch (err) {
    console.error('[directory-email] resend network error', { message: err instanceof Error ? err.message : 'unknown' })
    return { ok: false, error: 'network_error' }
  }
}

function safeNotify(run: () => Promise<boolean>): Promise<boolean> {
  return run().catch((err) => {
    console.error('[directory-email] notify error', { message: err instanceof Error ? err.message : 'unknown' })
    return false
  })
}

async function deliverOwnerEmail(
  ownerId: string,
  content: ApprovalEmailContent,
): Promise<boolean> {
  const routing = emailEnv()
  let liveRecipient = ''
  if (isDirectoryEmailLive(routing.DIRECTORY_EMAIL_MODE)) {
    const ownerTo = await ownerInbox(ownerId)
    if (!ownerTo) return false
    liveRecipient = ownerTo
  }
  const { to, testMode } = resolveConsoleNotificationRecipient(routing, liveRecipient)
  const result = await sendResend(to, content, { testMode })
  return result.ok
}

export function notifyOwnerListingApproved(options: {
  ownerId: string
  title: string
  firstPublish: boolean
  /** Public directory id of the listing (legacy SmartSuite id or listing id), used to link straight to its card. */
  listingId?: string
  /** Managed listing uuid for in-console notification rows. */
  managedListingId?: string
  origin?: string
  /** Paid/active Boost already on this listing — skip the upsell line. */
  boostActive?: boolean
  reviewOffer?: ReviewOffer | null
  publishTier?: string | null
  /** When true and Test 5 is on, include Featured Profile upgrade in approval email. */
  offerFeaturedUpgrade?: boolean
}): Promise<boolean> {
  return safeNotify(async () => {
    await notifyOwnerInApp({
      userId: options.ownerId,
      listingId: options.managedListingId,
      type: options.firstPublish ? 'listing_published' : 'listing_edit_approved',
      listingTitle: options.title,
    })
    const base = siteOrigin(options.origin)
    const consoleUrl = `${base}/console/`
    const tiersOn = readPublishFeeTiersEnabledFromEnv(env as unknown as Record<string, string | undefined>)
    const tier = String(options.publishTier || '').trim()
    const offerFeatured =
      options.offerFeaturedUpgrade !== false &&
      tiersOn &&
      tier !== 'featured_profile' &&
      Boolean(options.managedListingId)
    const featuredProfileUpgradeUrl = offerFeatured
      ? `${base}/console/?upgrade=featured&listing_id=${encodeURIComponent(options.managedListingId!)}&utm_source=email&utm_medium=approval&utm_campaign=featured_profile&upgrade_source=email_approval`
      : undefined
    const content = buildOwnerApprovalEmail({
      title: options.title,
      firstPublish: options.firstPublish,
      boostActive: options.boostActive,
      reviewOffer: options.reviewOffer ?? null,
      reviewCtaUrl: options.reviewOffer
        ? `${base}/console/boost/?review_listing=${encodeURIComponent(options.managedListingId || '')}`
        : undefined,
      directoryUrl: options.listingId ? `${base}/nomad_directory/#listing-${encodeURIComponent(options.listingId)}` : `${base}/nomad_directory/`,
      consoleUrl,
      featuredProfileUpgradeLine: offerFeatured ? PUBLISH_FEE_COPY.emailUpgradeLine : undefined,
      featuredProfileUpgradeUrl,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}

export function notifyOwnerListingChangesRequested(options: {
  ownerId: string
  title: string
  feedback: string
  isLive?: boolean
  managedListingId?: string
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    await notifyOwnerInApp({
      userId: options.ownerId,
      listingId: options.managedListingId,
      type: 'changes_requested',
      listingTitle: options.title,
      reviewNotes: options.feedback,
    })
    const base = siteOrigin(options.origin)
    const content = buildOwnerChangesRequestedEmail({
      title: options.title,
      feedback: options.feedback,
      isLive: options.isLive,
      consoleUrl: `${base}/console/`,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}

export function notifyOwnerListingRejected(options: {
  ownerId: string
  title: string
  feedback: string
  boostRefunded?: boolean
  publishFeeRefunded?: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const content = buildOwnerListingRejectedEmail({
      title: options.title,
      feedback: options.feedback,
      boostRefunded: options.boostRefunded,
      publishFeeRefunded: options.publishFeeRefunded,
      consoleUrl: `${base}/console/`,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}

export function notifyAdminListingSubmitted(options: {
  title: string
  isNewListing: boolean
  origin?: string
  note?: string
  ownerId?: string
  managedListingId?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    if (options.ownerId) {
      await notifyOwnerInApp({
        userId: options.ownerId,
        listingId: options.managedListingId,
        type: 'listing_submitted',
        listingTitle: options.title,
      })
    }
    await notifyAdminsListingSubmittedInApp({
      listingId: options.managedListingId,
      listingTitle: options.title,
      isNewListing: options.isNewListing,
    })
    const routing = emailEnv()
    const adminLive =
      optionalBinding('DIRECTORY_ADMIN_NOTIFY_EMAIL') ?? 'hey@nomad-magazine.com'
    const { to, testMode } = resolveConsoleNotificationRecipient(routing, adminLive)
    const base = siteOrigin(options.origin)
    const content = buildAdminSubmissionEmail({
      title: options.title,
      submissionType: options.isNewListing ? 'New listing' : 'Listing edit',
      reviewQueueUrl: `${base}/console/admin/directory/`,
      note: options.note,
    })
    const result = await sendResend(to, content, { testMode })
    return result.ok
  })
}

export function notifyAdminListingVisibility(options: {
  title: string
  action: 'hide' | 'show'
  origin?: string
  ownerEmail?: string
  note?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const routing = emailEnv()
    const adminLive =
      optionalBinding('DIRECTORY_ADMIN_NOTIFY_EMAIL') ?? 'hey@nomad-magazine.com'
    const { to, testMode } = resolveConsoleNotificationRecipient(routing, adminLive)
    const base = siteOrigin(options.origin)
    const content = buildAdminVisibilityEmail({
      title: options.title,
      action: options.action,
      consoleUrl: `${base}/console/`,
      ownerEmail: options.ownerEmail,
      note: options.note,
    })
    const result = await sendResend(to, content, { testMode })
    return result.ok
  })
}

async function deliverAdminEmail(content: ApprovalEmailContent, origin?: string): Promise<boolean> {
  const routing = emailEnv()
  const adminLive = optionalBinding('DIRECTORY_ADMIN_NOTIFY_EMAIL') ?? 'hey@nomad-magazine.com'
  const { to, testMode } = resolveConsoleNotificationRecipient(routing, adminLive)
  void origin
  const result = await sendResend(to, content, { testMode })
  return result.ok
}

export function notifyOwnerBoostOverCapRefund(options: {
  ownerId: string
  title: string
  refunded: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const content = buildOwnerBoostOverCapRefundEmail({
      title: options.title,
      refunded: options.refunded,
      consoleUrl: `${base}/console/`,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}

export function notifyAdminBoostOverCapRefund(options: {
  title: string
  listingId: string
  refunded: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const content = buildAdminBoostOverCapRefundEmail({
      title: options.title,
      listingId: options.listingId,
      refunded: options.refunded,
      reviewQueueUrl: `${base}/console/admin/directory/`,
    })
    return deliverAdminEmail(content, options.origin)
  })
}

export function notifyAdminBoostWaitlist(options: {
  title: string
  ownerEmail: string
  preferredPlan: string
  note?: string
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const content = buildAdminBoostWaitlistEmail({
      title: options.title,
      ownerEmail: options.ownerEmail,
      preferredPlan: options.preferredPlan,
      note: options.note,
      reviewQueueUrl: `${base}/console/admin/directory/`,
    })
    return deliverAdminEmail(content, options.origin)
  })
}

export function notifyOwnerBoostWaitlistSpotOpen(options: {
  ownerId: string
  title: string
  preferredPlan: 'monthly' | 'yearly'
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const plan = ADD_LISTING_BOOST_PLANS[options.preferredPlan]
    const content = buildOwnerBoostWaitlistSpotOpenEmail({
      title: options.title,
      preferredPlan: `${plan.label} (${plan.price})`,
      boostUrl: `${base}/console/boost/`,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}

export function notifyAdminReviewOrderPaid(options: {
  title: string
  listingId: string
  offer: ReviewOffer
  amount: number
  ownerEmail: string
  featuredPending?: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
    const base = siteOrigin(options.origin)
    const content = buildAdminReviewOrderEmail({
      title: options.title,
      listingId: options.listingId,
      offer: options.offer,
      amountCents: options.amount,
      ownerEmail: options.ownerEmail,
      featuredPending: options.featuredPending,
      reviewQueueUrl: `${base}/console/admin/directory/`,
    })
    return deliverAdminEmail(content, options.origin)
  })
}

export function notifyOwnerReviewOrderPaid(options: {
  ownerId: string
  title: string
  offer: ReviewOffer
}): Promise<boolean> {
  return safeNotify(async () => {
    const content = buildOwnerReviewOrderConfirmationEmail({
      title: options.title,
      offer: options.offer,
    })
    return deliverOwnerEmail(options.ownerId, content)
  })
}