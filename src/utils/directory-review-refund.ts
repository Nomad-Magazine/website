import type Stripe from 'stripe'
import type { DirectoryReviewOrder } from './directory-review-offer'
import {
  duplicateReviewRefundIdempotencyKey,
  isStripeAlreadyRefundedError,
  reviewRefundIdempotencyKey,
} from './directory-review-guards'
import { activateNextPendingReviewFeatured, markReviewOrderRefunded } from './directory-review-store'

export type ReviewRefundResult =
  | { ok: true; refunded: boolean; refundError?: string }
  | { ok: false; error: string }

export type StripeReviewRefundClient = {
  refunds: {
    create: (
      params: { payment_intent?: string; charge?: string },
      options?: { idempotencyKey?: string },
    ) => Promise<unknown>
  }
}

export {
  duplicateReviewRefundIdempotencyKey,
  isStripeAlreadyRefundedError,
  reviewRefundIdempotencyKey,
} from './directory-review-guards'

/**
 * Full refund of a one-time review Checkout payment (payment_intent).
 * Uses a stable idempotency key so retries after a successful Stripe refund mark the order refunded
 * instead of surfacing a false "refund failed".
 */
export async function refundDirectoryReviewOrder(
  stripe: StripeReviewRefundClient,
  order: Pick<DirectoryReviewOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<ReviewRefundResult> {
  if (order.status === 'refunded') return { ok: true, refunded: false }
  const paymentIntent = order.payment_intent?.trim()
  if (!paymentIntent) {
    try {
      await markReviewOrderRefunded(order.id)
    } catch {
      /* best-effort */
    }
    return { ok: true, refunded: false, refundError: 'Missing payment_intent; marked refunded in DB.' }
  }

  const idempotencyKey = reviewRefundIdempotencyKey(order.id)
  let refunded = false
  let refundError: string | undefined
  try {
    await stripe.refunds.create({ payment_intent: paymentIntent }, { idempotencyKey })
    refunded = true
  } catch (error) {
    if (isStripeAlreadyRefundedError(error)) {
      refunded = true
    } else {
      refundError = error instanceof Error ? error.message : 'Stripe refund failed.'
      return { ok: false, error: refundError }
    }
  }

  try {
    await markReviewOrderRefunded(order.id)
  } catch {
    /* Stripe refund already happened. */
  }

  try {
    await activateNextPendingReviewFeatured()
  } catch {
    /* Activation is best-effort after a slot frees. */
  }

  return { ok: true, refunded, refundError }
}

/** Refund a duplicate Checkout payment when a listing already has an active review order. */
export async function refundDuplicateReviewPayment(
  stripe: StripeReviewRefundClient,
  options: { paymentIntent: string; sessionId: string },
): Promise<ReviewRefundResult> {
  const paymentIntent = options.paymentIntent.trim()
  if (!paymentIntent) return { ok: false, error: 'Missing payment_intent.' }
  try {
    await stripe.refunds.create(
      { payment_intent: paymentIntent },
      { idempotencyKey: duplicateReviewRefundIdempotencyKey(options.sessionId) },
    )
    return { ok: true, refunded: true }
  } catch (error) {
    if (isStripeAlreadyRefundedError(error)) return { ok: true, refunded: true }
    return { ok: false, error: error instanceof Error ? error.message : 'Stripe refund failed.' }
  }
}

export async function refundDirectoryReviewOrderWithStripe(
  stripe: Stripe,
  order: Pick<DirectoryReviewOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<ReviewRefundResult> {
  return refundDirectoryReviewOrder(stripe, order)
}
