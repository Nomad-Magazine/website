import type Stripe from 'stripe'
import type { DirectorySponsorship } from './directory-sponsorship'
import { serviceClient } from './directory-vote-cast'

export type RefundCancelResult =
  | { ok: true; refunded: boolean; canceled: boolean; subscriptionId: string }
  | { ok: false; error: string; subscriptionId?: string }

type InvoiceLike = {
  payment_intent?: string | { id?: string } | null
  charge?: string | { id?: string } | null
}

function paymentIntentIdFromInvoice(invoice: InvoiceLike): string | null {
  if (typeof invoice.payment_intent === 'string') return invoice.payment_intent
  if (invoice.payment_intent && typeof invoice.payment_intent === 'object' && invoice.payment_intent.id) {
    return invoice.payment_intent.id
  }
  return null
}

function chargeIdFromInvoice(invoice: InvoiceLike): string | null {
  if (typeof invoice.charge === 'string') return invoice.charge
  if (invoice.charge && typeof invoice.charge === 'object' && invoice.charge.id) return invoice.charge.id
  return null
}

/**
 * Cancel a directory Boost subscription and refund the latest paid invoice when possible.
 * Used when an admin rejects a new (not-yet-live) listing that already paid for Boost.
 */
export async function refundAndCancelDirectorySponsorship(
  stripe: Stripe,
  sponsorship: Pick<DirectorySponsorship, 'stripe_subscription_id' | 'listing_id' | 'status' | 'current_period_end'>,
): Promise<RefundCancelResult> {
  const subscriptionId = sponsorship.stripe_subscription_id
  if (!subscriptionId) return { ok: false, error: 'Missing Stripe subscription id.' }

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['latest_invoice.payment_intent'],
    })

    let refunded = false
    const latest = subscription.latest_invoice
    if (latest && typeof latest !== 'string') {
      const invoice = latest as unknown as InvoiceLike
      const paymentIntent = paymentIntentIdFromInvoice(invoice)
      const chargeId = chargeIdFromInvoice(invoice)
      if (paymentIntent) {
        await stripe.refunds.create({ payment_intent: paymentIntent })
        refunded = true
      } else if (chargeId) {
        await stripe.refunds.create({ charge: chargeId })
        refunded = true
      }
    }

    let canceled = false
    if (subscription.status !== 'canceled') {
      await stripe.subscriptions.cancel(subscriptionId)
      canceled = true
    }

    await serviceClient()
      .from('directory_sponsorships')
      .update({
        status: 'canceled',
        updated_at: new Date().toISOString(),
      })
      .eq('listing_id', sponsorship.listing_id)
      .eq('stripe_subscription_id', subscriptionId)

    return { ok: true, refunded, canceled, subscriptionId }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Stripe refund/cancel failed.',
      subscriptionId,
    }
  }
}
