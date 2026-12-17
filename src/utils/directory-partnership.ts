/**
 * Console partnership feed helpers: payload validation, expiry, outbound link rels, intro validation.
 * Pure functions — safe for bun tests without Cloudflare bindings.
 */

export const PARTNERSHIP_TTL_DAYS = 90
export const PARTNERSHIP_SOON_DAYS = 14

export type PartnershipInviteType = 'barter' | 'affiliate'

export type PartnershipPayload = {
  type: PartnershipInviteType
  headline: string
  offer: string
  looking_for: string
  commission: string
  url: string
}

export type MemberPartnership = {
  id: string
  listing_id: string
  listing_title: string
  category: string
  image: string
  payload: PartnershipPayload
  published_at: string
  expires_at: string
  is_own?: boolean
  is_new?: boolean
}

/** @deprecated Use MemberPartnership — kept as alias for older call sites. */
export type PublicPartnership = MemberPartnership

export type PartnershipIntroPayload = {
  post_id: string
  name: string
  company: string
  message: string
  website?: string
}

const EMAIL_RE = /[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i
const HANDLE_RE = /(telegram|t\.me\/|whatsapp|wa\.me\/|@[a-z0-9_]{3,})/i
const PHONE_RE = /(\+?[0-9][\d\s().\-]{6,}[0-9])/
const HTTPS_RE = /^https:\/\/[a-zA-Z0-9][^\s]*$/
const EMAIL_VALID = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function partnershipRejectsContact(value: string): boolean {
  const text = String(value || '')
  return EMAIL_RE.test(text) || HANDLE_RE.test(text) || PHONE_RE.test(text)
}

export function partnershipExpiresAt(publishedAt: string | Date): Date {
  const start = publishedAt instanceof Date ? publishedAt.getTime() : new Date(publishedAt).getTime()
  return new Date(start + PARTNERSHIP_TTL_DAYS * 24 * 60 * 60 * 1000)
}

export function partnershipIsExpired(publishedAt: string | Date | null | undefined, now = Date.now()): boolean {
  if (!publishedAt) return true
  return partnershipExpiresAt(publishedAt).getTime() <= now
}

export function partnershipIsLive(
  status: string,
  publishedAt: string | Date | null | undefined,
  now = Date.now(),
): boolean {
  if (status === 'pending') return true
  if (status === 'approved' && publishedAt && !partnershipIsExpired(publishedAt, now)) return true
  return false
}

export function partnershipSoonExpiring(
  status: string,
  publishedAt: string | Date | null | undefined,
  now = Date.now(),
): boolean {
  if (status !== 'approved' || !publishedAt || partnershipIsExpired(publishedAt, now)) return false
  const expires = partnershipExpiresAt(publishedAt).getTime()
  return expires - now <= PARTNERSHIP_SOON_DAYS * 24 * 60 * 60 * 1000
}

export function partnershipCanRenew(
  status: string,
  publishedAt: string | Date | null | undefined,
  now = Date.now(),
): boolean {
  if (status !== 'approved' || !publishedAt) return false
  return partnershipIsExpired(publishedAt, now) || partnershipSoonExpiring(status, publishedAt, now)
}

/** Outbound rel for partnership feed links. Affiliate signup → sponsored; barter → ugc nofollow. */
export function partnershipOutboundRel(type: PartnershipInviteType): string {
  if (type === 'affiliate') return 'sponsored ugc noopener noreferrer'
  return 'ugc nofollow noopener noreferrer'
}

export function filterMemberPartnerships(
  rows: MemberPartnership[],
  options: { type?: string; category?: string; now?: number } = {},
): MemberPartnership[] {
  const now = options.now ?? Date.now()
  const type = (options.type || 'all').toLowerCase()
  const category = (options.category || 'all').trim().toLowerCase()
  return rows.filter((row) => {
    if (!row.published_at || partnershipIsExpired(row.published_at, now)) return false
    const inviteType = String(row.payload?.type || '').toLowerCase()
    if (type !== 'all' && inviteType !== type) return false
    if (category !== 'all' && String(row.category || '').toLowerCase() !== category) return false
    return true
  })
}

/** @deprecated Use filterMemberPartnerships. */
export const filterPublicPartnerships = filterMemberPartnerships

/** Mirror of SQL directory_is_member (admins always; else owns a published listing). */
export function isDirectoryMember(options: {
  isAdmin: boolean
  listings: Array<{ published: unknown | null }>
}): boolean {
  if (options.isAdmin) return true
  return options.listings.some((listing) => listing.published != null)
}

/** Nav badge label: hide at 0, cap display at 9+. */
export function formatPartnershipUnreadBadge(count: number): string | null {
  const n = Math.max(0, Math.floor(Number(count) || 0))
  if (n <= 0) return null
  if (n > 9) return '9+'
  return String(n)
}

/** Mark feed items newer than the member's last_seen cursor (excluding own posts). */
export function isPartnershipNewForVisit(
  row: Pick<MemberPartnership, 'published_at' | 'is_own'>,
  lastSeenAt: string | null | undefined,
): boolean {
  if (row.is_own) return false
  if (!row.published_at) return false
  if (!lastSeenAt) return true
  return new Date(row.published_at).getTime() > new Date(lastSeenAt).getTime()
}

/** Private listing contact name for intro prefill (never shown publicly). */
export function listingContactName(listing: {
  contact_first_name?: string | null
  contact_last_name?: string | null
}): string {
  const first = String(listing.contact_first_name || '').trim()
  const last = String(listing.contact_last_name || '').trim()
  return [first, last].filter(Boolean).join(' ').trim()
}

export function requesterNameFromListings(
  listings: Array<{
    published?: unknown | null
    contact_first_name?: string | null
    contact_last_name?: string | null
  }>,
): string {
  const published = listings.filter((listing) => listing.published != null)
  for (const listing of published.length ? published : listings) {
    const name = listingContactName(listing)
    if (name.length >= 2) return name.slice(0, 120)
  }
  return ''
}

export function daysAgoLabel(publishedAt: string, now = Date.now()): string {
  const ms = now - new Date(publishedAt).getTime()
  const days = Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)))
  if (days === 0) return 'Posted today'
  if (days === 1) return 'Posted 1 day ago'
  return `Posted ${days} days ago`
}

