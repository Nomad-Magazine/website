import { serviceClient } from './directory-vote-cast'
import { findActivePublishFeeOrderForListing } from './directory-publish-fee-store'
import {
  isPublishFeeLastUnpaidReason,
  PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO,
  PUBLISH_FEE_RECOVERY_MIN_AGE_MS,
  publishFeeRecoveryCandidateOrFilter,
  selectPublishFeeRecoveryCandidates,
  type PublishFeeLastUnpaidReason,
  type PublishFeeRecoveryListing,
} from './directory-publish-fee-recovery'

export type PublishFeeRecoveryListingRow = PublishFeeRecoveryListing & {
  owner_id: string
}

export { findActivePublishFeeOrderForListing }

export async function loadPublishFeeRecoveryListing(
  listingId: string,
): Promise<PublishFeeRecoveryListingRow | null> {
  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .select(
      'id, owner_id, status, awaiting_publish_fee, published, owner_hidden, publish_fee_recovery_emailed_at, publish_fee_last_unpaid_at, publish_fee_last_unpaid_reason, created_at, contact_first_name, draft',
    )
    .eq('id', listingId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return data as PublishFeeRecoveryListingRow
}

export async function ownerEmailForUser(ownerId: string): Promise<string | null> {
  try {
    const { data, error } = await serviceClient().auth.admin.getUserById(ownerId)
    if (error) {
      console.error('[publish-fee-recovery] owner lookup failed', { code: error.code ?? error.name })
      return null
    }
    const email = data.user?.email?.trim()
    return email || null
  } catch (err) {
    console.error('[publish-fee-recovery] owner lookup error', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return null
  }
}

/**
 * Stripe unpaid/expired/failed or Checkout start: nudge the clock + store reason.
 * Cron sends after ~1h; reason drives failed vs abandoned email copy.
 */
export async function nudgePublishFeeRecoveryUnpaid(
  listingId: string,
  reason: PublishFeeLastUnpaidReason,
): Promise<boolean> {
  const id = String(listingId || '').trim()
  if (!id || !isPublishFeeLastUnpaidReason(reason)) return false
  const nowIso = new Date().toISOString()
  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      publish_fee_last_unpaid_at: nowIso,
      publish_fee_last_unpaid_reason: reason,
      updated_at: nowIso,
    })
    .eq('id', id)
    .eq('status', 'draft')
    .eq('awaiting_publish_fee', true)
    .is('publish_fee_recovery_emailed_at', null)
    .select('id')
    .maybeSingle()
  if (error) throw error
  return Boolean(data?.id)
}

/**
 * Atomically claim the recovery email slot. Returns true when this caller owns the send.
 */
export async function claimPublishFeeRecoveryEmail(listingId: string): Promise<boolean> {
  const nowIso = new Date().toISOString()
  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      publish_fee_recovery_emailed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', listingId)
    .eq('status', 'draft')
    .eq('awaiting_publish_fee', true)
    .is('publish_fee_recovery_emailed_at', null)
    .is('published', null)
    .eq('owner_hidden', false)
    .select('id')
    .maybeSingle()
  if (error) throw error
  return Boolean(data?.id)
}

/** Clear claim so a failed send can be retried by cron. */
export async function clearPublishFeeRecoveryEmailClaim(listingId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      publish_fee_recovery_emailed_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
  if (error) throw error
}

export async function countPublicDirectoryListings(): Promise<number> {
  try {
    const { count, error } = await serviceClient()
      .from('directory_managed_listings')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'approved')
      .not('published', 'is', null)
      .eq('owner_hidden', false)
    if (error) throw error
    return typeof count === 'number' && count > 0 ? count : 0
  } catch (err) {
    console.error('[publish-fee-recovery] listing count failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return 0
  }
}

/**
 * Drafts still awaiting the fee, not yet recovery-emailed.
 * Cutoff + allowlist are in the DB query (newest first) so old drafts cannot starve the sweep.
 */
export async function listPublishFeeRecoveryCandidates(options: {
  limit?: number
  nowMs?: number
  cutoffIso?: string
  minAgeMs?: number
} = {}): Promise<Array<{ id: string }>> {
  const limit = options.limit ?? 50
  const nowMs = options.nowMs ?? Date.now()
  const cutoffIso = options.cutoffIso ?? PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO
  const minAgeMs = options.minAgeMs ?? PUBLISH_FEE_RECOVERY_MIN_AGE_MS
  const orFilter = publishFeeRecoveryCandidateOrFilter(cutoffIso)

  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .select('id, created_at, publish_fee_last_unpaid_at')
    .eq('status', 'draft')
    .eq('awaiting_publish_fee', true)
    .is('publish_fee_recovery_emailed_at', null)
    .is('published', null)
    .eq('owner_hidden', false)
    .or(orFilter)
    .order('created_at', { ascending: false })
    .limit(Math.max(limit * 2, 50))
  if (error) throw error

  return selectPublishFeeRecoveryCandidates(
    (data || []) as Array<{
      id: string
      created_at: string
      publish_fee_last_unpaid_at?: string | null
    }>,
    { nowMs, cutoffIso, minAgeMs, limit },
  )
}
