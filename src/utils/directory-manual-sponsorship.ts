/**
 * Admin Featured / Sponsored cards — manual (comped/fixed) placements.
 * Stripe Boost stays in directory_sponsorships; review Featured months stay in directory_review_orders.
 */

export type ManualSponsorshipSource = 'manual' | 'stripe' | 'review'

export type FeaturedCardStatus = 'active' | 'scheduled' | 'expired' | 'ended'

export type FeaturedCardRow = {
  id: string
  listing_id: string | null
  legacy_id: string | null
  public_id: string
  title: string
  category: string
  source: ManualSponsorshipSource
  status: FeaturedCardStatus
  starts_at: string
  ends_at: string
  note: string
  editable: boolean
}

export type ManualSponsorshipRecord = {
  id: string
  listing_id: string | null
  legacy_id: string | null
  starts_at: string
  ends_at: string
  note?: string | null
  ended_at?: string | null
  created_at?: string
  updated_at?: string
}

export type FeaturedListingOption = {
  option_key: string
  managed_id: string | null
  legacy_id: string | null
  title: string
  category: string
  source: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** End of the next calendar quarter (UTC, last ms of that day). */
export function defaultFeaturedEndsAt(now = new Date()): Date {
  const month = now.getUTCMonth()
  const year = now.getUTCFullYear()
  const currentQuarter = Math.floor(month / 3)
  const nextQuarter = currentQuarter + 1
  const endYear = year + Math.floor(nextQuarter / 4)
  const endQuarter = nextQuarter % 4
  const endMonth = endQuarter * 3 + 2
  const lastDay = new Date(Date.UTC(endYear, endMonth + 1, 0)).getUTCDate()
  return new Date(Date.UTC(endYear, endMonth, lastDay, 23, 59, 59, 999))
}

export function defaultFeaturedEndsAtInputValue(now = new Date()): string {
  return defaultFeaturedEndsAt(now).toISOString().slice(0, 10)
}

export function featuredCardStatus(
  row: {
    starts_at: string
    ends_at: string
    ended_at?: string | null
  },
  nowMs = Date.now(),
): FeaturedCardStatus {
  if (row.ended_at) {
    const ended = Date.parse(row.ended_at)
    if (!Number.isNaN(ended)) return 'ended'
  }
  const start = Date.parse(row.starts_at)
  const end = Date.parse(row.ends_at)
  if (Number.isNaN(start) || Number.isNaN(end)) return 'expired'
  if (start > nowMs) return 'scheduled'
  if (end <= nowMs) return 'expired'
  return 'active'
}

export function featuredCardStatusLabel(status: FeaturedCardStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'scheduled':
      return 'Scheduled'
    case 'expired':
      return 'Expired'
    case 'ended':
      return 'Ended'
  }
}

export function featuredSourceLabel(source: ManualSponsorshipSource): string {
  switch (source) {
    case 'manual':
      return 'Manual / Fixed'
    case 'stripe':
      return 'Stripe'
    case 'review':
      return 'Review bundle'
  }
}

export function publicListingId(options: {
  listing_id?: string | null
  legacy_id?: string | null
}): string {
  const legacy = String(options.legacy_id || '').trim()
  if (legacy) return legacy
  return String(options.listing_id || '').trim()
}

export function isManualSponsorshipEditable(
  source: ManualSponsorshipSource,
  status: FeaturedCardStatus,
): boolean {
  if (source !== 'manual') return false
  return status === 'active' || status === 'scheduled'
}

/** Keep recently expired/ended rows for ~90 days in the admin list. */
export function shouldShowFeaturedCardInAdmin(
  row: { starts_at?: string; ends_at: string; ended_at?: string | null },
  nowMs = Date.now(),
  retainMs = 90 * 24 * 60 * 60 * 1000,
): boolean {
  const status = featuredCardStatus(
    {
      starts_at: row.starts_at || row.ends_at,
      ends_at: row.ends_at,
      ended_at: row.ended_at,
    },
    nowMs,
  )
  if (status === 'active' || status === 'scheduled') return true
  const closedAt = Date.parse(row.ended_at || row.ends_at)
  if (Number.isNaN(closedAt)) return false
  return nowMs - closedAt <= retainMs
}

