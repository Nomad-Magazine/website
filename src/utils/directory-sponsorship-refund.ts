import type Stripe from 'stripe'
import type { DirectorySponsorship } from './directory-sponsorship'
import { serviceClient } from './directory-vote-cast'
import { cancelThenMaybeRefund, type RefundCancelResult } from './directory-sponsorship-refund-core'

export type { RefundCancelResult, RefundTarget, StripeCancelRefundClient } from './directory-sponsorship-refund-core'
export { cancelThenMaybeRefund, resolveRefundTarget } from './directory-sponsorship-refund-core'

export async function refundAndCancelDirectorySponsorship(
  stripe: Stripe,
  sponsorship: Pick<DirectorySponsorship, 'stripe_subscription_id' | 'listing_id' | 'status' | 'current_period_end'>,
): Promise<RefundCancelResult> {
  const subscriptionId = sponsorship.stripe_subscription_id
  if (!subscriptionId) return { ok: false, error: 'Missing Stripe subscription id.' }

  const result = await cancelThenMaybeRefund(stripe, subscriptionId)
  if (!result.ok) return result

  try {
    await serviceClient()
      .from('directory_sponsorships')
      .update({
        status: 'canceled',
        updated_at: new Date().toISOString(),
      })
      .eq('listing_id', sponsorship.listing_id)
      .eq('stripe_subscription_id', subscriptionId)
  } catch {
    /* DB update is best-effort; Stripe cancel already happened. */
  }

  return result
}
