import type Stripe from 'stripe'
import {
  isActivePublishFeeUniqueViolation,
  isDirectoryPublishFeeMetadata,
  listingPublishFeeTransitionOk,
  publishFeeAmountCents,
} from './directory-publish-fee'
import {
  findPublishFeeOrderBySessionId,
  flagDuplicatePublishFeeRefundFailure,
  insertPublishFeeOrder,
  markListingPublishFeePaid,
} from './directory-publish-fee-store'
import { refundDuplicatePublishFeePayment } from './directory-publish-fee-refund'
import { notifyAdminListingSubmitted } from './directory-console-notify'
import { addListingBoostNote } from './directory-add-listing'
import { serviceClient } from './directory-vote-cast'

function paymentIntentId(session: Stripe.Checkout.Session): string | null {
  const pi = session.payment_intent
  if (typeof pi === 'string' && pi) return pi
  if (pi && typeof pi === 'object' && 'id' in pi && typeof pi.id === 'string') return pi.id
  return null
}

async function listingMeta(listingId: string): Promise<{
  title: string
  boostPlan: string
  ownerId: string
  alreadyPending: boolean
  status: string
  awaiting: boolean
}> {
  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .select('draft, boost_plan, owner_id, status, awaiting_publish_fee')
    .eq('id', listingId)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error(`Publish fee listing ${listingId} not found`)
  const draft = data.draft as { title?: string } | null
  return {
    title: String(draft?.title || '').trim() || 'Your listing',
    boostPlan: String(data.boost_plan || 'free'),
    ownerId: String(data.owner_id || ''),
    alreadyPending: data.status === 'pending' && data.awaiting_publish_fee === false,
    status: String(data.status || ''),
    awaiting: Boolean(data.awaiting_publish_fee),
  }
}

/**
 * Idempotent handler for one-time publish-fee Checkout (mode=payment).
 * Throws on failure so the webhook returns non-2xx and Stripe retries.
 */
export async function syncDirectoryPublishFeeCheckout(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  if (session.mode !== 'payment' || !isDirectoryPublishFeeMetadata(session.metadata)) return false

  const listingId = session.metadata?.listing_id?.trim()
  const userId = session.metadata?.user_id?.trim()
  const category = String(session.metadata?.category || '').trim()
  if (!listingId || !userId) {
    throw new Error('Directory publish fee checkout session missing required metadata')
  }

  const existing = await findPublishFeeOrderBySessionId(session.id)
  if (existing) {
    // Idempotent success: ensure listing is pending even if a prior attempt recorded the order first.
    const meta = await listingMeta(listingId)
    if (!listingPublishFeeTransitionOk({ status: meta.status, awaiting_publish_fee: meta.awaiting })) {
      await markListingPublishFeePaid(listingId)
    }
    return true
  }

  if (session.payment_status !== 'paid') {
    console.info('[directory-publish-fee] skipping checkout session until paid', {
      sessionId: session.id,
      payment_status: session.payment_status,
    })
    return true
  }

  const amount =
    typeof session.amount_total === 'number' && session.amount_total > 0
      ? session.amount_total
      : publishFeeAmountCents()

  const paymentIntent = paymentIntentId(session)
  const meta = await listingMeta(listingId)

  try {
    await insertPublishFeeOrder({
      listingId,
      userId,
      stripeSessionId: session.id,
      paymentIntent,
      amount,
      currency: session.currency || 'eur',
      category: category || 'unknown',
      status: 'paid',
    })
  } catch (error) {
    if (isActivePublishFeeUniqueViolation(error)) {
      console.warn('[directory-publish-fee] listing already has a paid publish fee; refunding duplicate', {
        sessionId: session.id,
        listingId,
      })
      if (!paymentIntent) {
        await flagDuplicatePublishFeeRefundFailure({
          listingId,
          sessionId: session.id,
          paymentIntent: null,
          error: 'Missing payment_intent on duplicate session',
        })
        throw new Error('Duplicate publish fee payment missing payment_intent; cannot refund')
      }
      const refund = await refundDuplicatePublishFeePayment(stripe, {
        paymentIntent,
        sessionId: session.id,
      })
      if (!refund.ok) {
        await flagDuplicatePublishFeeRefundFailure({
          listingId,
          sessionId: session.id,
          paymentIntent,
          error: refund.error,
        })
        throw new Error(`Duplicate publish fee refund failed: ${refund.error}`)
      }
      // Ensure the original paid listing is pending.
      const after = await listingMeta(listingId)
      if (!listingPublishFeeTransitionOk({ status: after.status, awaiting_publish_fee: after.awaiting })) {
        await markListingPublishFeePaid(listingId)
      }
      return true
    }
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (code === '23505' && /stripe_session_id/i.test(message)) {
      const after = await listingMeta(listingId)
      if (!listingPublishFeeTransitionOk({ status: after.status, awaiting_publish_fee: after.awaiting })) {
        await markListingPublishFeePaid(listingId)
      }
      return true
    }
    throw error
  }

  if (!meta.alreadyPending) {
    await markListingPublishFeePaid(listingId)
  } else if (!listingPublishFeeTransitionOk({ status: meta.status, awaiting_publish_fee: meta.awaiting })) {
    await markListingPublishFeePaid(listingId)
  }

  const verified = await listingMeta(listingId)
  if (!listingPublishFeeTransitionOk({ status: verified.status, awaiting_publish_fee: verified.awaiting })) {
    throw new Error(`Publish fee sync incomplete: listing ${listingId} status=${verified.status}`)
  }

  const boostPlan = meta.boostPlan === 'monthly' || meta.boostPlan === 'yearly' ? meta.boostPlan : 'free'
  const note = `${addListingBoostNote(boostPlan)} Publish fee paid (€${(amount / 100).toFixed(0)}).`

  await notifyAdminListingSubmitted({
    title: meta.title,
    isNewListing: true,
    origin: session.metadata?.site_origin || 'https://nomad-magazine.com',
    note,
    ownerId: userId || meta.ownerId,
    managedListingId: listingId,
  })

  return true
}
