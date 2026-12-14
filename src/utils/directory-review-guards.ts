/** Pure helpers for review-page checkout / refund / webhook (no Cloudflare imports). */

export function reviewRefundIdempotencyKey(orderId: string): string {
  return `review-refund-${orderId}`
}

export function duplicateReviewRefundIdempotencyKey(sessionId: string): string {
  return `review-refund-dup-${sessionId}`
}

/** Stripe already refunded this payment — treat as success on retry. */
export function isStripeAlreadyRefundedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  const code =
    error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
  return (
    code === 'charge_already_refunded' ||
    /already (been )?refunded|charge_already_refunded/i.test(message)
  )
}

/** Unique partial index `directory_review_orders_one_active_per_listing` conflict. */
export function isActiveReviewOrderUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error ? String((error as { code?: string }).code || '') : ''
  const message = 'message' in error ? String((error as { message?: string }).message || '') : ''
  const details = 'details' in error ? String((error as { details?: string }).details || '') : ''
  const blob = `${message} ${details}`
  if (code !== '23505') return false
  // Only the "one active order per listing" index — not stripe_session_id uniqueness (idempotent retry).
  return /directory_review_orders_one_active_per_listing/i.test(blob)
}
