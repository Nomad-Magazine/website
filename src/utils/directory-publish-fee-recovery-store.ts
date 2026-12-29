import { serviceClient } from './directory-vote-cast'
import { findActivePublishFeeOrderForListing } from './directory-publish-fee-store'
import {
  isPublishFeeRecoveryAllowlisted,
  PUBLISH_FEE_RECOVERY_FEATURE_CUTOFF_ISO,
  PUBLISH_FEE_RECOVERY_MIN_AGE_MS,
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
      'id, owner_id, status, awaiting_publish_fee, published, owner_hidden, publish_fee_recovery_emailed_at, created_at, contact_first_name, draft',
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
 * Filters age/cutoff/allowlist in JS so allowlisted rows work even before the cutoff.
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

  const { data, error } = await serviceClient()
    .from('directory_managed_listings')
    .select('id, created_at')
    .eq('status', 'draft')
    .eq('awaiting_publish_fee', true)
    .is('publish_fee_recovery_emailed_at', null)
    .is('published', null)
    .eq('owner_hidden', false)
    .order('created_at', { ascending: true })
    .limit(Math.max(limit * 3, 50))
  if (error) throw error

  const rows = (data || []) as Array<{ id: string; created_at: string }>
  const eligible = rows.filter((row) => {
    const created = Date.parse(row.created_at)
    if (Number.isNaN(created)) return false
    if (created > nowMs - minAgeMs) return false
    if (isPublishFeeRecoveryAllowlisted(row.id)) return true
    const cutoff = Date.parse(cutoffIso)
    if (Number.isNaN(cutoff)) return false
    return created >= cutoff
  })

  return eligible.slice(0, limit).map((row) => ({ id: row.id }))
}
