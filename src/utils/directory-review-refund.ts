import type Stripe from 'stripe'
import type { DirectoryReviewOrder } from './directory-review-offer'
import { activateNextPendingReviewFeatured, markReviewOrderRefunded } from './directory-review-store'

export type ReviewRefundResult =
  | { ok: true; refunded: boolean; refundError?: string }
  | { ok: false; error: string }

type StripeReviewRefundClient = {
  refunds: {
    create: (params: { payment_intent?: string; charge?: string }) => Promise<unknown>
  }
}

/** Full refund of a one-time review Checkout payment (payment_intent). */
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

  let refunded = false
  let refundError: string | undefined
  try {
    await stripe.refunds.create({ payment_intent: paymentIntent })
    refunded = true
  } catch (error) {
    refundError = error instanceof Error ? error.message : 'Stripe refund failed.'
    return { ok: false, error: refundError }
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

export async function refundDirectoryReviewOrderWithStripe(
  stripe: Stripe,
  order: Pick<DirectoryReviewOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<ReviewRefundResult> {
  return refundDirectoryReviewOrder(stripe, order)
}
