import { ADD_LISTING_BOOST_PLANS } from './directory-add-listing'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'
import { REVIEW_OFFER_COPY, type ReviewOffer } from './directory-review-offer'
import { featuredBadgeApprovalEmailLine } from './directory-featured-badge'

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const BOOST_URL = 'https://nomad-magazine.com/console/boost/'

export type ApprovalEmailContent = { subject: string; html: string; text: string }
export type ChangesRequestedEmailContent = ApprovalEmailContent
export type AdminSubmissionEmailContent = ApprovalEmailContent

function reviewOfferEmailBlock(options: {
  offer: ReviewOffer
  ctaUrl: string
}): { html: string; text: string } {
  const priceLine = options.offer === 'review_bundle' ? REVIEW_OFFER_COPY.bundleLine : REVIEW_OFFER_COPY.pageLine
  const benefits: string[] = [...REVIEW_OFFER_COPY.benefits]
  if (options.offer === 'review_bundle') benefits.push(REVIEW_OFFER_COPY.bundleBenefit)
  const benefitHtml = benefits.map((line) => `<li>${escapeHtml(line)}</li>`).join('')
  const benefitText = benefits.map((line) => `- ${line}`).join('\n')
  const html = `<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
<p><strong>${escapeHtml(REVIEW_OFFER_COPY.heading)}</strong></p>
<p>${escapeHtml(priceLine)}</p>
<ul>${benefitHtml}</ul>
<p style="font-size:12px;color:#6b7280;">${escapeHtml(REVIEW_OFFER_COPY.finePrint)}</p>
<p><a href="${escapeHtml(options.ctaUrl)}" style="display:inline-block;background:#facc15;color:#000;font-weight:600;text-decoration:none;padding:10px 16px;border-radius:8px;">${escapeHtml(REVIEW_OFFER_COPY.button)}</a></p>`
  const text = `
${REVIEW_OFFER_COPY.heading}
${priceLine}
${benefitText}
${REVIEW_OFFER_COPY.finePrint}
${REVIEW_OFFER_COPY.button}: ${options.ctaUrl}
`
  return { html, text }
}

