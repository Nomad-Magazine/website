import type Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import {
  isDirectorySponsorshipMetadata,
  subscriptionPeriodEndUnix,
} from './directory-sponsorship'
import { planFromSubscription, upsertDirectorySponsorship } from './directory-sponsorship-store'
import { serviceClient } from './directory-vote-cast'
import {
  listingTitleForId,
  notifyOwnerInApp,
  sponsorshipBecameActive,
  sponsorshipBecameInactive,
} from './directory-owner-notifications'

function priceIds() {
  return { monthly: getSecret('STRIPE_PRICE_MONTHLY'), yearly: getSecret('STRIPE_PRICE_YEARLY') }
}

async function previousSponsorship(listingId: string) {
  const { data } = await serviceClient()
    .from('directory_sponsorships')
    .select('status, current_period_end')
    .eq('listing_id', listingId)
    .maybeSingle()
  return data as { status: string; current_period_end: string } | null
}

function periodEndIso(subscription: Stripe.Subscription): string {
  try {
    return new Date(subscriptionPeriodEndUnix(subscription) * 1000).toISOString()
  } catch {
    return new Date(0).toISOString()
  }
}

async function notifyBoostTransition(options: {
  listingId: string
  userId: string
  previous: { status: string; current_period_end: string } | null
  nextStatus: string
  nextPeriodEnd: string
}) {
  try {
    const next = { status: options.nextStatus, current_period_end: options.nextPeriodEnd }
    const activated = sponsorshipBecameActive(options.previous, next)
    const ended = sponsorshipBecameInactive(options.previous, next)
    if (!activated && !ended) return
    const listingTitle = await listingTitleForId(options.listingId)
    await notifyOwnerInApp({
      userId: options.userId,
      listingId: options.listingId,
      type: activated ? 'boost_activated' : 'boost_ended',
      listingTitle,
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
  const previous = await previousSponsorship(listingId)
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(subscription, monthly, yearly) ?? (session.metadata?.plan === 'yearly' ? 'yearly' : 'monthly')
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  await notifyBoostTransition({
    listingId,
    userId,
    previous,
    nextStatus: subscription.status,
    nextPeriodEnd: periodEndIso(subscription),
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
  const previous = await previousSponsorship(listingId)
  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(subscription, monthly, yearly) ?? 'monthly'
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  await notifyBoostTransition({
    listingId,
    userId,
    previous,
    nextStatus: subscription.status,
    nextPeriodEnd: periodEndIso(subscription),
  })
  return true
}
