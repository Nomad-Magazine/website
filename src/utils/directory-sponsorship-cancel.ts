import Stripe from 'stripe'
import { isSponsorshipActive, type DirectorySponsorship } from './directory-sponsorship'

/**
 * When an owner hides a Boosted listing, schedule the Stripe subscription to end
 * at period end. Failures are logged and non-fatal so hide still succeeds.
 */
export async function cancelBoostSubscriptionAtPeriodEnd(options: {
  sponsorship: Pick<DirectorySponsorship, 'status' | 'current_period_end' | 'stripe_subscription_id'> | null | undefined
  stripeSecretKey: string | undefined
  listingId: string
}): Promise<{ attempted: boolean; canceled: boolean; notice?: string }> {
  const { sponsorship, stripeSecretKey, listingId } = options
  if (!sponsorship || !isSponsorshipActive(sponsorship)) {
    return { attempted: false, canceled: false }
  }
  if (!stripeSecretKey) {
    const notice = 'Featured subscription could not be canceled automatically (Stripe not configured).'
    console.warn('[DIRECTORY] hide listing: Stripe secret missing; skip cancel_at_period_end', listingId)
    return { attempted: true, canceled: false, notice }
  }
  try {
    const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
    await stripe.subscriptions.update(sponsorship.stripe_subscription_id, {
      cancel_at_period_end: true,
    })
    return { attempted: true, canceled: true }
  } catch (error) {
    const notice = 'Featured subscription could not be scheduled to cancel; manage it from Promote or billing.'
    console.warn('[DIRECTORY] hide listing: cancel_at_period_end failed', listingId, error)
    return { attempted: true, canceled: false, notice }
  }
}
