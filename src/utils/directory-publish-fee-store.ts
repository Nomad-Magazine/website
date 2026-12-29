import { serviceClient } from './directory-vote-cast'
import type { DirectoryPublishFeeOrder } from './directory-publish-fee'

export async function findPublishFeeOrderBySessionId(
  sessionId: string,
): Promise<DirectoryPublishFeeOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .select('*')
    .eq('stripe_session_id', sessionId)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryPublishFeeOrder | null) ?? null
}

export async function findActivePublishFeeOrderForListing(
  listingId: string,
): Promise<DirectoryPublishFeeOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .select('*')
    .eq('listing_id', listingId)
    .eq('status', 'paid')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryPublishFeeOrder | null) ?? null
}

export async function findLatestPublishFeeOrderForListing(
  listingId: string,
): Promise<DirectoryPublishFeeOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .select('*')
    .eq('listing_id', listingId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryPublishFeeOrder | null) ?? null
}

/**
 * Insert a paid publish-fee order.
 * `tier` is only written when provided — omit it before migration 20261229000001
 * (Test 4 / tiersEnabled false) so Checkout sync stays deploy-safe.
 */
export async function insertPublishFeeOrder(row: {
  listingId: string
  userId: string
  stripeSessionId: string
  paymentIntent: string | null
  amount: number
  currency?: string
  category: string
  tier?: DirectoryPublishFeeOrder['tier']
  status?: DirectoryPublishFeeOrder['status']
}): Promise<DirectoryPublishFeeOrder> {
  const payload: Record<string, unknown> = {
    listing_id: row.listingId,
    user_id: row.userId,
    stripe_session_id: row.stripeSessionId,
    payment_intent: row.paymentIntent,
    amount: row.amount,
    currency: row.currency ?? 'eur',
    category: row.category,
    status: row.status ?? 'paid',
  }
  if (row.tier === 'basic' || row.tier === 'featured_profile') {
    payload.tier = row.tier
  }
  const { data, error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .insert(payload)
    .select('*')
    .single()
  if (error) throw error
  return data as DirectoryPublishFeeOrder
}

export async function markPublishFeeOrderRefunded(orderId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .update({
      status: 'refunded',
      refund_manual_needed: false,
      refund_manual_note: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

export async function flagPublishFeeOrderManualRefund(
  orderId: string,
  note: string,
): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .update({
      refund_manual_needed: true,
      refund_manual_note: note,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

/**
 * Move a draft still awaiting the fee into the admin pending queue.
 * Only matches status=draft AND awaiting_publish_fee=true — never reopens approved/rejected/pending rows.
 * @returns true when a row was transitioned; false when left alone (already decided or already pending).
 */
export async function markListingPublishFeePaid(listingId: string): Promise<boolean> {
  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      status: 'pending',
      awaiting_publish_fee: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
    .eq('status', 'draft')
    .eq('awaiting_publish_fee', true)
    .select('status, awaiting_publish_fee')
    .maybeSingle()
  if (error) throw error
  if (!data) return false
  if (data.status !== 'pending' || data.awaiting_publish_fee !== false) {
    throw new Error(`Publish fee paid but listing ${listingId} did not move to pending review.`)
  }
  return true
}

export async function flagDuplicatePublishFeeRefundFailure(options: {
  listingId: string
  sessionId: string
  paymentIntent: string | null
  error: string
}): Promise<void> {
  const existing = await findActivePublishFeeOrderForListing(options.listingId)
  if (!existing) return
  await flagPublishFeeOrderManualRefund(
    existing.id,
    `Duplicate Checkout ${options.sessionId} refund failed` +
      (options.paymentIntent ? ` (pi ${options.paymentIntent})` : '') +
      `: ${options.error}`,
  )
}

export async function setListingAwaitingPublishFee(listingId: string, awaiting: boolean): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      awaiting_publish_fee: awaiting,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
  if (error) throw error
}

export { isActivePublishFeeUniqueViolation } from './directory-publish-fee'
