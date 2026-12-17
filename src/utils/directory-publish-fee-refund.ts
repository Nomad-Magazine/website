import type Stripe from 'stripe'
import type { DirectoryPublishFeeOrder } from './directory-publish-fee'
import { markPublishFeeOrderRefunded } from './directory-publish-fee-store'
import { isStripeAlreadyRefundedError } from './directory-review-guards'

export type PublishFeeRefundResult =
  | { ok: true; refunded: boolean; refundError?: string }
  | { ok: false; error: string }

export type StripePublishFeeRefundClient = {
  refunds: {
    create: (
      params: { payment_intent?: string; charge?: string },
      options?: { idempotencyKey?: string },
    ) => Promise<unknown>
  }
}

export function publishFeeRefundIdempotencyKey(orderId: string): string {
  return `directory-publish-fee-refund:${orderId}`
}

export function duplicatePublishFeeRefundIdempotencyKey(sessionId: string): string {
  return `directory-publish-fee-dup-refund:${sessionId}`
}

/**
 * Full refund of a one-time publish-fee Checkout payment.
 * Uses a stable idempotency key so retries after a successful Stripe refund mark the order refunded.
 */
export async function refundDirectoryPublishFeeOrder(
  stripe: StripePublishFeeRefundClient,
  order: Pick<DirectoryPublishFeeOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<PublishFeeRefundResult> {
  if (order.status === 'refunded') return { ok: true, refunded: false }
  const paymentIntent = order.payment_intent?.trim()
  if (!paymentIntent) {
    try {
      await markPublishFeeOrderRefunded(order.id)
    } catch {
      /* best-effort */
    }
    return { ok: true, refunded: false, refundError: 'Missing payment_intent; marked refunded in DB.' }
  }

  const idempotencyKey = publishFeeRefundIdempotencyKey(order.id)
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
    await markPublishFeeOrderRefunded(order.id)
  } catch {
    /* Stripe refund already happened. */
  }

  return { ok: true, refunded, refundError }
}

export async function refundDuplicatePublishFeePayment(
  stripe: StripePublishFeeRefundClient,
  options: { paymentIntent: string; sessionId: string },
): Promise<PublishFeeRefundResult> {
  const paymentIntent = options.paymentIntent.trim()
  if (!paymentIntent) return { ok: false, error: 'Missing payment_intent.' }
  try {
    await stripe.refunds.create(
      { payment_intent: paymentIntent },
      { idempotencyKey: duplicatePublishFeeRefundIdempotencyKey(options.sessionId) },
    )
    return { ok: true, refunded: true }
  } catch (error) {
    if (isStripeAlreadyRefundedError(error)) return { ok: true, refunded: true }
    return { ok: false, error: error instanceof Error ? error.message : 'Stripe refund failed.' }
  }
}

export async function refundDirectoryPublishFeeOrderWithStripe(
  stripe: Stripe,
  order: Pick<DirectoryPublishFeeOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<PublishFeeRefundResult> {
  return refundDirectoryPublishFeeOrder(stripe, order)
}