export function buildOwnerApprovalEmail(options: {
  title: string
  firstPublish: boolean
  directoryUrl: string
  consoleUrl: string
  /** When the listing already has a paid/active Boost sponsorship. */
  boostActive?: boolean
  /** One-time review page upsell (hidden when already purchased). */
  reviewOffer?: ReviewOffer | null
  reviewCtaUrl?: string
  /**
   * Conversion Test 5: free listing without Featured Profile — short upgrade line.
   * Link should include utm/source for GA4 (`upgrade_source=email_approval`).
   */
  featuredProfileUpgradeUrl?: string | null
  featuredProfileUpgradeLine?: string | null
}): ApprovalEmailContent {
  const title = options.title.trim() || 'Your listing'
  const safeTitle = escapeHtml(title)
  const subject = options.firstPublish
    ? `${title} is now live in the Nomad Directory`
    : `${title} is updated in the Nomad Directory`
  const opener = options.firstPublish
    ? `${title} is now live in the Nomad Directory.`
    : `${title} is updated in the Nomad Directory.`
  const monthlyPrice = ADD_LISTING_BOOST_PLANS.monthly.priceMain
  const yearlyPrice = ADD_LISTING_BOOST_PLANS.yearly.price.replace(/\s+/g, '')
  const boostHtml = options.boostActive
    ? `<p>Your Spotlight spot is now active: ${safeTitle} is one of the ${SPOTLIGHT_MAX_SPONSORED} Sponsored listings on the homepage directory section and at the front of the Nomad Directory.</p>`
    : `<p>Want more nomads to notice ${safeTitle}? Spotlight puts your project in one of ${SPOTLIGHT_MAX_SPONSORED} spots at the front of our homepage directory section and the Nomad Directory, with a direct link to your site. ${monthlyPrice}/month, or ${yearlyPrice} with 2 months free. <a href="${BOOST_URL}">Claim a Spotlight spot</a>.</p>`
  const boostText = options.boostActive
    ? `Your Spotlight spot is now active: ${title} is one of the ${SPOTLIGHT_MAX_SPONSORED} Sponsored listings on the homepage directory section and at the front of the Nomad Directory.`
    : `Want more nomads to notice ${title}? Spotlight puts your project in one of ${SPOTLIGHT_MAX_SPONSORED} spots at the front of our homepage directory section and the Nomad Directory, with a direct link to your site. ${monthlyPrice}/month, or ${yearlyPrice} with 2 months free. Claim a Spotlight spot: ${BOOST_URL}`
  const review =
    options.reviewOffer && options.reviewCtaUrl
      ? reviewOfferEmailBlock({ offer: options.reviewOffer, ctaUrl: options.reviewCtaUrl })
      : { html: '', text: '' }
  const upgradeUrl = String(options.featuredProfileUpgradeUrl || '').trim()
  const upgradeLine = String(options.featuredProfileUpgradeLine || '').trim()
  const upgradeHtml =
    upgradeUrl && upgradeLine
      ? `<p>${escapeHtml(upgradeLine)} <a href="${escapeHtml(upgradeUrl)}">${escapeHtml(upgradeUrl)}</a></p>\n`
      : ''
  const upgradeText = upgradeUrl && upgradeLine ? `\n${upgradeLine}\n${upgradeUrl}\n` : ''
  const featuredBadge = options.firstPublish ? featuredBadgeApprovalEmailLine() : { html: '', text: '' }
  const html = `<p>${escapeHtml(opener)}</p>
<p>View the directory: <a href="${escapeHtml(options.directoryUrl)}">${escapeHtml(options.directoryUrl)}</a><br />
Manage your listing: <a href="${escapeHtml(options.consoleUrl)}">${escapeHtml(options.consoleUrl)}</a></p>
${upgradeHtml}${featuredBadge.html}
${boostHtml}
${review.html}
<p>— Valeria</p>`
  const text = `${opener}

View the directory: ${options.directoryUrl}
Manage your listing: ${options.consoleUrl}
${upgradeText}${featuredBadge.text ? `\n${featuredBadge.text}\n` : ''}
${boostText}
${review.text}
— Valeria`
  return { subject, html, text }
}

export function buildOwnerChangesRequestedEmail(options: {
  title: string
  feedback: string
  consoleUrl: string
  /** True when the listing is already published: the owner's current version stays live. */
  isLive?: boolean
}): ChangesRequestedEmailContent {
  const title = options.title.trim() || 'Your listing'
  const subject = `Changes requested for ${title} in the Nomad Directory`
  const feedback = options.feedback.trim() || 'Please review the feedback in the console and resubmit when ready.'
  const needs = options.isLive ? 'before your update goes live' : 'before it can go live'
  const html = `<p>We reviewed ${escapeHtml(title)} and need a few changes ${needs}.</p>
<p><strong>Reviewer notes</strong></p>
<p>${escapeHtml(feedback).replace(/\n/g, '<br />')}</p>
<p>Edit and resubmit: <a href="${escapeHtml(options.consoleUrl)}">${escapeHtml(options.consoleUrl)}</a></p>
<p>— Valeria</p>`
  const text = `We reviewed ${title} and need a few changes ${needs}.

Reviewer notes:
${feedback}

Edit and resubmit: ${options.consoleUrl}

— Valeria`
  return { subject, html, text }
}

export type RejectedEmailContent = { subject: string; html: string; text: string }

