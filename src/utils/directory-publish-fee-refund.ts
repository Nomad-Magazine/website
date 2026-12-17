import type Stripe from 'stripe'
import {
  duplicatePublishFeeRefundIdempotencyKey,
  publishFeeRefundIdempotencyKey,
  publishFeeRejectRefundPlan,
  type DirectoryPublishFeeOrder,
} from './directory-publish-fee'
import { flagPublishFeeOrderManualRefund, markPublishFeeOrderRefunded } from './directory-publish-fee-store'
import { isStripeAlreadyRefundedError } from './directory-review-guards'

export type PublishFeeRefundResult =
  | { ok: true; refunded: boolean; refundError?: string }
  | { ok: false; error: string; manualRefundNeeded?: boolean }

export type StripePublishFeeRefundClient = {
  refunds: {
    create: (
      params: { payment_intent?: string; charge?: string },
      options?: { idempotencyKey?: string },
    ) => Promise<unknown>
  }
}

/**
 * Full refund of a one-time publish-fee Checkout payment.
 * Never marks the order refunded unless Stripe confirms a refund (or already-refunded).
 * Missing payment_intent → flag for manual refund; do not flip status.
 */
export async function refundDirectoryPublishFeeOrder(
  stripe: StripePublishFeeRefundClient,
  order: Pick<DirectoryPublishFeeOrder, 'id' | 'payment_intent' | 'status'>,
): Promise<PublishFeeRefundResult> {
  if (order.status === 'refunded') return { ok: true, refunded: false }
  const plan = publishFeeRejectRefundPlan(order)
  if (plan === 'skip') return { ok: true, refunded: false }
  if (plan === 'manual_flag') {
    const note = 'Missing payment_intent; Stripe refund cannot run automatically.'
    try {
      await flagPublishFeeOrderManualRefund(order.id, note)
    } catch {
      /* best-effort flag */
    }
    return { ok: false, error: note, manualRefundNeeded: true }
  }
  const paymentIntent = order.payment_intent!.trim()

  const idempotencyKey = publishFeeRefundIdempotencyKey(order.id)
  let refunded = false
  try {
    await stripe.refunds.create({ payment_intent: paymentIntent }, { idempotencyKey })
    refunded = true
  } catch (error) {
    if (isStripeAlreadyRefundedError(error)) {
      refunded = true
    } else {
      const refundError = error instanceof Error ? error.message : 'Stripe refund failed.'
      try {
        await flagPublishFeeOrderManualRefund(order.id, refundError)
      } catch {
        /* best-effort */
      }
      return { ok: false, error: refundError, manualRefundNeeded: true }
    }
  }

  try {
    await markPublishFeeOrderRefunded(order.id)
  } catch {
    /* Stripe refund already happened — leave status for retry to reconcile. */
  }

  return { ok: true, refunded }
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
