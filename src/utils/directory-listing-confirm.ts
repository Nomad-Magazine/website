/**
 * Owner "still accurate" confirmation for live directory listings.
 * Server enforces ownership via directory_confirm_listing; this module is UI + client guards.
 */

export type ConfirmableListing = {
  id: string
  owner_id: string
  legacy_id?: string | null
  /** True when this managed row was claimed from directory_legacy_claims (not a console submission). */
  claimed_from_legacy?: boolean | null
  /** Original claim payload when known; used to detect post-claim content edits. */
  claim_payload?: unknown
  draft?: unknown | null
  published: unknown | null
  last_confirmed_at?: string | null
  updated_at?: string | null
  created_at?: string | null
  version?: number | null
}

export type ConfirmGate =
  | { ok: true; listing: ConfirmableListing }
  | { ok: false; error: string; status: number }

export type AdminFreshnessRow = {
  row_key: string
  source: 'managed' | 'legacy_unclaimed' | string
  managed_id: string | null
  legacy_id: string | null
  title: string
  category: string
  contact_email: string
  claimed: boolean
  status: string
  version: number
  last_confirmed_at: string | null
  updated_at: string | null
  created_at: string | null
  freshness_at: string | null
  /** Present after 20261218000003; true when row is tied to directory_legacy_claims. */
  claimed_from_legacy?: boolean | null
  claim_payload?: unknown
}

/** Listing fields that count as a real content edit (image excluded — logo path rewrites). */
export const LISTING_CONTENT_SIGNATURE_KEYS = [
  'title',
  'description',
  'website',
  'category',
  'location',
  'special_offer',
] as const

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

/** True when the owner has draft changes vs the live published payload. */
export function listingDraftDiffersFromPublished(draft: unknown, published: unknown): boolean {
  if (published == null) return draft != null
  try {
    return JSON.stringify(draft ?? null) !== JSON.stringify(published ?? null)
  } catch {
    return draft !== published
  }
}

/** Mirrors public.directory_listing_content_signature — ignores image / logo path rewrites. */
export function listingContentSignature(payload: unknown): Record<string, string> {
  const obj =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {}
  const out: Record<string, string> = {}
  for (const key of LISTING_CONTENT_SIGNATURE_KEYS) {
    out[key] = String(obj[key] ?? '').trim()
  }
  return out
}

/** True when content fields differ (logo-only path changes do not count). */
export function listingContentDiffers(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(listingContentSignature(a)) !== JSON.stringify(listingContentSignature(b))
  } catch {
    return a !== b
  }
}

/**
 * Freshness for managed rows (mirrors directory_admin_listing_freshness).
 * - Console / add-listing (not in directory_legacy_claims): coalesce(confirm, updated, created).
 * - Claimed legacy: claim-time and hide/review version bumps do NOT count — only last_confirmed_at,
 *   a pending draft edit, or a real content edit vs the original claim payload (image ignored).
 */
export function listingFreshnessAt(
  listing: Pick<
    ConfirmableListing,
    | 'legacy_id'
    | 'claimed_from_legacy'
    | 'claim_payload'
    | 'draft'
    | 'published'
    | 'last_confirmed_at'
    | 'updated_at'
    | 'created_at'
  >,
): string | null {
  if (listing.last_confirmed_at) return listing.last_confirmed_at

  const claimedLegacy = listing.claimed_from_legacy === true
  if (claimedLegacy) {
    if (listingDraftDiffersFromPublished(listing.draft, listing.published)) {
      return listing.updated_at || null
    }
    if (listing.claim_payload != null && listingContentDiffers(listing.published, listing.claim_payload)) {
      return listing.updated_at || null
    }
    return null
  }

  // New console listings may still have a SmartSuite legacy_id — that alone is not a legacy claim.
  return listing.updated_at || listing.created_at || null
}

export function adminFreshnessAt(
  row: Pick<
    AdminFreshnessRow,
    | 'freshness_at'
    | 'source'
    | 'last_confirmed_at'
    | 'updated_at'
    | 'created_at'
    | 'legacy_id'
    | 'claimed'
    | 'claimed_from_legacy'
    | 'claim_payload'
  > & { draft?: unknown; published?: unknown },
): string | null {
  if (row.freshness_at) return row.freshness_at
  if (row.source === 'legacy_unclaimed' || row.claimed === false) return null
  return listingFreshnessAt({
    legacy_id: row.legacy_id,
    claimed_from_legacy: row.claimed_from_legacy === true,
    claim_payload: row.claim_payload,
    draft: row.draft,
    published: row.published,
    last_confirmed_at: row.last_confirmed_at,
    updated_at: row.updated_at,
    created_at: row.created_at,
  })
}

export function listingIsStaleBefore(
  listing: Pick<
    ConfirmableListing,
    | 'legacy_id'
    | 'claimed_from_legacy'
    | 'claim_payload'
    | 'draft'
    | 'published'
    | 'last_confirmed_at'
    | 'updated_at'
    | 'created_at'
  >,
  beforeIsoOrDate: string,
): boolean {
  const fresh = listingFreshnessAt(listing)
  if (!fresh) return true
  const before = new Date(beforeIsoOrDate)
  if (Number.isNaN(before.getTime())) return false
  return new Date(fresh).getTime() < before.getTime()
}

export function adminRowIsStaleBefore(row: AdminFreshnessRow, beforeIsoOrDate: string): boolean {
  const fresh = adminFreshnessAt(row)
  if (!fresh) return true
  const before = new Date(beforeIsoOrDate)
  if (Number.isNaN(before.getTime())) return false
  return new Date(fresh).getTime() < before.getTime()
}

/**
 * Split admin stale-freshness rows into claimed/managed vs unclaimed legacy.
 * Uses `claimed` (true for managed/claimed; false for legacy_unclaimed). Preserves input order.
 */
export function groupAdminStaleFreshnessRows<T extends Pick<AdminFreshnessRow, 'claimed'>>(
  rows: readonly T[],
): { claimed: T[]; unclaimed: T[] } {
  const claimed: T[] = []
  const unclaimed: T[] = []
  for (const row of rows) {
    if (row.claimed) claimed.push(row)
    else unclaimed.push(row)
  }
  return { claimed, unclaimed }
}

export function isCoworkingOrColivingCategory(category: string | null | undefined): boolean {
  const value = String(category || '').trim().toLowerCase()
  return value === 'coworking' || value === 'coliving'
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