/** Explicit admin Reject (not Request changes). Mentions refunds only when they actually happened. */
export function buildOwnerListingRejectedEmail(options: {
  title: string
  feedback: string
  consoleUrl: string
  boostRefunded?: boolean
  /** True when the one-time €19 publish fee was Stripe-refunded on reject. */
  publishFeeRefunded?: boolean
}): RejectedEmailContent {
  const title = options.title.trim() || 'Your listing'
  const subject = `${title} was not approved for the Nomad Directory`
  const feedback = options.feedback.trim() || 'Please review the notes in the console if you want to submit again later.'
  const refundPartsHtml: string[] = []
  const refundPartsText: string[] = []
  if (options.publishFeeRefunded) {
    refundPartsHtml.push('<p>Your €19 publish fee was refunded in full.</p>')
    refundPartsText.push('Your €19 publish fee was refunded in full.')
  }
  if (options.boostRefunded) {
    refundPartsHtml.push(
      '<p>Your Featured payment was fully refunded. The Sponsored subscription has been canceled.</p>',
    )
    refundPartsText.push(
      'Your Featured payment was fully refunded. The Sponsored subscription has been canceled.',
    )
  }
  const refundHtml = refundPartsHtml.length ? `${refundPartsHtml.join('\n')}\n` : ''
  const refundText = refundPartsText.length ? `\n${refundPartsText.join('\n')}\n` : ''
  const html = `<p>We reviewed ${escapeHtml(title)} and cannot approve this submission.</p>
<p><strong>Reviewer notes</strong></p>
<p>${escapeHtml(feedback).replace(/\n/g, '<br />')}</p>
${refundHtml}<p>Console: <a href="${escapeHtml(options.consoleUrl)}">${escapeHtml(options.consoleUrl)}</a></p>
<p>— Valeria</p>`
  const text = `We reviewed ${title} and cannot approve this submission.

Reviewer notes:
${feedback}
${refundText}
Console: ${options.consoleUrl}

— Valeria`
  return { subject, html, text }
}

/** Owner email when a race put this Boost over the 4-spot sales cap — payment refunded. */
export function buildOwnerBoostOverCapRefundEmail(options: {
  title: string
  consoleUrl: string
  refunded: boolean
}): ApprovalEmailContent {
  const title = options.title.trim() || 'Your listing'
  const subject = `Your Featured payment was refunded — ${title}`
  const refundLine = options.refunded
    ? 'A full refund has been issued to your original payment method.'
    : 'We canceled the Featured subscription. If a charge appears, contact us for a full refund.'
  const html = `<p>The Sponsored spots filled up just before your payment for ${escapeHtml(title)} went through.</p>
<p>${escapeHtml(refundLine)}</p>
<p>Your listing still goes ahead as a free listing and will be reviewed as usual.</p>
<p>Manage your listing: <a href="${escapeHtml(options.consoleUrl)}">${escapeHtml(options.consoleUrl)}</a></p>
<p>— Valeria</p>`
  const text = `The Sponsored spots filled up just before your payment for ${title} went through.

${refundLine}

Your listing still goes ahead as a free listing and will be reviewed as usual.

Manage your listing: ${options.consoleUrl}

— Valeria`
  return { subject, html, text }
}

export function buildAdminBoostOverCapRefundEmail(options: {
  title: string
  listingId: string
  reviewQueueUrl: string
  refunded: boolean
}): AdminSubmissionEmailContent {
  const title = options.title.trim() || 'Untitled listing'
  const subject = `Featured over-cap refund: ${title}`
  const refundLine = options.refunded ? 'Full refund issued and subscription canceled.' : 'Subscription canceled; confirm refund in Stripe.'
  const html = `<p>A Featured payment for <strong>${escapeHtml(title)}</strong> landed after all ${SPOTLIGHT_MAX_SPONSORED} Sponsored spots were taken.</p>
<p>${escapeHtml(refundLine)}</p>
<p>Listing id: ${escapeHtml(options.listingId)}</p>
<p><a href="${escapeHtml(options.reviewQueueUrl)}">Open the review queue</a></p>`
  const text = `A Featured payment for ${title} landed after all ${SPOTLIGHT_MAX_SPONSORED} Sponsored spots were taken.

${refundLine}

Listing id: ${options.listingId}
Review queue: ${options.reviewQueueUrl}`
  return { subject, html, text }
}

