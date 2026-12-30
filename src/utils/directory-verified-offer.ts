import type Stripe from 'stripe'

/**
 * One-time "Verified 2027" post-confirm upsell (€39).
 * Inline price_data by default — no new Stripe Price env vars required.
 */

export const VERIFIED_PRODUCT_TYPE = 'directory_verified_2027'
export const VERIFIED_BADGE_YEAR = 2027
export const VERIFIED_BADGE_LABEL = `Verified ${VERIFIED_BADGE_YEAR}`
export const VERIFIED_PRIORITY_MONTHS = 6

export const DIRECTORY_VERIFIED_CONFIG = {
  amountCents: 3900,
  currency: 'eur' as const,
  badgeYear: VERIFIED_BADGE_YEAR,
  priorityMonths: VERIFIED_PRIORITY_MONTHS,
} as const

export type DirectoryVerifiedOrder = {
  id: string
  listing_id: string
  user_id: string
  stripe_session_id: string
  payment_intent: string | null
  amount: number
  currency: string
  status: 'paid' | 'refunded' | 'lapsed'
  verified_until: string
  created_at: string
  updated_at?: string
}

export const VERIFIED_OFFER_COPY = {
  heading: 'Want to stand out from unverified listings?',
  priceLine: 'Verified 2027 badge + 6 months of priority placement — €39 one-time',
  benefits: [
    'Subtle “Verified 2027” badge on your directory card',
    '6 months of priority placement above unverified and stale listings in your category',
    'One-time payment — no subscription, no auto-renewal',
  ] as const,
  finePrint:
    'One-time payment, no auto-renewal. Paid placements are labelled and follow editorial disclosure (rel="sponsored" on paid outbound links). No guaranteed SEO, indexing, ranking, or traffic.',
  button: 'Get Verified 2027 — €39',
  dismiss: 'No thanks',
  consolePaidFlash: 'Verified 2027 is active on your listing.',
  consoleCanceledFlash: 'Verified checkout was canceled. You can unlock it any time from the thank-you offer after confirming.',
} as const

export type DirectoryListingPriorityFlags = {
  sponsored?: boolean
  verified?: boolean
  title?: string
  /** Epoch ms for default sort among non-partner listings; null/undefined = no date. */
  publishedMs?: number | null
}

export function directoryListingPublishedMs(
  value: string | number | Date | null | undefined,
): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value))
  return Number.isFinite(ms) ? ms : null
}

function directoryEntryIsoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  return Number.isNaN(Date.parse(value)) ? null : value
}

/**
 * First-added / first-published date for default directory sort.
 * Never uses listing published_at (that is overwritten on every edit approval).
 *
 * Preference:
 * 1. SmartSuite first_created.on (legacy/original directory entry)
 * 2. managed first_published_at (set once on first approval; not bumped by edits)
 * 3. managed created_at (row birth / claim time)
 */
export function directoryEntryPublishAt(record: Record<string, unknown> | null | undefined): string | null {
  if (!record) return null
  const firstCreated = record.first_created
  if (firstCreated && typeof firstCreated === 'object' && firstCreated !== null && 'on' in firstCreated) {
    const on = directoryEntryIsoDate((firstCreated as { on?: unknown }).on)
    if (on) return on
  }
  const firstPublished = directoryEntryIsoDate(record.first_published_at)
  if (firstPublished) return firstPublished
  return directoryEntryIsoDate(record.created_at)
}

function directoryListingTitleCompare(a: DirectoryListingPriorityFlags, b: DirectoryListingPriorityFlags): number {
  return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' })
}

/**
 * Default directory order:
 * Sponsored/Featured → Verified → everyone else.
 * Within sponsored/verified: title A–Z (unchanged).
 * Within everyone else: newest first-added first; undated after dated; title tie-break.
 */
export function compareDirectoryListingPriority(
  a: DirectoryListingPriorityFlags,
  b: DirectoryListingPriorityFlags,
): number {
  const rank = (flags: DirectoryListingPriorityFlags) => {
    if (flags.sponsored) return 0
    if (flags.verified) return 1
    return 2
  }
  const aRank = rank(a)
  const bRank = rank(b)
  const diff = aRank - bRank
  if (diff !== 0) return diff
  if (aRank < 2) return directoryListingTitleCompare(a, b)

  const aMs = a.publishedMs == null || !Number.isFinite(a.publishedMs) ? null : a.publishedMs
  const bMs = b.publishedMs == null || !Number.isFinite(b.publishedMs) ? null : b.publishedMs
  if (aMs != null && bMs != null && aMs !== bMs) return bMs - aMs
  if (aMs != null && bMs == null) return -1
  if (aMs == null && bMs != null) return 1
  return directoryListingTitleCompare(a, b)
}

