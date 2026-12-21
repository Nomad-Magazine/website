import type { ListingPayload, WorkspaceListing } from './directory-workspace'

export type VisibilityAction = 'hide' | 'show'

export type VisibilityListing = Pick<
  WorkspaceListing,
  'id' | 'owner_id' | 'published' | 'version' | 'status'
> & {
  owner_hidden?: boolean | null
  draft?: ListingPayload
  legacy_id?: string | null
}

export function isListingOwnerHidden(listing: Pick<VisibilityListing, 'owner_hidden'>): boolean {
  return Boolean(listing.owner_hidden)
}

/** Live in the public directory sense: has a published payload and is not owner-hidden. */
export function isListingPubliclyVisible(listing: Pick<VisibilityListing, 'published' | 'owner_hidden'>): boolean {
  return Boolean(listing.published) && !isListingOwnerHidden(listing)
}

export function canHideListing(listing: VisibilityListing, userId: string): { ok: true } | { ok: false; error: string; status: number } {
  if (!userId || listing.owner_id !== userId) {
    return { ok: false, error: 'Listing unavailable.', status: 403 }
  }
  if (!listing.published) {
    return { ok: false, error: 'Only published listings can be hidden.', status: 400 }
  }
  if (isListingOwnerHidden(listing)) {
    return { ok: false, error: 'This listing is already hidden.', status: 409 }
  }
  return { ok: true }
}

export function canShowListing(listing: VisibilityListing, userId: string): { ok: true } | { ok: false; error: string; status: number } {
  if (!userId || listing.owner_id !== userId) {
    return { ok: false, error: 'Listing unavailable.', status: 403 }
  }
  if (!listing.published) {
    return { ok: false, error: 'This listing has no published version to restore.', status: 400 }
  }
  if (!isListingOwnerHidden(listing)) {
    return { ok: false, error: 'This listing is already visible.', status: 409 }
  }
  return { ok: true }
}

export function assertListingVisibilityAction(
  listing: VisibilityListing | null | undefined,
  userId: string,
  action: VisibilityAction,
): { ok: true; listing: VisibilityListing } | { ok: false; error: string; status: number } {
  if (!listing) return { ok: false, error: 'Listing unavailable.', status: 403 }
  const check = action === 'hide' ? canHideListing(listing, userId) : canShowListing(listing, userId)
  if (!check.ok) return check
  return { ok: true, listing }
}

export function parseVisibilityAction(value: unknown): VisibilityAction | null {
  if (value === 'hide' || value === 'show') return value
  return null
}

export function listingTitleForVisibility(listing: Pick<VisibilityListing, 'published' | 'draft'>): string {
  return listing.published?.title?.trim() || listing.draft?.title?.trim() || 'Your listing'
}

/** Drop cache/managed rows whose public id is owner-hidden (request-time, before CI/SmartSuite sync). */
export function excludeHiddenDirectoryRecords<T extends { id?: unknown }>(
  records: T[],
  hiddenIds: Iterable<string>,
): T[] {
  const hidden = hiddenIds instanceof Set ? hiddenIds : new Set(Array.from(hiddenIds).map(String))
  if (!hidden.size) return records
  return records.filter((record) => !hidden.has(String(record.id ?? '')))
}

/** Admin Approve must not flip SmartSuite published on when the owner still has the listing hidden. */
export function approveSyncPublishedFlag(ownerHidden?: boolean | null): boolean {
  return !ownerHidden
}

export function formatBoostPeriodEndNote(periodEndIso: string, nowMs = Date.now()): string | null {
  const end = Date.parse(periodEndIso)
  if (Number.isNaN(end) || end <= nowMs) return null
  const date = new Date(end).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return `Your Featured spot stays active until ${date}, then ends. Show again does not restart it.`
}