export function buildAdminBoostWaitlistEmail(options: {
  title: string
  ownerEmail: string
  preferredPlan: string
  reviewQueueUrl: string
  note?: string
}): AdminSubmissionEmailContent {
  const title = options.title.trim() || 'Untitled listing'
  const subject = `Featured waitlist: ${title}`
  const note = options.note?.trim() || ''
  const html = `<p><strong>${escapeHtml(title)}</strong> submitted free while Sponsored spots are full.</p>
<p>Owner: ${escapeHtml(options.ownerEmail)} · Preferred plan: ${escapeHtml(options.preferredPlan)}</p>
${note ? `<p>${escapeHtml(note)}</p>\n` : ''}<p><a href="${escapeHtml(options.reviewQueueUrl)}">Open the review queue</a></p>`
  const text = `${title} submitted free while Sponsored spots are full.

Owner: ${options.ownerEmail}
Preferred plan: ${options.preferredPlan}
${note ? `\n${note}\n` : ''}
Review queue: ${options.reviewQueueUrl}`
  return { subject, html, text }
}

/** Owner email when a Sponsored spot opens after they joined the waitlist. */
export function buildOwnerBoostWaitlistSpotOpenEmail(options: {
  title: string
  preferredPlan: string
  boostUrl: string
}): ApprovalEmailContent {
  const title = options.title.trim() || 'Your listing'
  const subject = `A Sponsored spot opened — ${title}`
  const html = `<p>A Spotlight spot is open again in the Nomad Directory.</p>
<p>You asked us to email you about <strong>${escapeHtml(title)}</strong> (${escapeHtml(options.preferredPlan)}).</p>
<p>Claim a Spotlight spot: <a href="${escapeHtml(options.boostUrl)}">${escapeHtml(options.boostUrl)}</a></p>
<p>— Valeria</p>`
  const text = `A Spotlight spot is open again in the Nomad Directory.

You asked us to email you about ${title} (${options.preferredPlan}).

Claim a Spotlight spot: ${options.boostUrl}

— Valeria`
  return { subject, html, text }
}

export function buildAdminSubmissionEmail(options: {
  title: string
  submissionType: 'New listing' | 'Listing edit'
  reviewQueueUrl: string
  note?: string
}): AdminSubmissionEmailContent {
  const title = options.title.trim() || 'Untitled listing'
  const note = options.note?.trim() || ''
  const subject = `Directory review: ${title}`
  const html = `<p>A ${escapeHtml(options.submissionType.toLowerCase())} is waiting in the Nomad Directory console.</p>
<p><strong>${escapeHtml(title)}</strong> (${escapeHtml(options.submissionType)})</p>
${note ? `<p>${escapeHtml(note)}</p>\n` : ''}<p><a href="${escapeHtml(options.reviewQueueUrl)}">Open the review queue</a></p>`
  const text = `A ${options.submissionType.toLowerCase()} is waiting in the Nomad Directory console.

${title} (${options.submissionType})
${note ? `\n${note}\n` : ''}
Review queue: ${options.reviewQueueUrl}`
  return { subject, html, text }
}

export function buildAdminVisibilityEmail(options: {
  title: string
  action: 'hide' | 'show'
  consoleUrl: string
  ownerEmail?: string
  note?: string
}): ApprovalEmailContent {
  const title = options.title.trim() || 'Untitled listing'
  const safeTitle = escapeHtml(title)
  const hidden = options.action === 'hide'
  const subject = hidden
    ? `Directory listing hidden: ${title}`
    : `Directory listing shown again: ${title}`
  const verb = hidden ? 'hid' : 'showed again'
  const owner = options.ownerEmail?.trim()
  const note = options.note?.trim() || ''
  const html = `<p>An owner ${escapeHtml(verb)} <strong>${safeTitle}</strong> in the Nomad Directory.</p>
${owner ? `<p>Owner: ${escapeHtml(owner)}</p>\n` : ''}${note ? `<p>${escapeHtml(note)}</p>\n` : ''}<p><a href="${escapeHtml(options.consoleUrl)}">Open the owner console</a></p>`
  const text = `An owner ${verb} ${title} in the Nomad Directory.
${owner ? `\nOwner: ${owner}\n` : ''}${note ? `\n${note}\n` : ''}
Console: ${options.consoleUrl}`
  return { subject, html, text }
}

