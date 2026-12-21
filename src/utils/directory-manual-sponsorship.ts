/**
 * Admin Featured / Sponsored cards — manual (comped/fixed) placements.
 * Stripe Boost stays in directory_sponsorships; review Featured months stay in directory_review_orders.
 */

export type ManualSponsorshipSource = 'manual' | 'stripe' | 'review'

export type FeaturedCardStatus = 'active' | 'scheduled' | 'expired' | 'ended'

export const DEFAULT_MANUAL_BADGE_LABEL = 'Featured'
export const DEFAULT_STRIPE_BADGE_LABEL = 'Sponsored'
export const DEFAULT_REVIEW_BADGE_LABEL = 'Featured'
export const BADGE_LABEL_PRESETS = ['Featured', 'Sponsored', 'Partner'] as const
/** Soft UI limit for the custom label field (DB allows 32). */
export const BADGE_LABEL_UI_MAX = 24
export const BADGE_LABEL_DB_MAX = 32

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
  badge_label: string
  editable: boolean
}

export type ManualSponsorshipRecord = {
  id: string
  listing_id: string | null
  legacy_id: string | null
  starts_at: string
  ends_at: string
  note?: string | null
  badge_label?: string | null
  ended_at?: string | null
  created_at?: string
  updated_at?: string
}

export type PublicActiveSponsorship = {
  listing_id: string
  badge_label: string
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

export function normalizeBadgeLabel(
  raw: string | null | undefined,
  fallback = DEFAULT_MANUAL_BADGE_LABEL,
): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return fallback
  return trimmed.slice(0, BADGE_LABEL_DB_MAX)
}

export function assertBadgeLabel(
  raw: string | null | undefined,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = String(raw ?? '').trim()
  if (value.length < 1 || value.length > BADGE_LABEL_DB_MAX) {
    return { ok: false, error: `Label must be 1–${BADGE_LABEL_DB_MAX} characters.` }
  }
  return { ok: true, value: value.slice(0, BADGE_LABEL_DB_MAX) }
}

export function resolvePublicBadgeLabel(
  raw: string | null | undefined,
  source: ManualSponsorshipSource = 'manual',
): string {
  const fallback =
    source === 'stripe'
      ? DEFAULT_STRIPE_BADGE_LABEL
      : source === 'review'
        ? DEFAULT_REVIEW_BADGE_LABEL
        : DEFAULT_MANUAL_BADGE_LABEL
  return normalizeBadgeLabel(raw, fallback)
}

/** End of current calendar month (UTC, last ms of that day). */
export function endOfMonthUtc(now = new Date()): Date {
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, lastDay, 23, 59, 59, 999))
}

export function addDaysUtc(from: Date, days: number): Date {
  const ms = from.getTime() + days * 24 * 60 * 60 * 1000
  return new Date(ms)
}

export type DurationPreset = '30' | '90' | 'eom' | 'custom'

export function endsAtForDurationPreset(
  startsAt: Date,
  preset: DurationPreset,
  customEndsAt?: Date | null,
): Date {
  if (preset === '30') return addDaysUtc(startsAt, 30)
  if (preset === '90') return addDaysUtc(startsAt, 90)
  if (preset === 'eom') {
    const eom = endOfMonthUtc(startsAt)
    return eom.getTime() > startsAt.getTime() ? eom : endOfMonthUtc(addDaysUtc(startsAt, 32))
  }
  if (customEndsAt && !Number.isNaN(customEndsAt.getTime())) return customEndsAt
  return defaultFeaturedEndsAt(startsAt)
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

/** Parse date or datetime-local admin form values into ISO start. */
export function formValueToStartIso(raw: string): string {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dateInputToStartIso(value)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    const ms = Date.parse(value.length === 16 ? `${value}:00.000Z` : value.endsWith('Z') ? value : `${value}Z`)
    if (Number.isNaN(ms)) return ''
    return new Date(ms).toISOString()
  }
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString()
}

/** Parse date or datetime-local admin form values into ISO end. */
export function formValueToEndIso(raw: string): string {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dateInputToEndIso(value)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    const ms = Date.parse(value.length === 16 ? `${value}:00.000Z` : value.endsWith('Z') ? value : `${value}Z`)
    if (Number.isNaN(ms)) return ''
    return new Date(ms).toISOString()
  }
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString()
}

export function isoToDatetimeLocalInput(value: string | null | undefined): string {
  if (!value) return ''
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString().slice(0, 16)
}

export function nowDatetimeLocalInput(now = new Date()): string {
  return now.toISOString().slice(0, 16)
}

export function defaultFeaturedEndsAtDatetimeLocal(now = new Date()): string {
  return defaultFeaturedEndsAt(now).toISOString().slice(0, 16)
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
    badge_label: resolvePublicBadgeLabel(options.row.badge_label, 'manual'),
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
    badge_label: DEFAULT_STRIPE_BADGE_LABEL,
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
    badge_label: DEFAULT_REVIEW_BADGE_LABEL,
    editable: false,
  }
}

export function publicSponsorshipBadgeMap(
  rows: Array<{ listing_id?: string | null; badge_label?: string | null }>,
): Map<string, string> {
  const map = new Map<string, string>()
  for (const row of rows) {
    const id = String(row.listing_id || '').trim()
    if (!id) continue
    map.set(id, resolvePublicBadgeLabel(row.badge_label, 'manual'))
  }
  return map
}

export function featuredOptionLabel(option: FeaturedListingOption): string {
  const bits = [option.title]
  if (option.category) bits.push(option.category)
  if (option.legacy_id) bits.push(`legacy ${option.legacy_id}`)
  else if (option.managed_id) bits.push(option.managed_id.slice(0, 8))
  return bits.join(' · ')
}
