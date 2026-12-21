import { serviceClient } from './directory-vote-cast'
import type { DirectoryVerifiedOrder } from './directory-verified-offer'
import { isVerifiedOrderActive } from './directory-verified-offer'

export async function findVerifiedOrderBySessionId(
  sessionId: string,
): Promise<DirectoryVerifiedOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .select('*')
    .eq('stripe_session_id', sessionId)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryVerifiedOrder | null) ?? null
}

export async function findActiveVerifiedOrderForListing(
  listingId: string,
  nowIso = new Date().toISOString(),
): Promise<DirectoryVerifiedOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .select('*')
    .eq('listing_id', listingId)
    .eq('status', 'paid')
    .gt('verified_until', nowIso)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryVerifiedOrder | null) ?? null
}

export async function findLatestVerifiedOrderForListing(
  listingId: string,
): Promise<DirectoryVerifiedOrder | null> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .select('*')
    .eq('listing_id', listingId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as DirectoryVerifiedOrder | null) ?? null
}

export async function listActiveVerifiedOrdersForOwner(
  userId: string,
  nowIso = new Date().toISOString(),
): Promise<DirectoryVerifiedOrder[]> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'paid')
    .gt('verified_until', nowIso)
  if (error) throw error
  return (data as DirectoryVerifiedOrder[]) ?? []
}

export async function insertVerifiedOrder(row: {
  listingId: string
  userId: string
  stripeSessionId: string
  paymentIntent: string | null
  amount: number
  currency?: string
  verifiedUntil: string
  status?: DirectoryVerifiedOrder['status']
}): Promise<DirectoryVerifiedOrder> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .insert({
      listing_id: row.listingId,
      user_id: row.userId,
      stripe_session_id: row.stripeSessionId,
      payment_intent: row.paymentIntent,
      amount: row.amount,
      currency: row.currency ?? 'eur',
      verified_until: row.verifiedUntil,
      status: row.status ?? 'paid',
    })
    .select('*')
    .single()
  if (error) throw error
  return data as DirectoryVerifiedOrder
}

export async function markVerifiedOrderRefunded(orderId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_verified_orders')
    .update({
      status: 'refunded',
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

/** Mark an expired paid order as lapsed so a repurchase can insert a new paid row. */
export async function markExpiredVerifiedOrderLapsed(orderId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_verified_orders')
    .update({
      status: 'lapsed',
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .eq('status', 'paid')
  if (error) throw error
}

/**
 * If the listing has a paid-but-expired Verified order, mark it lapsed.
 * Returns true when an active (still-valid) paid order remains.
 */
export async function prepareListingForVerifiedRepurchase(
  listingId: string,
  nowIso = new Date().toISOString(),
): Promise<{ hasActive: boolean }> {
  const { data, error } = await serviceClient()
    .from('directory_verified_orders')
    .select('*')
    .eq('listing_id', listingId)
    .eq('status', 'paid')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  if (!data) return { hasActive: false }
  const order = data as DirectoryVerifiedOrder
  if (isVerifiedOrderActive(order, Date.parse(nowIso))) return { hasActive: true }
  await markExpiredVerifiedOrderLapsed(order.id)
  return { hasActive: false }
}

export function activeVerifiedPublicIds(
  rows: Array<{ listing_id: string; status?: string; verified_until?: string }> | null | undefined,
  nowMs = Date.now(),
): Set<string> {
  const ids = new Set<string>()
  for (const row of rows ?? []) {
    const id = String(row.listing_id || '').trim()
    if (!id) continue
    if (row.status && row.verified_until) {
      if (!isVerifiedOrderActive({ status: row.status as 'paid' | 'refunded', verified_until: row.verified_until }, nowMs)) {
        continue
      }
    }
    ids.add(id)
  }
  return ids
}

export { isActiveVerifiedUniqueViolation } from './directory-verified-offer'