export type CleanPartnershipResult =
  | { ok: true; payload: PartnershipPayload }
  | { ok: false; error: string }

/** Mirror of SQL directory_clean_payload for kind=partnership (unit-testable). */
export function cleanPartnershipPayload(raw: Record<string, unknown>): CleanPartnershipResult {
  const pick = (key: string) => String(raw[key] ?? '').trim()
  const type = pick('type') as PartnershipInviteType
  if (type !== 'barter' && type !== 'affiliate') return { ok: false, error: 'Choose barter or affiliate' }
  const headline = pick('headline')
  const offer = pick('offer')
  const looking_for = pick('looking_for')
  const commission = pick('commission')
  const url = pick('url')
  if (headline.length < 10 || headline.length > 90) return { ok: false, error: 'Headline must be 10–90 characters' }
  if (offer.length < 20 || offer.length > 600) return { ok: false, error: 'Offer must be 20–600 characters' }
  if (partnershipRejectsContact(headline) || partnershipRejectsContact(offer)) {
    return { ok: false, error: 'Leave contact details out of the post. Replies come through the intro form.' }
  }
  if (type === 'barter') {
    if (looking_for.length < 20 || looking_for.length > 400) {
      return { ok: false, error: 'Say what you are looking for (20–400 characters)' }
    }
    if (partnershipRejectsContact(looking_for)) {
      return { ok: false, error: 'Leave contact details out of the post. Replies come through the intro form.' }
    }
  } else if (commission.length < 2 || commission.length > 120) {
    return { ok: false, error: 'Commission must be 2–120 characters' }
  }
  if (url && !HTTPS_RE.test(url)) return { ok: false, error: 'Use an HTTPS link' }
  return {
    ok: true,
    payload: {
      type,
      headline,
      offer,
      looking_for: type === 'barter' ? looking_for : '',
      commission: type === 'affiliate' ? commission : '',
      url,
    },
  }
}

