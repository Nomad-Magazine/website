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
import {
  isOverCapCanceledStatus,
  OVER_CAP_CANCELED_STATUS,
  subscriptionExceedsSponsoredSalesCap,
  type CapRankRow,
} from './directory-boost-cap'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'
import { cancelThenMaybeRefund, type StripeCancelRefundClient } from './directory-sponsorship-refund-core'
import { notifyAdminBoostOverCapRefund, notifyOwnerBoostOverCapRefund } from './directory-console-notify'

function priceIds() {
  return { monthly: getSecret('STRIPE_PRICE_MONTHLY'), yearly: getSecret('STRIPE_PRICE_YEARLY') }
}

type PreviousLookup =
  | { ok: true; previous: SponsorshipNotifyState | null; status?: string | null }
  | { ok: false }

async function previousSponsorship(listingId: string): Promise<PreviousLookup> {
  try {
    const { data, error } = await serviceClient()
      .from('directory_sponsorships')
      .select('status, plan')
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
  /** False when the previous-state lookup errored — do not guess an activation. */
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

export type CapEnforceStore = {
  loadCapRows: () => Promise<CapRankRow[]>
  loadRowStatus: (listingId: string, subscriptionId: string) => Promise<string | null>
  markOverCapCanceled: (listingId: string, subscriptionId: string) => Promise<void>
  clearBoostPlan: (listingId: string) => Promise<void>
}

export type CapEnforceMailer = {
  notifyOwner: (options: {
    ownerId: string
    title: string
    refunded: boolean
    origin?: string
  }) => Promise<unknown>
  notifyAdmin: (options: {
    title: string
    listingId: string
    refunded: boolean
    origin?: string
  }) => Promise<unknown>
}

function createdUnixFromIso(value: string | null | undefined): number {
  const ms = value ? Date.parse(value) : NaN
  if (Number.isNaN(ms)) return 0
  return Math.floor(ms / 1000)
}

export function createDefaultCapEnforceStore(stripe: StripeCancelRefundClient & {
  subscriptions: StripeCancelRefundClient['subscriptions'] & {
    retrieve: (id: string, params?: { expand?: string[] }) => Promise<{
      status: string
      created?: number
      latest_invoice?: unknown
    }>
  }
}): CapEnforceStore {
  return {
    async loadCapRows() {
      const { data, error } = await serviceClient()
        .from('directory_sponsorships')
        .select('listing_id, stripe_subscription_id, created_at, status')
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
        rows.push({
          listing_id: String(row.listing_id),
          stripe_subscription_id: subscriptionId,
          subscription_created: created,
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

/**
 * Cancel Stripe first; only then mark `canceled_over_cap` and email once.
 * Visibility: over-cap rows never stay `active`/`trialing` after a successful cancel,
 * and we refuse to resurrect `canceled_over_cap` on later webhook upserts.
 * Ranking by Stripe Subscription.created ensures renewals of top-4 spots are never refunded.
 */
export async function enforceSponsoredSalesCapAfterUpsert(
  stripe: StripeCancelRefundClient,
  options: {
    listingId: string
    userId: string
    subscriptionId: string
    title?: string
    origin?: string
    maxSpots?: number
    store?: CapEnforceStore
    mailer?: CapEnforceMailer
  },
): Promise<{ overCap: boolean; refunded?: boolean; skipped?: boolean }> {
  const store = options.store ?? createDefaultCapEnforceStore(stripe as Parameters<typeof createDefaultCapEnforceStore>[0])
  const mailer = options.mailer ?? defaultMailer()
  const maxSpots = options.maxSpots ?? SPOTLIGHT_MAX_SPONSORED

  const existingStatus = await store.loadRowStatus(options.listingId, options.subscriptionId)
  if (isOverCapCanceledStatus(existingStatus)) {
    // Idempotent retry: ensure Stripe is canceled; never re-email.
    const retry = await cancelThenMaybeRefund(stripe, options.subscriptionId)
    if (!retry.ok) throw new Error(retry.error || 'Stripe cancel failed on over-cap retry.')
    return { overCap: true, refunded: retry.refunded, skipped: true }
  }

  const capRows = await store.loadCapRows()
  if (!subscriptionExceedsSponsoredSalesCap(capRows, options.subscriptionId, maxSpots)) {
    return { overCap: false }
  }

  const result = await cancelThenMaybeRefund(stripe, options.subscriptionId)
  if (!result.ok) {
    throw new Error(result.error || 'Stripe cancel failed for over-cap sponsorship.')
  }

  await store.markOverCapCanceled(options.listingId, options.subscriptionId)
  await store.clearBoostPlan(options.listingId)

  const title = options.title?.trim() || 'Your listing'
  await mailer.notifyOwner({
    ownerId: options.userId,
    title,
    refunded: result.refunded,
    origin: options.origin,
  })
  await mailer.notifyAdmin({
    title,
    listingId: options.listingId,
    refunded: result.refunded,
    origin: options.origin,
  })

  return { overCap: true, refunded: result.refunded }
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

function countsTowardCap(status: string): boolean {
  return status === 'active' || status === 'trialing'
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
  if (lookup.ok && isOverCapCanceledStatus(lookup.status) && countsTowardCap(subscription.status)) {
    // Do not resurrect an over-cap canceled row from a stale active payload.
    await enforceSponsoredSalesCapAfterUpsert(stripe, {
      listingId,
      userId,
      subscriptionId,
      title: await listingTitle(listingId),
    })
    return true
  }
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  if (countsTowardCap(subscription.status)) {
    const title = await listingTitle(listingId)
    await enforceSponsoredSalesCapAfterUpsert(stripe, { listingId, userId, subscriptionId, title })
  }
  const postLookup = await previousSponsorship(listingId)
  const nextStatus = isOverCapCanceledStatus(postLookup.ok ? postLookup.status : null)
    ? OVER_CAP_CANCELED_STATUS
    : subscription.status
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
  const { monthly, yearly } = priceIds()
  const plan = planFromSubscription(subscription, monthly, yearly) ?? 'monthly'
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  const lookup = await previousSponsorship(listingId)
  if (lookup.ok && isOverCapCanceledStatus(lookup.status) && countsTowardCap(subscription.status)) {
    if (stripe) {
      await enforceSponsoredSalesCapAfterUpsert(stripe, {
        listingId,
        userId,
        subscriptionId: subscription.id,
        title: await listingTitle(listingId),
      })
    }
    return true
  }
  await upsertDirectorySponsorship({ listingId, userId, customerId, subscription, plan })
  if (stripe && countsTowardCap(subscription.status)) {
    const title = await listingTitle(listingId)
    await enforceSponsoredSalesCapAfterUpsert(stripe, {
      listingId,
      userId,
      subscriptionId: subscription.id,
      title,
    })
  }
  const postLookup = await previousSponsorship(listingId)
  const nextStatus = isOverCapCanceledStatus(postLookup.ok ? postLookup.status : null)
    ? OVER_CAP_CANCELED_STATUS
    : subscription.status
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
