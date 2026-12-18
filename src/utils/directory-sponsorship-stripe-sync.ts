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
import { isOverCapCanceledStatus, OVER_CAP_CANCELED_STATUS, type CapRankRow } from './directory-boost-cap'
import {
  enforceSponsoredSalesCapAfterUpsert as enforceCapCore,
  type CapEnforceMailer,
  type CapEnforceStore,
} from './directory-boost-cap-enforce'
import type { StripeCancelRefundClient } from './directory-sponsorship-refund-core'
import {
  notifyAdminBoostOverCapRefund,
  notifyOwnerBoostOverCapRefund,
  notifyOwnerBoostWaitlistSpotOpen,
} from './directory-console-notify'
import {
  resolveSponsorshipSyncStatus,
  shouldBlockActiveOverwrite,
  shouldIgnoreForeignSubscriptionEvent,
  shouldSkipSponsorshipUpsert,
} from './directory-sponsorship-sync-guard'
import {
  shouldNotifyBoostWaitlistOnSpotOpen,
  waitlistEntriesPendingNotify,
} from './directory-boost-waitlist'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'
import { countsTowardSponsoredSalesCap } from './directory-boost-checkout'

function priceIds() {
  return { monthly: getSecret('STRIPE_PRICE_MONTHLY'), yearly: getSecret('STRIPE_PRICE_YEARLY') }
}

type PreviousLookup =
  | {
      ok: true
      previous: SponsorshipNotifyState | null
      status?: string | null
      stripeSubscriptionId?: string | null
    }
  | { ok: false }