export function buildAdminReviewOrderEmail(options: {
  title: string
  listingId: string
  offer: ReviewOffer
  amountCents: number
  ownerEmail: string
  featuredPending?: boolean
  reviewQueueUrl: string
}): AdminSubmissionEmailContent {
  const title = options.title.trim() || 'Untitled listing'
  const offerLabel = options.offer === 'review_bundle' ? 'Review page + Featured month' : 'Review page'
  const amount = `€${(options.amountCents / 100).toFixed(0)}`
  const subject = `Review page order: ${title}`
  const pending = options.featuredPending
    ? `<p><strong>Featured month pending:</strong> all ${SPOTLIGHT_MAX_SPONSORED} Sponsored spots were taken at payment time. Activate automatically when a spot frees.</p>`
    : ''
  const pendingText = options.featuredPending
    ? `\nFeatured month pending: all ${SPOTLIGHT_MAX_SPONSORED} Sponsored spots were taken at payment time. Activate automatically when a spot frees.\n`
    : ''
  const html = `<p>A one-time review page order was paid.</p>
<p><strong>${escapeHtml(title)}</strong></p>
<p>Offer: ${escapeHtml(offerLabel)} · Amount: ${escapeHtml(amount)} · Owner: ${escapeHtml(options.ownerEmail || 'unknown')}</p>
<p>Listing id: ${escapeHtml(options.listingId)}</p>
${pending}<p><a href="${escapeHtml(options.reviewQueueUrl)}">Open the review queue</a></p>`
  const text = `A one-time review page order was paid.

${title}
Offer: ${offerLabel}
Amount: ${amount}
Owner: ${options.ownerEmail || 'unknown'}
Listing id: ${options.listingId}
${pendingText}
Review queue: ${options.reviewQueueUrl}`
  return { subject, html, text }
}

export function buildOwnerReviewOrderConfirmationEmail(options: {
  title: string
  offer: ReviewOffer
}): ApprovalEmailContent {
  const title = options.title.trim() || 'Your listing'
  const offerLabel = options.offer === 'review_bundle' ? 'review page + Featured month' : 'review page'
  const subject = `Thanks — we received your ${offerLabel} order`
  const html = `<p>Thank you for ordering a ${escapeHtml(offerLabel)} for ${escapeHtml(title)}.</p>
<p>We'll email you shortly to gather the details we need for your review page.</p>
<p>— Valeria</p>`
  const text = `Thank you for ordering a ${offerLabel} for ${title}.

We'll email you shortly to gather the details we need for your review page.

— Valeria`
  return { subject, html, text }
}

export function emailContentSanityCheck(
  content: { subject: string; html: string; text: string },
  options?: { boostActive?: boolean },
): void {
  const blob = `${content.subject}\n${content.html}\n${content.text}`
  if (/great news/i.test(blob)) throw new Error('Email copy must not include "Great news"')
  if (!/Valeria/.test(content.text)) throw new Error('Email must be signed as Valeria')
  if (/dofollow|pagerank|guaranteed ranking|guaranteed ai citation|indexed by google|\bcite\b/i.test(blob)) {
    throw new Error('Email must not promise rankings, PageRank, indexing, or AI citations')
  }
  if (options?.boostActive) {
    if (!/Your Spotlight spot is now active:/.test(content.text)) {
      throw new Error('Spotlight-active approval email must confirm Spotlight is active')
    }
  } else if (!content.text.includes(BOOST_URL)) {
    throw new Error('Approval email must include Promote URL')
  }
}
