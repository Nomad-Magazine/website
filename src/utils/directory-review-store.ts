import { serviceClient } from './directory-vote-cast'
import {
  activateReviewFeaturedFromPending,
  reviewOrderCountsTowardSalesCap,
  type DirectoryReviewOrder,
  type ReviewOffer,
} from './directory-review-offer'
import { countsTowardSponsoredSalesCap } from './directory-boost-checkout'
import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'

export async function findReviewOrderBySessionId(sessionId: string): Promise<DirectoryReviewOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_review_orders')
    .select('*')
    .eq('stripe_session_id', sessionId)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryReviewOrder | null) ?? null
}

export async function findActiveReviewOrderForListing(listingId: string): Promise<DirectoryReviewOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_review_orders')
    .select('*')
    .eq('listing_id', listingId)
    .neq('status', 'refunded')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryReviewOrder | null) ?? null
}

export async function insertReviewOrder(row: {
  listingId: string
  userId: string
  offer: ReviewOffer
  stripeSessionId: string
  paymentIntent: string | null
  amount: number
  currency?: string
  status: DirectoryReviewOrder['status']
  featuredUntil: string | null
}): Promise<DirectoryReviewOrder> {
  const { data, error } = await serviceClient()
    .from('directory_review_orders')
    .insert({
      listing_id: row.listingId,
      user_id: row.userId,
      offer: row.offer,
      stripe_session_id: row.stripeSessionId,
      payment_intent: row.paymentIntent,
      amount: row.amount,
      currency: row.currency ?? 'eur',
      status: row.status,
      featured_until: row.featuredUntil,
    })
    .select('*')
    .single()
  if (error) throw error
  return data as DirectoryReviewOrder
}

export async function markReviewOrderRefunded(orderId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_review_orders')
    .update({
      status: 'refunded',
      featured_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

export async function updateReviewOrderFeatured(
  orderId: string,
  patch: { status: DirectoryReviewOrder['status']; featured_until: string | null },
): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_review_orders')
    .update({
      status: patch.status,
      featured_until: patch.featured_until,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

/** Occupied Sponsored sales slots: Boost active/trialing + review featured that counts. */
export async function countSponsoredSalesOccupied(excludeListingId?: string): Promise<number> {
  const client = serviceClient()
  const occupied = new Set<string>()

  const { data: boostRows, error: boostError } = await client
    .from('directory_sponsorships')
    .select('listing_id, status')
    .in('status', ['active', 'trialing'])
  if (boostError) throw boostError
  for (const row of boostRows ?? []) {
    if (!countsTowardSponsoredSalesCap(String(row.status))) continue
    const id = String(row.listing_id)
    if (excludeListingId && id === excludeListingId) continue
    occupied.add(id)
  }

  const { data: reviewRows, error: reviewError } = await client
    .from('directory_review_orders')
    .select('listing_id, offer, status, featured_until')
    .in('status', ['paid', 'awaiting_approval'])
    .eq('offer', 'review_bundle')
  if (reviewError) throw reviewError
  const nowMs = Date.now()
  for (const row of reviewRows ?? []) {
    if (!reviewOrderCountsTowardSalesCap(row as DirectoryReviewOrder, nowMs)) continue
    const id = String(row.listing_id)
    if (excludeListingId && id === excludeListingId) continue
    occupied.add(id)
  }

  return occupied.size
}

export async function sponsoredSalesSpotAvailable(excludeListingId?: string, max = SPOTLIGHT_MAX_SPONSORED): Promise<boolean> {
  const count = await countSponsoredSalesOccupied(excludeListingId)
  return count < max
}

/**
 * When a Sponsored slot frees, activate the oldest awaiting_spot review_bundle
 * whose listing is already approved (or promote awaiting_approval if still pending).
 */
export async function activateNextPendingReviewFeatured(nowMs = Date.now()): Promise<DirectoryReviewOrder | null> {
  const occupied = await countSponsoredSalesOccupied()
  if (occupied >= SPOTLIGHT_MAX_SPONSORED) return null

  const { data: pending, error } = await serviceClient()
    .from('directory_review_orders')
    .select('*')
    .eq('offer', 'review_bundle')
    .eq('status', 'awaiting_spot')
    .order('created_at', { ascending: true })
    .limit(20)
  if (error) throw error
  if (!pending?.length) return null

  for (const row of pending as DirectoryReviewOrder[]) {
    const { data: listing } = await serviceClient()
      .from('directory_managed_listings')
      .select('status, published')
      .eq('id', row.listing_id)
      .maybeSingle()
    if (!listing) continue

    const approved = listing.status === 'approved' && listing.published != null
    if (approved) {
      const next = activateReviewFeaturedFromPending(nowMs)
      await updateReviewOrderFeatured(row.id, next)
      return { ...row, ...next, featured_until: next.featured_until }
    }

    // Spot free but listing still pending review — hold the slot like a paid Boost.
    await updateReviewOrderFeatured(row.id, { status: 'awaiting_approval', featured_until: null })
    return { ...row, status: 'awaiting_approval', featured_until: null }
  }
  return null
}

/** Call before offering checkout / reading availability so expired Featured months free slots. */
export async function refreshSponsoredSalesAvailability(excludeListingId?: string): Promise<boolean> {
  try {
    await activateNextPendingReviewFeatured()
  } catch {
    /* best-effort */
  }
  return sponsoredSalesSpotAvailable(excludeListingId)
}

/** On listing approval: start the 30-day Featured window for awaiting_approval orders. */
export async function activateReviewFeaturedOnListingApproval(
  listingId: string,
  nowMs = Date.now(),
): Promise<DirectoryReviewOrder | null> {
  const order = await findActiveReviewOrderForListing(listingId)
  if (!order || order.offer !== 'review_bundle') return null
  if (order.status === 'awaiting_approval') {
    const next = activateReviewFeaturedFromPending(nowMs)
    await updateReviewOrderFeatured(order.id, next)
    return { ...order, ...next, featured_until: next.featured_until }
  }
  return null
}
