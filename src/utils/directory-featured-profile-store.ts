import { serviceClient } from './directory-vote-cast'
import {
  isFeaturedProfileComplete,
  normalizeFeaturedProfile,
  seedFeaturedProfileFromListing,
  type FeaturedProfilePayload,
} from './directory-featured-profile'
import type { ListingPayload } from './directory-workspace'

export type FeaturedProfileStatus = 'draft' | 'pending' | 'approved'

export type FeaturedProfileRow = {
  listing_id: string
  owner_id: string
  body: string
  pricing_model: string
  best_for: string
  features: unknown
  faqs: unknown
  screenshots: unknown
  profile_complete: boolean
  /** Approved public snapshot; null until first listing approval promotes the draft. */
  published: FeaturedProfilePayload | null
  status: FeaturedProfileStatus
  created_at: string
  updated_at: string
}

export function rowToFeaturedProfilePayload(row: FeaturedProfileRow): FeaturedProfilePayload {
  return normalizeFeaturedProfile({
    body: row.body,
    pricing_model: row.pricing_model,
    best_for: row.best_for,
    features: Array.isArray(row.features) ? (row.features as string[]) : undefined,
    faqs: Array.isArray(row.faqs) ? (row.faqs as FeaturedProfilePayload['faqs']) : undefined,
    screenshots: Array.isArray(row.screenshots) ? (row.screenshots as string[]) : undefined,
  })
}

function draftPayloadFromRow(row: FeaturedProfileRow): FeaturedProfilePayload {
  return rowToFeaturedProfilePayload(row)
}

export async function findFeaturedProfileByListingId(
  listingId: string,
): Promise<FeaturedProfileRow | null> {
  const { data, error } = await serviceClient()
    .from('directory_featured_profiles')
    .select('*')
    .eq('listing_id', listingId)
    .maybeSingle()
  if (error) throw error
  return (data as FeaturedProfileRow | null) ?? null
}

/**
 * Seed a Featured Profile after verified Featured Profile payment.
 * Idempotent: existing rows are left alone. Draft only — public page waits for listing approval.
 */
export async function ensureFeaturedProfileSeeded(options: {
  listingId: string
  ownerId: string
  listing: Pick<ListingPayload, 'title' | 'description' | 'category'>
}): Promise<FeaturedProfileRow> {
  const existing = await findFeaturedProfileByListingId(options.listingId)
  if (existing) return existing

  const seed = seedFeaturedProfileFromListing(options.listing)
  const { data, error } = await serviceClient()
    .from('directory_featured_profiles')
    .insert({
      listing_id: options.listingId,
      owner_id: options.ownerId,
      body: seed.body,
      pricing_model: seed.pricing_model,
      best_for: seed.best_for,
      features: seed.features,
      faqs: seed.faqs,
      screenshots: seed.screenshots,
      profile_complete: false,
      published: null,
      status: 'draft',
    })
    .select('*')
    .single()

  if (error) {
    // Race: another webhook insert won.
    const raced = await findFeaturedProfileByListingId(options.listingId)
    if (raced) return raced
    throw error
  }
  return data as FeaturedProfileRow
}

/**
 * Owner save via service role only (RLS blocks direct client writes).
 * First submission (listing not live yet): updates draft; goes public with listing approval.
 * Later edits (listing already published): draft + pending, and listing re-queued for review.
 */
export async function updateFeaturedProfile(options: {
  listingId: string
  ownerId: string
  profile: FeaturedProfilePayload
}): Promise<FeaturedProfileRow> {
  const normalized = normalizeFeaturedProfile(options.profile)
  const complete = isFeaturedProfileComplete(normalized)

  const { data: listing, error: listingError } = await serviceClient()
    .from('directory_managed_listings')
    .select('id, owner_id, published, status')
    .eq('id', options.listingId)
    .maybeSingle()
  if (listingError) throw listingError
  if (!listing || listing.owner_id !== options.ownerId) {
    throw new Error('Listing unavailable.')
  }

  const listingAlreadyLive = Boolean(listing.published)
  const nextStatus: FeaturedProfileStatus = listingAlreadyLive ? 'pending' : 'draft'

  const { data, error } = await serviceClient()
    .from('directory_featured_profiles')
    .update({
      body: normalized.body,
      pricing_model: normalized.pricing_model,
      best_for: normalized.best_for,
      features: normalized.features,
      faqs: normalized.faqs.filter((f) => f.question.trim() || f.answer.trim()),
      screenshots: normalized.screenshots,
      profile_complete: complete,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('listing_id', options.listingId)
    .eq('owner_id', options.ownerId)
    .select('*')
    .single()
  if (error) throw error

  // Same admin review path as listing edits: re-queue live listings.
  if (listingAlreadyLive && listing.status === 'approved') {
    const { error: queueError } = await serviceClient()
      .from('directory_managed_listings')
      .update({
        status: 'pending',
        updated_at: new Date().toISOString(),
      })
      .eq('id', options.listingId)
      .eq('owner_id', options.ownerId)
      .eq('status', 'approved')
    if (queueError) throw queueError
  }

  return data as FeaturedProfileRow
}

/**
 * Promote draft → published on listing approval (first publish or later edit review).
 */
export async function promoteFeaturedProfileOnListingApproval(listingId: string): Promise<void> {
  const row = await findFeaturedProfileByListingId(listingId)
  if (!row) return
  const draft = draftPayloadFromRow(row)
  const { error } = await serviceClient()
    .from('directory_featured_profiles')
    .update({
      published: draft,
      status: 'approved',
      profile_complete: isFeaturedProfileComplete(draft),
      updated_at: new Date().toISOString(),
    })
    .eq('listing_id', listingId)
  if (error) throw error
}

export async function setListingPublishTier(
  listingId: string,
  tier: 'basic' | 'featured_profile',
): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_managed_listings')
    .update({
      publish_tier: tier,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
  if (error) throw error
}
