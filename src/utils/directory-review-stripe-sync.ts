import type Stripe from 'stripe'
import {
  amountCentsForReviewOffer,
  isDirectoryReviewMetadata,
  resolveReviewBundleFeaturedState,
  reviewOfferFromMetadata,
  type ReviewOffer,
} from './directory-review-offer'
import {
  findReviewOrderBySessionId,
  insertReviewOrder,
  sponsoredSalesSpotAvailable,
} from './directory-review-store'
import { refundDuplicateReviewPayment } from './directory-review-refund'
import { isActiveReviewOrderUniqueViolation } from './directory-review-guards'
import {
  notifyAdminReviewOrderPaid,
  notifyOwnerReviewOrderPaid,
} from './directory-console-notify'
import { serviceClient } from './directory-vote-cast'

export { isActiveReviewOrderUniqueViolation } from './directory-review-guards'

function paymentIntentId(session: Stripe.Checkout.Session): string | null {
  const pi = session.payment_intent
  if (typeof pi === 'string' && pi) return pi
  if (pi && typeof pi === 'object' && 'id' in pi && typeof pi.id === 'string') return pi.id
  return null
}

async function listingApproved(listingId: string): Promise<boolean> {
  const { data } = await serviceClient()
    .from('directory_managed_listings')
    .select('status, published')
    .eq('id', listingId)
    .maybeSingle()
  return Boolean(data && data.status === 'approved' && data.published != null)
}

async function listingTitle(listingId: string): Promise<string> {
  try {
    const { data } = await serviceClient()
      .from('directory_managed_listings')
      .select('draft')
      .eq('id', listingId)
      .maybeSingle()
    const draft = data?.draft as { title?: string } | null
    return String(draft?.title || '').trim() || 'Your listing'
  } catch {
    return 'Your listing'
  }
}

/**
 * Idempotent handler for one-time review Checkout (mode=payment).
 * Only activates on payment_status=paid. Returns true when the session was a directory review purchase.
 * Duplicate paid sessions for a listing with an active order are refunded once (no throw).
 */
export async function syncDirectoryReviewCheckout(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  if (session.mode !== 'payment' || !isDirectoryReviewMetadata(session.metadata)) return false

  const listingId = session.metadata?.listing_id?.trim()
  const userId = session.metadata?.user_id?.trim()
  const offer = reviewOfferFromMetadata(session.metadata) as ReviewOffer | null
  if (!listingId || !userId || !offer) {
    throw new Error('Directory review checkout session missing required metadata')
  }

  const existing = await findReviewOrderBySessionId(session.id)
  if (existing) return true

  if (session.payment_status !== 'paid') {
    console.info('[directory-review] skipping checkout session until paid', {
      sessionId: session.id,
      payment_status: session.payment_status,
    })
    return true
  }

  const ownerEmail =
    session.customer_email ||
    session.customer_details?.email ||
    session.metadata?.owner_email ||
    ''

  let status: 'paid' | 'awaiting_approval' | 'awaiting_spot' = 'paid'
  let featuredUntil: string | null = null
  let pendingMention = false

  if (offer === 'review_bundle') {
    const spotAvailable = await sponsoredSalesSpotAvailable(listingId)
    const approved = await listingApproved(listingId)
    const resolved = resolveReviewBundleFeaturedState({
      listingApproved: approved,
      spotAvailable,
    })
    status = resolved.status
    featuredUntil = resolved.featured_until
    pendingMention = resolved.pendingMention
  }

  const amount =
    typeof session.amount_total === 'number' && session.amount_total > 0
      ? session.amount_total
      : amountCentsForReviewOffer(offer)

  const paymentIntent = paymentIntentId(session)

  try {
    await insertReviewOrder({
      listingId,
      userId,
      offer,
      stripeSessionId: session.id,
      paymentIntent,
      amount,
      currency: session.currency || 'eur',
      status,
      featuredUntil,
    })
  } catch (error) {
    if (isActiveReviewOrderUniqueViolation(error)) {
      console.warn('[directory-review] listing already has an active review order; refunding duplicate payment', {
        sessionId: session.id,
        listingId,
      })
      if (paymentIntent) {
        const refund = await refundDuplicateReviewPayment(stripe, {
          paymentIntent,
          sessionId: session.id,
        })
        if (!refund.ok) {
          console.error('[directory-review] duplicate payment refund failed', refund.error)
        }
      }
      return true
    }
    // Concurrent webhook for the same session — treat as idempotent success.
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (code === '23505' && /stripe_session_id/i.test(message)) {
      return true
    }
    throw error
  }

  const title = await listingTitle(listingId)
  await notifyAdminReviewOrderPaid({
    title,
    listingId,
    offer,
    amount,
    ownerEmail: String(ownerEmail || ''),
    featuredPending: pendingMention,
  })
  await notifyOwnerReviewOrderPaid({
    ownerId: userId,
    title,
    offer,
  })

  return true
}