async function previousSponsorship(listingId: string): Promise<PreviousLookup> {
  try {
    const { data, error } = await serviceClient()
      .from('directory_sponsorships')
      .select('status, plan, stripe_subscription_id')
      .eq('listing_id', listingId)
      .maybeSingle()
    if (error) {
      console.error('[directory-notifications] previous sponsorship lookup failed', {
        message: error.message,
      })
      return { ok: false }
    }
    if (!data) return { ok: true, previous: null }
    return {
      ok: true,
      previous: { status: String(data.status), plan: data.plan ? String(data.plan) : null },
      status: data.status ? String(data.status) : null,
      stripeSubscriptionId: data.stripe_subscription_id ? String(data.stripe_subscription_id) : null,
    }
  } catch (err) {
    console.error('[directory-notifications] previous sponsorship lookup failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return { ok: false }
  }
}

async function notifyBoostTransition(options: {
  listingId: string
  userId: string
  previous: SponsorshipNotifyState | null
  previousKnown: boolean
  next: SponsorshipNotifyState
}) {
  try {
    const activated =
      options.previousKnown && sponsorshipBecameActive(options.previous, options.next)
    const ended =
      options.previousKnown && sponsorshipBecameInactive(options.previous, options.next)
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

async function countActiveSponsorships(): Promise<number> {
  const { count, error } = await serviceClient()
    .from('directory_sponsorships')
    .select('listing_id', { count: 'exact', head: true })
    .in('status', ['active', 'trialing'])
  if (error) throw error
  return count ?? 0
}

/** When a sponsorship ends and active count drops below the cap, email waitlisted owners once. */
export async function notifyWaitlistIfSpotOpened(options?: { origin?: string }): Promise<number> {
  try {
    const activeCount = await countActiveSponsorships()
    if (!shouldNotifyBoostWaitlistOnSpotOpen(activeCount, SPOTLIGHT_MAX_SPONSORED)) return 0

    const { data, error } = await serviceClient()
      .from('directory_boost_waitlist')
      .select('id, listing_id, owner_id, preferred_plan, notified_at')
      .is('notified_at', null)
      .order('created_at', { ascending: true })
    if (error) throw error

    const pending = waitlistEntriesPendingNotify(data ?? [])
    let sent = 0
    for (const entry of pending) {
      const { title } = await listingNotifyContext(entry.listing_id)
      const plan = entry.preferred_plan === 'monthly' ? 'monthly' : 'yearly'
      const ok = await notifyOwnerBoostWaitlistSpotOpen({
        ownerId: String(entry.owner_id),
        title,
        preferredPlan: plan,
        origin: options?.origin,
      })
      if (!ok) continue
      const { error: markError } = await serviceClient()
        .from('directory_boost_waitlist')
        .update({ notified_at: new Date().toISOString() })
        .eq('id', entry.id)
        .is('notified_at', null)
      if (markError) {
        console.error('[directory-waitlist] mark notified failed', { message: markError.message })
        continue
      }
      sent += 1
    }
    return sent
  } catch (err) {
    console.error('[directory-waitlist] spot-open notify failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return 0
  }
}

function createdUnixFromIso(value: string | null | undefined): number {
  const ms = value ? Date.parse(value) : NaN
  if (Number.isNaN(ms)) return 0
  return Math.floor(ms / 1000)
}

type CapStripeClient = {
  subscriptions: {
    retrieve: (
      id: string,
      params?: { expand?: string[] },
    ) => Promise<{ status: string; created?: number; latest_invoice?: unknown }>
  }
}

export function createDefaultCapEnforceStore(stripe: CapStripeClient): CapEnforceStore {
  return {
    async loadCapRows() {
      const { data, error } = await serviceClient()
        .from('directory_sponsorships')
        .select('listing_id, user_id, stripe_subscription_id, created_at, status')
        .in('status', ['active', 'trialing'])
      if (error) throw error
      const rows: CapRankRow[] = []
      for (const row of data ?? []) {
        const subscriptionId = String(row.stripe_subscription_id || '')
        if (!subscriptionId) continue
        let created = createdUnixFromIso(row.created_at ? String(row.created_at) : null)
        try {
          const sub = await stripe.subscriptions.retrieve(subscriptionId)
          if (typeof sub.created === 'number' && sub.created > 0) created = sub.created
        } catch {
          /* Keep DB created_at fallback. */
        }
        let title: string | undefined
        try {
          const { data: listing } = await serviceClient()
            .from('directory_managed_listings')
            .select('draft')
            .eq('id', String(row.listing_id))
            .maybeSingle()
          const draft = listing?.draft as { title?: string } | null
          title = String(draft?.title || '').trim() || undefined
        } catch {
          /* optional */
        }
        rows.push({
          listing_id: String(row.listing_id),
          stripe_subscription_id: subscriptionId,
          subscription_created: created,
          user_id: row.user_id ? String(row.user_id) : undefined,
          title,
        })
      }
      return rows
    },
    async loadRowStatus(listingId, subscriptionId) {
      const { data, error } = await serviceClient()
        .from('directory_sponsorships')
        .select('status')
        .eq('listing_id', listingId)
        .eq('stripe_subscription_id', subscriptionId)
        .maybeSingle()
      if (error) throw error
      return data?.status ? String(data.status) : null
    },
    async markOverCapCanceled(listingId, subscriptionId) {
      const { error } = await serviceClient()
        .from('directory_sponsorships')
        .update({
          status: OVER_CAP_CANCELED_STATUS,
          updated_at: new Date().toISOString(),
        })
        .eq('listing_id', listingId)
        .eq('stripe_subscription_id', subscriptionId)
      if (error) throw error
    },
    async clearBoostPlan(listingId) {
      const { error } = await serviceClient()
        .from('directory_managed_listings')
        .update({ boost_plan: 'free' })
        .eq('id', listingId)
      if (error) throw error
    },
  }
}

function defaultMailer(): CapEnforceMailer {
  return {
    notifyOwner: (options) => notifyOwnerBoostOverCapRefund(options),
    notifyAdmin: (options) => notifyAdminBoostOverCapRefund(options),
  }
}

export async function enforceSponsoredSalesCapAfterUpsert(
  stripe: StripeCancelRefundClient,
  options: {
    listingId: string
    userId: string
    subscriptionId: string
    title?: string
    origin?: string
  },
) {
  return enforceCapCore(stripe, {
    ...options,
    store: createDefaultCapEnforceStore(stripe as CapStripeClient),
    mailer: defaultMailer(),
  })
}

async function listingTitle(listingId: string): Promise<string> {
  try {
    const { data } = await serviceClient()
      .from('directory_managed_listings')
      .select('draft')
      .eq('id', listingId)
      .maybeSingle()
    const draft = data?.draft as { title?: string } | null
    return String(draft?.title || '').trim() || 'Your listing'
  } catch {
    return 'Your listing'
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
  const lookup = await previousSponsorship(listingId)
  const storedSubId = lookup.ok ? lookup.stripeSubscriptionId : null
  if (lookup.ok && shouldSkipSponsorshipUpsert(lookup.status, storedSubId, subscriptionId)) {
    // Same over-cap subscription: retry cancel only; never resend email; never overwrite marker.
    if (countsTowardSponsoredSalesCap(subscription.status)) {
      await enforceSponsoredSalesCapAfterUpsert(stripe, {
        listingId,
        userId,
        subscriptionId,
        title: await listingTitle(listingId),
      })
    }
    return true
  }
  if (
    lookup.ok &&
    shouldIgnoreForeignSubscriptionEvent({
      dbStatus: lookup.status,
      liveStatus: subscription.status,
      storedSubscriptionId: storedSubId,
      incomingSubscriptionId: subscriptionId,
    })
  ) {
    // Late/retried event for an old subscription after a re-buy — no write, no emails.
    return true
  }
  if (
    lookup.ok &&
    shouldBlockActiveOverwrite({
      dbStatus: lookup.status,
      liveStatus: subscription.status,
      storedSubscriptionId: storedSubId,
      incomingSubscriptionId: subscriptionId,
    })
  ) {
    return true
  }
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  if (countsTowardSponsoredSalesCap(subscription.status)) {
    const title = await listingTitle(listingId)
    await enforceSponsoredSalesCapAfterUpsert(stripe, { listingId, userId, subscriptionId, title })
  }
  const postLookup = await previousSponsorship(listingId)
  const nextStatus = resolveSponsorshipSyncStatus({
    dbStatus: postLookup.ok ? postLookup.status : null,
    liveStatus: subscription.status,
    storedSubscriptionId: postLookup.ok ? postLookup.stripeSubscriptionId : null,
    incomingSubscriptionId: subscriptionId,
  })
  await notifyBoostTransition({
    listingId,
    userId,
    previous: lookup.ok ? lookup.previous : null,
    previousKnown: lookup.ok,
    next: {
      status: nextStatus,
      plan,
      cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
    },
  })
  return true
}

export async function syncDirectorySponsorshipSubscription(
  stripe: Stripe | null,
  subscription: Stripe.Subscription,
): Promise<boolean> {
  if (!isDirectorySponsorshipMetadata(subscription.metadata)) return false
  const listingId = subscription.metadata.listing_id
  const userId = subscription.metadata.user_id
  if (!listingId || !userId) {
    throw new Error('Directory sponsorship subscription missing required metadata')
  }

  // Stripe Subscription retrieve is the source of truth — do not trust the event payload alone.
  let live: Stripe.Subscription = subscription
  if (stripe) {
    live = await stripe.subscriptions.retrieve(subscription.id)
  }

  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(live, monthly, yearly) ?? 'monthly'
  const customerId = typeof live.customer === 'string' ? live.customer : live.customer.id
  const lookup = await previousSponsorship(listingId)
  const storedSubId = lookup.ok ? lookup.stripeSubscriptionId : null

  if (lookup.ok && shouldSkipSponsorshipUpsert(lookup.status, storedSubId, live.id)) {
    // Same over-cap subscription: retry cancel if Stripe still shows a billable status. Never resend email.
    if (stripe && countsTowardSponsoredSalesCap(live.status)) {
      await enforceSponsoredSalesCapAfterUpsert(stripe, {
        listingId,
        userId,
        subscriptionId: live.id,
        title: await listingTitle(listingId),
      })
    }
    return true
  }

  if (
    lookup.ok &&
    shouldIgnoreForeignSubscriptionEvent({
      dbStatus: lookup.status,
      liveStatus: live.status,
      storedSubscriptionId: storedSubId,
      incomingSubscriptionId: live.id,
    })
  ) {
    // Late/retried event for an old subscription after a re-buy — no write, no emails, no waitlist.
    return true
  }

  if (
    lookup.ok &&
    shouldBlockActiveOverwrite({
      dbStatus: lookup.status,
      liveStatus: live.status,
      storedSubscriptionId: storedSubId,
      incomingSubscriptionId: live.id,
    })
  ) {
    return true
  }

  const previousWasCapActive =
    Boolean(lookup.ok && lookup.previous && countsTowardSponsoredSalesCap(lookup.previous.status))

  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription: live, plan })
  if (stripe && countsTowardSponsoredSalesCap(live.status)) {
    const title = await listingTitle(listingId)
    await enforceSponsoredSalesCapAfterUpsert(stripe, {
      listingId,
      userId,
      subscriptionId: live.id,
      title,
    })
  }
  const postLookup = await previousSponsorship(listingId)
  const nextStatus = resolveSponsorshipSyncStatus({
    dbStatus: postLookup.ok ? postLookup.status : null,
    liveStatus: live.status,
    storedSubscriptionId: postLookup.ok ? postLookup.stripeSubscriptionId : null,
    incomingSubscriptionId: live.id,
  })
  await notifyBoostTransition({
    listingId,
    userId,
    previous: lookup.ok ? lookup.previous : null,
    previousKnown: lookup.ok,
    next: {
      status: nextStatus,
      plan,
      cancel_at_period_end: Boolean(live.cancel_at_period_end),
    },
  })

  // Spot freed for waitlist when a previously active sale ends (not over-cap cancel).
  if (
    previousWasCapActive &&
    !countsTowardSponsoredSalesCap(nextStatus) &&
    !isOverCapCanceledStatus(nextStatus)
  ) {
    await notifyWaitlistIfSpotOpened()
  }

  return true
}