export function parseFeaturedOptionKey(optionKey: string): {
  listing_id: string | null
  legacy_id: string | null
} {
  const raw = String(optionKey || '').trim()
  if (raw.startsWith('managed:')) {
    const id = raw.slice('managed:'.length)
    return { listing_id: UUID_RE.test(id) ? id : null, legacy_id: null }
  }
  if (raw.startsWith('legacy:')) {
    const id = raw.slice('legacy:'.length).trim()
    return { listing_id: null, legacy_id: id || null }
  }
  if (UUID_RE.test(raw)) return { listing_id: raw, legacy_id: null }
  if (raw) return { listing_id: null, legacy_id: raw }
  return { listing_id: null, legacy_id: null }
}

export function assertManualSponsorshipDates(
  startsAt: string,
  endsAt: string,
): { ok: true } | { ok: false; error: string } {
  const start = Date.parse(startsAt)
  const end = Date.parse(endsAt)
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return { ok: false, error: 'Start and end dates are required.' }
  }
  if (end <= start) {
    return { ok: false, error: 'End date must be after start date.' }
  }
  return { ok: true }
}

export function dateInputToStartIso(dateValue: string): string {
  const day = String(dateValue || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  return `${day}T00:00:00.000Z`
}

export function dateInputToEndIso(dateValue: string): string {
  const day = String(dateValue || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  return `${day}T23:59:59.999Z`
}

export function isoToDateInput(value: string | null | undefined): string {
  if (!value) return ''
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString().slice(0, 10)
}

export function compareFeaturedCards(a: FeaturedCardRow, b: FeaturedCardRow): number {
  const rank = (status: FeaturedCardStatus) => {
    if (status === 'active') return 0
    if (status === 'scheduled') return 1
    if (status === 'expired') return 2
    return 3
  }
  const byStatus = rank(a.status) - rank(b.status)
  if (byStatus) return byStatus
  return Date.parse(b.ends_at) - Date.parse(a.ends_at)
}

export function buildManualFeaturedCard(options: {
  row: ManualSponsorshipRecord
  title: string
  category: string
  nowMs?: number
}): FeaturedCardRow {
  const status = featuredCardStatus(options.row, options.nowMs)
  return {
    id: options.row.id,
    listing_id: options.row.listing_id,
    legacy_id: options.row.legacy_id,
    public_id: publicListingId(options.row),
    title: options.title,
    category: options.category,
    source: 'manual',
    status,
    starts_at: options.row.starts_at,
    ends_at: options.row.ends_at,
    note: String(options.row.note || ''),
    editable: isManualSponsorshipEditable('manual', status),
  }
}

export function buildStripeFeaturedCard(options: {
  listing_id: string
  legacy_id?: string | null
  title: string
  category: string
  status: string
  current_period_end: string
  created_at?: string
  nowMs?: number
}): FeaturedCardRow {
  const nowMs = options.nowMs ?? Date.now()
  const end = options.current_period_end
  const start = options.created_at || end
  const active =
    (options.status === 'active' || options.status === 'trialing') && Date.parse(end) > nowMs
  const status: FeaturedCardStatus = active
    ? 'active'
    : Date.parse(end) > nowMs
      ? 'scheduled'
      : options.status === 'canceled' || options.status === 'canceled_over_cap'
        ? 'ended'
        : 'expired'
  return {
    id: `stripe:${options.listing_id}`,
    listing_id: options.listing_id,
    legacy_id: options.legacy_id ?? null,
    public_id: publicListingId({ listing_id: options.listing_id, legacy_id: options.legacy_id }),
    title: options.title,
    category: options.category,
    source: 'stripe',
    status,
    starts_at: start,
    ends_at: end,
    note: '',
    editable: false,
  }
}

export function buildReviewFeaturedCard(options: {
  id: string
  listing_id: string
  legacy_id?: string | null
  title: string
  category: string
  featured_until: string
  created_at?: string
  nowMs?: number
}): FeaturedCardRow {
  const nowMs = options.nowMs ?? Date.now()
  const end = options.featured_until
  const start = options.created_at || end
  const status: FeaturedCardStatus = Date.parse(end) > nowMs ? 'active' : 'expired'
  return {
    id: `review:${options.id}`,
    listing_id: options.listing_id,
    legacy_id: options.legacy_id ?? null,
    public_id: publicListingId({ listing_id: options.listing_id, legacy_id: options.legacy_id }),
    title: options.title,
    category: options.category,
    source: 'review',
    status,
    starts_at: start,
    ends_at: end,
    note: '',
    editable: false,
  }
}

export function featuredOptionLabel(option: FeaturedListingOption): string {
  const bits = [option.title]
  if (option.category) bits.push(option.category)
  if (option.legacy_id) bits.push(`legacy ${option.legacy_id}`)
  else if (option.managed_id) bits.push(option.managed_id.slice(0, 8))
  return bits.join(' · ')
}
