/**
 * Owner "still accurate" confirmation for live directory listings.
 * Server enforces ownership via directory_confirm_listing; this module is UI + client guards.
 */

export type ConfirmableListing = {
  id: string
  owner_id: string
  legacy_id?: string | null
  published: unknown | null
  last_confirmed_at?: string | null
  updated_at?: string | null
  created_at?: string | null
}

export type ConfirmGate =
  | { ok: true; listing: ConfirmableListing }
  | { ok: false; error: string; status: number }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Live listings (published payload present) may be confirmed by their owner. */
export function canConfirmListing(
  listing: ConfirmableListing | null | undefined,
  userId: string,
): ConfirmGate {
  if (!listing || !userId || listing.owner_id !== userId) {
    return { ok: false, error: 'Listing unavailable.', status: 403 }
  }
  if (listing.published == null) {
    return { ok: false, error: 'Only live listings can be confirmed.', status: 400 }
  }
  return { ok: true, listing }
}

export function assertListingConfirmAction(
  listing: ConfirmableListing | null | undefined,
  userId: string,
): ConfirmGate {
  return canConfirmListing(listing, userId)
}

/** Match deep-link ?confirm= against managed listing id or legacy SmartSuite id. */
export function listingMatchesConfirmParam(
  listing: Pick<ConfirmableListing, 'id' | 'legacy_id'>,
  confirmParam: string | null | undefined,
): boolean {
  const raw = String(confirmParam || '').trim()
  if (!raw) return false
  if (listing.id === raw) return true
  if (listing.legacy_id && listing.legacy_id === raw) return true
  return false
}

export function isListingConfirmId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim())
}

/** Prefer last confirmation; fall back to updated/created for admin staleness. */
export function listingFreshnessAt(
  listing: Pick<ConfirmableListing, 'last_confirmed_at' | 'updated_at' | 'created_at'>,
): string | null {
  return listing.last_confirmed_at || listing.updated_at || listing.created_at || null
}

export function listingIsStaleBefore(
  listing: Pick<ConfirmableListing, 'last_confirmed_at' | 'updated_at' | 'created_at'>,
  beforeIsoOrDate: string,
): boolean {
  const fresh = listingFreshnessAt(listing)
  if (!fresh) return true
  const before = new Date(beforeIsoOrDate)
  if (Number.isNaN(before.getTime())) return false
  return new Date(fresh).getTime() < before.getTime()
}

export function formatConfirmedOn(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const label = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  // Keep "Confirmed on …" even when the stamp is "today" so the UI state is obvious.
  void now
  return `Confirmed on ${label}`
}

/** Deep link used in owner emails: signed-in owners land on the listing confirm control. */
export function listingConfirmConsolePath(listingIdOrLegacyId: string): string {
  const id = String(listingIdOrLegacyId || '').trim()
  if (!id) return '/console/'
  return `/console/?confirm=${encodeURIComponent(id)}`
}

/** Post-login next URL for unsigned owners opening an email confirm link. */
export function listingConfirmSignInNext(listingIdOrLegacyId: string): string {
  return listingConfirmConsolePath(listingIdOrLegacyId)
}
