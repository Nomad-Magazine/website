import type Stripe from 'stripe'
import {
  isDirectoryPublishFeeMetadata,
  publishFeeAmountCents,
} from './directory-publish-fee'
import {
  findPublishFeeOrderBySessionId,
  insertPublishFeeOrder,
  isActivePublishFeeUniqueViolation,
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
}> {
  try {
    const { data } = await serviceClient()
      .from('directory_managed_listings')
      .select('draft, boost_plan, owner_id, status, awaiting_publish_fee')
      .eq('id', listingId)
      .maybeSingle()
    const draft = data?.draft as { title?: string } | null
    return {
      title: String(draft?.title || '').trim() || 'Your listing',
      boostPlan: String(data?.boost_plan || 'free'),
      ownerId: String(data?.owner_id || ''),
      alreadyPending: data?.status === 'pending' && data?.awaiting_publish_fee === false,
    }
  } catch {
    return { title: 'Your listing', boostPlan: 'free', ownerId: '', alreadyPending: false }
  }
}

/**
 * Idempotent handler for one-time publish-fee Checkout (mode=payment).
 * Only activates on payment_status=paid. Moves the listing from draft → pending for admin review.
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
  if (existing) return true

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
      if (paymentIntent) {
        const refund = await refundDuplicatePublishFeePayment(stripe, {
          paymentIntent,
          sessionId: session.id,
        })
        if (!refund.ok) {
          console.error('[directory-publish-fee] duplicate payment refund failed', refund.error)
        }
      }
      return true
    }
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (code === '23505' && /stripe_session_id/i.test(message)) {
      return true
    }
    throw error
  }

  if (!meta.alreadyPending) {
    await markListingPublishFeePaid(listingId)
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
