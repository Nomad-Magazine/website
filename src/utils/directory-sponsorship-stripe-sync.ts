import type Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { isDirectorySponsorshipMetadata } from './directory-sponsorship'
import { planFromSubscription, upsertDirectorySponsorship } from './directory-sponsorship-store'
import { serviceClient } from './directory-vote-cast'
import {
  listingNotifyContext,
  notifyOwnerInApp,
  sponsorshipBecameActive,
  sponsorshipBecameInactive,
  type SponsorshipNotifyState,
} from './directory-owner-notifications'

function priceIds() {
  return { monthly: getSecret('STRIPE_PRICE_MONTHLY'), yearly: getSecret('STRIPE_PRICE_YEARLY') }
}

async function previousSponsorship(listingId: string): Promise<SponsorshipNotifyState | null> {
  const { data } = await serviceClient()
    .from('directory_sponsorships')
    .select('status, plan')
    .eq('listing_id', listingId)
    .maybeSingle()
  if (!data) return null
  return { status: String(data.status), plan: data.plan ? String(data.plan) : null }
}

async function notifyBoostTransition(options: {
  listingId: string
  userId: string
  previous: SponsorshipNotifyState | null
  next: SponsorshipNotifyState
}) {
  try {
    const activated = sponsorshipBecameActive(options.previous, options.next)
    const ended = sponsorshipBecameInactive(options.previous, options.next)
    if (!activated && !ended) return
    const { title, isLive } = await listingNotifyContext(options.listingId)
    await notifyOwnerInApp({
      userId: options.userId,
      listingId: options.listingId,
      type: activated ? 'boost_activated' : 'boost_ended',
      listingTitle: title,
      listingIsLive: isLive,
    })
  } catch (err) {
    console.error('[directory-notifications] boost notify failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
  }
}

export async function syncDirectorySponsorshipCheckout(stripe: Stripe, session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.mode !== 'subscription' || !isDirectorySponsorshipMetadata(session.metadata)) return false
  const listingId = session.metadata?.listing_id
  const userId = session.metadata?.user_id
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
  if (!listingId || !userId || !subscriptionId) {
    throw new Error('Directory sponsorship checkout session missing required metadata')
  }
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(subscription, monthly, yearly) ?? (session.metadata?.plan === 'yearly' ? 'yearly' : 'monthly')
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  let previous: SponsorshipNotifyState | null = null
  try {
    previous = await previousSponsorship(listingId)
  } catch (err) {
    console.error('[directory-notifications] previous sponsorship lookup failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
  }
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  await notifyBoostTransition({
    listingId,
    userId,
    previous,
    next: {
      status: subscription.status,
      plan,
      cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
    },
  })
  return true
}

export async function syncDirectorySponsorshipSubscription(subscription: Stripe.Subscription): Promise<boolean> {
  if (!isDirectorySponsorshipMetadata(subscription.metadata)) return false
  const listingId = subscription.metadata.listing_id
  const userId = subscription.metadata.user_id
  if (!listingId || !userId) {
    throw new Error('Directory sponsorship subscription missing required metadata')
  }
  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(subscription, monthly, yearly) ?? 'monthly'
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  let previous: SponsorshipNotifyState | null = null
  try {
    previous = await previousSponsorship(listingId)
  } catch (err) {
    console.error('[directory-notifications] previous sponsorship lookup failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
  }
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  await notifyBoostTransition({
    listingId,
    userId,
    previous,
    next: {
      status: subscription.status,
      plan,
      cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
    },
  })
  return true
}
