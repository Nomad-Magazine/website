import type Stripe from 'stripe'
import {
  duplicateVerifiedRefundIdempotencyKey,
  isActiveVerifiedUniqueViolation,
  isDirectoryVerifiedMetadata,
  verifiedAmountCents,
  verifiedUntilFromPaidAt,
} from './directory-verified-offer'
import {
  findActiveVerifiedOrderForListing,
  findVerifiedOrderBySessionId,
  insertVerifiedOrder,
  markVerifiedOrderRefunded,
  prepareListingForVerifiedRepurchase,
} from './directory-verified-store'
import { isStripeAlreadyRefundedError } from './directory-review-guards'

function paymentIntentId(session: Stripe.Checkout.Session): string | null {
  const pi = session.payment_intent
  if (typeof pi === 'string' && pi) return pi
  if (pi && typeof pi === 'object' && 'id' in pi && typeof pi.id === 'string') return pi.id
  return null
}

async function refundDuplicateVerifiedPayment(
  stripe: Stripe,
  options: { paymentIntent: string; sessionId: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await stripe.refunds.create(
      { payment_intent: options.paymentIntent },
      { idempotencyKey: duplicateVerifiedRefundIdempotencyKey(options.sessionId) },
    )
    return { ok: true }
  } catch (error) {
    // Webhook retries: Stripe may already have refunded on the first attempt.
    if (isStripeAlreadyRefundedError(error)) return { ok: true }
    return { ok: false, error: error instanceof Error ? error.message : String(error ?? 'refund failed') }
  }
}

async function refundDuplicateOrThrow(
  stripe: Stripe,
  options: { paymentIntent: string | null; sessionId: string; listingId: string },
): Promise<void> {
  console.warn('[directory-verified] listing already has active Verified; refunding duplicate', {
    sessionId: options.sessionId,
    listingId: options.listingId,
  })
  if (!options.paymentIntent) {
    throw new Error('Duplicate verified payment missing payment_intent; cannot refund')
  }
  const refund = await refundDuplicateVerifiedPayment(stripe, {
    paymentIntent: options.paymentIntent,
    sessionId: options.sessionId,
  })
  if (!refund.ok) {
    throw new Error(`Duplicate verified refund failed: ${refund.error}`)
  }
}

/**
 * Idempotent handler for one-time Verified 2027 Checkout (mode=payment).
 * Throws on failure so the webhook returns non-2xx and Stripe retries.
 */
export async function syncDirectoryVerifiedCheckout(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  if (session.mode !== 'payment' || !isDirectoryVerifiedMetadata(session.metadata)) return false

  const listingId = session.metadata?.listing_id?.trim()
  const userId = session.metadata?.user_id?.trim()
  if (!listingId || !userId) {
    throw new Error('Directory verified checkout session missing required metadata')
  }

  const existing = await findVerifiedOrderBySessionId(session.id)
  if (existing) return true

  if (session.payment_status !== 'paid') {
    console.info('[directory-verified] skipping checkout session until paid', {
      sessionId: session.id,
      payment_status: session.payment_status,
    })
    return true
  }

  const amount =
    typeof session.amount_total === 'number' && session.amount_total > 0
      ? session.amount_total
      : verifiedAmountCents()
  const paymentIntent = paymentIntentId(session)
  const verifiedUntil = verifiedUntilFromPaidAt(
    session.created ? new Date(session.created * 1000) : new Date(),
  ).toISOString()

  // Lapse expired paid rows before insert so a stale unique index hit never triggers a false duplicate refund.
  const prepared = await prepareListingForVerifiedRepurchase(listingId)
  if (prepared.hasActive) {
    await refundDuplicateOrThrow(stripe, { paymentIntent, sessionId: session.id, listingId })
    return true
  }

  try {
    await insertVerifiedOrder({
      listingId,
      userId,
      stripeSessionId: session.id,
      paymentIntent,
      amount,
      currency: session.currency || 'eur',
      verifiedUntil,
      status: 'paid',
    })
  } catch (error) {
    if (isActiveVerifiedUniqueViolation(error)) {
      await refundDuplicateOrThrow(stripe, { paymentIntent, sessionId: session.id, listingId })
      // Leave the existing active order alone; do not insert a refunded row for the duplicate session.
      return true
    }
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (code === '23505' && /stripe_session_id/i.test(message)) {
      return true
    }
    throw error
  }

  // Sanity: active order must exist after insert.
  const active = await findActiveVerifiedOrderForListing(listingId)
  if (!active) {
    throw new Error(`Verified sync incomplete: no active order for listing ${listingId}`)
  }

  return true
}

export { markVerifiedOrderRefunded }