export function validatePartnershipIntroPayload(
  raw: unknown,
): { ok: true; payload: PartnershipIntroPayload } | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, status: 400, error: 'Invalid request.' }
  const body = raw as Record<string, unknown>
  // Honeypot: bots fill "website"; humans leave it empty.
  const honeypot = typeof body.website === 'string' ? body.website.trim() : ''
  if (honeypot) return { ok: false, status: 200, error: '' }

  const post_id = typeof body.post_id === 'string' ? body.post_id.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const company = typeof body.company === 'string' ? body.company.trim() : ''
  const message = typeof body.message === 'string' ? body.message.trim() : ''

  if (!UUID_RE.test(post_id)) return { ok: false, status: 400, error: 'Invalid request.' }
  if (name.length < 2 || name.length > 120) return { ok: false, status: 400, error: 'Enter your name.' }
  if (company.length > 200) return { ok: false, status: 400, error: 'Company or website is too long.' }
  if (message.length < 20 || message.length > 1000) {
    return { ok: false, status: 400, error: 'Message must be 20–1000 characters.' }
  }
  return { ok: true, payload: { post_id, name, company, message } }
}

export function bindRequesterEmail(accountEmail: string | null | undefined): string | null {
  const email = String(accountEmail || '').trim().toLowerCase()
  if (!EMAIL_VALID.test(email) || email.length > 254) return null
  return email
}

export const INTRO_IP_DAILY_CAP = 5
export const INTRO_EMAIL_PER_POST_CAP = 3

export function introRateLimited(counts: { ipToday: number; emailOnPost: number }): boolean {
  return counts.ipToday >= INTRO_IP_DAILY_CAP || counts.emailOnPost >= INTRO_EMAIL_PER_POST_CAP
}

export function buildPartnershipIntroEmail(options: {
  headline: string
  listingTitle: string
  inviteType: PartnershipInviteType
  requesterName: string
  requesterEmail: string
  requesterCompany: string
  message: string
  consoleUrl: string
}): { subject: string; html: string; text: string } {
  const { escapeHtml } = requireEscape()
  const headline = options.headline.trim() || 'Partnership invite'
  const subject = `Partnership intro: ${headline}`
  const companyLine = options.requesterCompany.trim()
    ? `Company / website: ${options.requesterCompany.trim()}`
    : 'Company / website: (not provided)'
  const typeLabel = options.inviteType === 'affiliate' ? 'Affiliate' : 'Barter'
  const text = `You received a partnership intro from a Nomad Directory member.

Listing: ${options.listingTitle}
Invite: ${typeLabel} — ${headline}

From: ${options.requesterName}
Email: ${options.requesterEmail}
${companyLine}

Message:
${options.message}

Reply to this email to respond directly.
Manage invites: ${options.consoleUrl}

— Nomad Magazine`
  const html = `<p>You received a partnership intro from a Nomad Directory member.</p>
<p><strong>Listing:</strong> ${escapeHtml(options.listingTitle)}<br />
<strong>Invite:</strong> ${escapeHtml(typeLabel)} — ${escapeHtml(headline)}</p>
<p><strong>From:</strong> ${escapeHtml(options.requesterName)}<br />
<strong>Email:</strong> ${escapeHtml(options.requesterEmail)}<br />
<strong>Company / website:</strong> ${escapeHtml(companyLine.replace(/^Company \/ website:\s*/, '') || '(not provided)')}</p>
<p><strong>Message:</strong></p>
<p style="white-space:pre-wrap">${escapeHtml(options.message)}</p>
<p>Reply to this email to respond directly.<br />
<a href="${escapeHtml(options.consoleUrl)}">Manage invites</a></p>
<p>— Nomad Magazine</p>`
  return { subject, html, text }
}

function requireEscape(): { escapeHtml: (value: string) => string } {
  // Local copy so this module stays free of Cloudflare worker imports in tests.
  return {
    escapeHtml(value: string) {
      return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
    },
  }
}
