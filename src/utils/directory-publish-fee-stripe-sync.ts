import type Stripe from 'stripe'
import { env } from 'cloudflare:workers'
import {
  BASIC_PUBLISH_TIER,
  FEATURED_PROFILE_PRODUCT_TIER,
  isActivePublishFeeUniqueViolation,
  isDirectoryPublishFeeMetadata,
  isPublishTierId,
  listingAwaitingPublishFeePayment,
  listingPublishFeeTransitionOk,
  publishTiersAmountCents,
  publishTiersLabel,
  readPublishFeeTiersEnabledFromEnv,
  shouldMoveListingToPendingAfterPublishFee,
  type PublishTierId,
} from './directory-publish-fee'
import {
  findPublishFeeOrderBySessionId,
  flagDuplicatePublishFeeRefundFailure,
  insertPublishFeeOrder,
  markListingPublishFeePaid,
} from './directory-publish-fee-store'
import {
  ensureFeaturedProfileSeeded,
  promoteFeaturedProfileOnListingApproval,
  setListingPublishTier,
} from './directory-featured-profile-store'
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
  description: string
  category: string
  boostPlan: string
  ownerId: string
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
  const draft = data.draft as {
    title?: string
    description?: string
    category?: string
  } | null
  return {
    title: String(draft?.title || '').trim() || 'Your listing',
    description: String(draft?.description || '').trim(),
    category: String(draft?.category || '').trim(),
    boostPlan: String(data.boost_plan || 'free'),
    ownerId: String(data.owner_id || ''),
    status: String(data.status || ''),
    awaiting: Boolean(data.awaiting_publish_fee),
  }
}

function tierFromSession(session: Stripe.Checkout.Session): PublishTierId {
  const raw = String(session.metadata?.publish_tier || '').trim()
  if (isPublishTierId(raw)) return raw
  // Legacy €49 Featured sessions (before Test 5 rework to €19 add-on).
  const amount =
    typeof session.amount_total === 'number' && session.amount_total > 0
      ? session.amount_total
      : 0
  if (amount >= 4900) return FEATURED_PROFILE_PRODUCT_TIER
  return BASIC_PUBLISH_TIER
}

/** Only writes new tier columns / seeds Featured when Test 5 is on (config or env). */
function publishTiersFeatureOn(): boolean {
  return readPublishFeeTiersEnabledFromEnv(env as unknown as Record<string, string | undefined>)
}

async function unlockPublishTier(listingId: string, tier: PublishTierId, meta: Awaited<ReturnType<typeof listingMeta>>) {
  if (!publishTiersFeatureOn()) return
  await setListingPublishTier(listingId, tier)
  if (tier === FEATURED_PROFILE_PRODUCT_TIER) {
    await ensureFeaturedProfileSeeded({
      listingId,
      ownerId: meta.ownerId,
      listing: {
        title: meta.title,
        description: meta.description,
        category: meta.category,
      },
    })
    // Upgrade path: listing already approved → publish the seeded profile immediately.
    if (meta.status === 'approved') {
      await promoteFeaturedProfileOnListingApproval(listingId)
    }
  }
}

/**
 * Only transition draft+awaiting → pending. Never reopen approved/rejected/pending.
 * Returns whether a transition happened.
 */
async function transitionAwaitingDraftIfNeeded(listingId: string): Promise<boolean> {
  const meta = await listingMeta(listingId)
  if (listingPublishFeeTransitionOk({ status: meta.status, awaiting_publish_fee: meta.awaiting })) {
    return false
  }
  if (!shouldMoveListingToPendingAfterPublishFee({ status: meta.status, awaiting_publish_fee: meta.awaiting })) {
    return false
  }
  return markListingPublishFeePaid(listingId)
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

  const tier = tierFromSession(session)

  const existing = await findPublishFeeOrderBySessionId(session.id)
  if (existing) {
    // Already processed: never restore publish_tier after a refund or rejection.
    if (existing.status !== 'paid') {
      return true
    }
    // Idempotent: finish a stuck draft if still awaiting; never undo admin approve/reject.
    const meta = await listingMeta(listingId)
    if (meta.status === 'rejected') {
      return true
    }
    await unlockPublishTier(listingId, isPublishTierId(existing.tier) ? existing.tier : tier, meta)
    const moved = await transitionAwaitingDraftIfNeeded(listingId)
    if (moved) {
      /* already transitioned */
    } else {
      if (listingAwaitingPublishFeePayment({ status: meta.status, awaiting_publish_fee: meta.awaiting })) {
        throw new Error(`Publish fee sync incomplete: listing ${listingId} still awaiting after retry`)
      }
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
      : publishTiersAmountCents(tier)

  // Reject underpayment vs server-side tier price (never unlock featured on a €19 charge).
  const expectedMin = publishTiersAmountCents(tier)
  if (amount < expectedMin) {
    throw new Error(
      `Publish fee amount ${amount} below expected ${expectedMin} for tier ${tier} (session ${session.id})`,
    )
  }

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
      // Omit tier until Test 5 is on (column may not exist pre-migration).
      ...(publishTiersFeatureOn() ? { tier } : {}),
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
      await transitionAwaitingDraftIfNeeded(listingId)
      return true
    }
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (code === '23505' && /stripe_session_id/i.test(message)) {
      await unlockPublishTier(listingId, tier, meta)
      await transitionAwaitingDraftIfNeeded(listingId)
      return true
    }
    throw error
  }

  await unlockPublishTier(listingId, tier, meta)

  const moved = await transitionAwaitingDraftIfNeeded(listingId)
  const verified = await listingMeta(listingId)
  if (listingAwaitingPublishFeePayment({ status: verified.status, awaiting_publish_fee: verified.awaiting })) {
    throw new Error(`Publish fee sync incomplete: listing ${listingId} status=${verified.status}`)
  }

  if (moved || listingPublishFeeTransitionOk({ status: verified.status, awaiting_publish_fee: verified.awaiting })) {
    const boostPlan = meta.boostPlan === 'monthly' || meta.boostPlan === 'yearly' ? meta.boostPlan : 'free'
    const tierNote =
      tier === FEATURED_PROFILE_PRODUCT_TIER
        ? `${publishTiersLabel(tier)} paid (€${(amount / 100).toFixed(0)}).`
        : `Publish fee paid (€${(amount / 100).toFixed(0)}).`
    const note = `${addListingBoostNote(boostPlan)} ${tierNote}`
    if (moved) {
      await notifyAdminListingSubmitted({
        title: meta.title,
        isNewListing: true,
        origin: session.metadata?.site_origin || 'https://nomad-magazine.com',
        note,
        ownerId: userId || meta.ownerId,
        managedListingId: listingId,
      })
    }
  }

  return true
}