export function sortDirectoryEntriesByPriority<T extends { id: string; title: string; publishedAt?: string | null }>(
  entries: T[],
  options: {
    sponsoredIds?: ReadonlySet<string>
    verifiedIds?: ReadonlySet<string>
  } = {},
): T[] {
  const sponsoredIds = options.sponsoredIds ?? new Set<string>()
  const verifiedIds = options.verifiedIds ?? new Set<string>()
  return [...entries].sort((a, b) =>
    compareDirectoryListingPriority(
      {
        sponsored: sponsoredIds.has(a.id),
        verified: verifiedIds.has(a.id),
        title: a.title,
        publishedMs: directoryListingPublishedMs(a.publishedAt),
      },
      {
        sponsored: sponsoredIds.has(b.id),
        verified: verifiedIds.has(b.id),
        title: b.title,
        publishedMs: directoryListingPublishedMs(b.publishedAt),
      },
    ),
  )
}

export function isDirectoryVerifiedMetadata(metadata: Stripe.Metadata | null | undefined): boolean {
  return metadata?.product_type === VERIFIED_PRODUCT_TYPE
}

export function verifiedAmountCents(
  config: Pick<typeof DIRECTORY_VERIFIED_CONFIG, 'amountCents'> = DIRECTORY_VERIFIED_CONFIG,
): number {
  return config.amountCents
}

export function verifiedUntilFromPaidAt(
  paidAt: Date | string | number = new Date(),
  months: number = DIRECTORY_VERIFIED_CONFIG.priorityMonths,
): Date {
  const base = paidAt instanceof Date ? new Date(paidAt.getTime()) : new Date(paidAt)
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date()
    fallback.setUTCMonth(fallback.getUTCMonth() + months)
    return fallback
  }
  const result = new Date(base.getTime())
  result.setUTCMonth(result.getUTCMonth() + months)
  return result
}

export function isVerifiedOrderActive(
  order: Pick<DirectoryVerifiedOrder, 'status' | 'verified_until'> | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!order || order.status !== 'paid') return false
  const end = Date.parse(order.verified_until)
  if (Number.isNaN(end)) return false
  return end > nowMs
}

export function listingHasActiveVerified(
  orders: Array<Pick<DirectoryVerifiedOrder, 'status' | 'verified_until'> | null | undefined> | null | undefined,
  nowMs = Date.now(),
): boolean {
  return (orders ?? []).some((order) => isVerifiedOrderActive(order, nowMs))
}

export function listingEligibleForVerifiedCheckout(
  listing: {
    owner_id: string
    published: unknown
    owner_hidden?: boolean | null
    status?: string | null
  } | null | undefined,
  userId: string,
): { ok: true } | { ok: false; error: string; status: number } {
  if (!listing || listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  if (listing.owner_hidden) return { ok: false, error: 'Hidden listings cannot buy Verified.', status: 400 }
  if (listing.published == null) return { ok: false, error: 'Only live listings can buy Verified.', status: 400 }
  // Match directory_public_active_verified(): only approved listings appear as Verified.
  if (listing.status !== 'approved') {
    return { ok: false, error: 'Only approved listings can buy Verified.', status: 400 }
  }
  return { ok: true }
}

export function checkoutSessionMatchesVerifiedOwner(
  session: { metadata?: Stripe.Metadata | null } | null | undefined,
  userId: string,
  listingId: string,
): boolean {
  if (!session || !userId || !listingId) return false
  if (!isDirectoryVerifiedMetadata(session.metadata)) return false
  if (session.metadata?.user_id !== userId) return false
  if (session.metadata?.listing_id !== listingId) return false
  return true
}

export function isActiveVerifiedUniqueViolation(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: string }).message || '')
        : String(error ?? '')
  const details =
    error && typeof error === 'object' && 'details' in error ? String((error as { details?: string }).details || '') : ''
  return code === '23505' && /directory_verified_orders_one_active/i.test(message + details)
}

export function duplicateVerifiedRefundIdempotencyKey(sessionId: string): string {
  return `directory-verified-dup-refund:${sessionId}`
}

/** Stripe Checkout line item — always inline price_data (no new env Price IDs). */
export function verifiedCheckoutLineItem(options?: {
  amountCents?: number
  currency?: string
}): Stripe.Checkout.SessionCreateParams.LineItem {
  const amount = options?.amountCents ?? DIRECTORY_VERIFIED_CONFIG.amountCents
  const currency = options?.currency ?? DIRECTORY_VERIFIED_CONFIG.currency
  return {
    quantity: 1,
    price_data: {
      currency,
      unit_amount: amount,
      product_data: {
        name: 'Nomad Directory Verified 2027',
        description:
          'One-time Verified 2027 badge and 6 months of priority placement above unverified listings',
      },
    },
  }
}

export function verifiedBadgeLabel(
  order: Pick<DirectoryVerifiedOrder, 'status' | 'verified_until'> | null | undefined,
  nowMs = Date.now(),
): string | null {
  return isVerifiedOrderActive(order, nowMs) ? VERIFIED_BADGE_LABEL : null
}

/** Paid placement disclosure: sponsored Boost/Featured OR active Verified. */
export function directoryListingIsPaidPlacement(options: {
  sponsoredListing?: boolean
  verifiedListing?: boolean
}): boolean {
  return Boolean(options.sponsoredListing || options.verifiedListing)
}
