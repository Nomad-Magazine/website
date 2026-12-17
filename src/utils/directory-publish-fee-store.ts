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

export async function insertPublishFeeOrder(row: {
  listingId: string
  userId: string
  stripeSessionId: string
  paymentIntent: string | null
  amount: number
  currency?: string
  category: string
  status?: DirectoryPublishFeeOrder['status']
}): Promise<DirectoryPublishFeeOrder> {
  const { data, error } = await serviceClient()
    .from('directory_publish_fee_orders')
    .insert({
      listing_id: row.listingId,
      user_id: row.userId,
      stripe_session_id: row.stripeSessionId,
      payment_intent: row.paymentIntent,
      amount: row.amount,
      currency: row.currency ?? 'eur',
      category: row.category,
      status: row.status ?? 'paid',
    })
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
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
  if (error) throw error
}

/** After successful payment: clear the paywall and put the listing in the admin pending queue. */
export async function markListingPublishFeePaid(listingId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      status: 'pending',
      awaiting_publish_fee: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
  if (error) throw error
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

export function isActivePublishFeeUniqueViolation(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
  const message = error instanceof Error ? error.message : String(error ?? '')
  return code === '23505' && /directory_publish_fee_orders_one_paid/i.test(message + (error && typeof error === 'object' && 'details' in error ? String((error as { details?: string }).details || '') : ''))
}
