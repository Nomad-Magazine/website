export type TestimonialStatus = 'pending' | 'approved' | 'rejected'

export type SiteTestimonial = {
  id: string
  author_name: string
  author_role: string
  company_name: string
  author_url: string
  quote: string
  status: TestimonialStatus
  created_at: string
  reviewed_at: string | null
  reviewed_by: string | null
}

export type ApprovedTestimonial = {
  id: string
  author_name: string
  author_role: string
  company_name: string
  author_url: string
  quote: string
  created_at: string
}

export type TestimonialSubmitInput = {
  author_name: string
  author_role: string
  company_name: string
  author_url: string
  quote: string
}

export const TESTIMONIAL_LIMITS = {
  author_name: { min: 2, max: 120 },
  author_role: { max: 160 },
  company_name: { max: 160 },
  author_url: { max: 500 },
  quote: { min: 40, max: 2000 },
} as const

/** Max submissions per hashed IP in a rolling 24h window. */
export const TESTIMONIAL_IP_DAILY_CAP = 5

const HTTP_URL_RE = /^https?:\/\/[^\s<>"']+$/i

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

export function safeAuthorUrl(value: string): string | null {
  const raw = value.trim()
  if (!raw) return ''
  if (raw.length > TESTIMONIAL_LIMITS.author_url.max) return null
  if (!HTTP_URL_RE.test(raw)) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

export function formatTestimonialTitle(role: string, company: string): string {
  const r = role.trim()
  const c = company.trim()
  if (r && c) return `${r.toUpperCase()} @ ${c.toUpperCase()}`
  if (r) return r.toUpperCase()
  if (c) return c.toUpperCase()
  return ''
}

export function testimonialRateLimited(ipToday: number): boolean {
  return ipToday >= TESTIMONIAL_IP_DAILY_CAP
}

/**
 * Validate a public submission body.
 * Honeypot field is `company_site` (hidden) — bots fill it; humans leave it empty.
 * Real optional link is `author_url`.
 */
export function validateTestimonialSubmitPayload(
  raw: unknown,
):
  | { ok: true; payload: TestimonialSubmitInput }
  | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, status: 400, error: 'Invalid request.' }
  const body = raw as Record<string, unknown>

  const honeypot = typeof body.company_site === 'string' ? body.company_site.trim() : ''
  if (honeypot) return { ok: false, status: 200, error: '' }

  const author_name = cleanText(body.author_name, TESTIMONIAL_LIMITS.author_name.max)
  const author_role = cleanText(body.author_role, TESTIMONIAL_LIMITS.author_role.max)
  const company_name = cleanText(body.company_name, TESTIMONIAL_LIMITS.company_name.max)
  const quote = cleanText(body.quote, TESTIMONIAL_LIMITS.quote.max)
  const authorUrlRaw = cleanText(body.author_url, TESTIMONIAL_LIMITS.author_url.max)

  if (author_name.length < TESTIMONIAL_LIMITS.author_name.min) {
    return { ok: false, status: 400, error: 'Enter your name.' }
  }
  if (quote.length < TESTIMONIAL_LIMITS.quote.min) {
    return { ok: false, status: 400, error: 'Write a little more so readers get the full story (at least 40 characters).' }
  }
  if (quote.length > TESTIMONIAL_LIMITS.quote.max) {
    return { ok: false, status: 400, error: 'Keep your testimonial under 2000 characters.' }
  }

  const author_url = safeAuthorUrl(authorUrlRaw)
  if (author_url === null) {
    return { ok: false, status: 400, error: 'Website or LinkedIn must be a valid http(s) URL.' }
  }

  return {
    ok: true,
    payload: {
      author_name,
      author_role,
      company_name,
      author_url,
      quote,
    },
  }
}

export function validateTestimonialAdminEdit(
  raw: Record<string, FormDataEntryValue | null>,
):
  | { ok: true; payload: TestimonialSubmitInput }
  | { ok: false; error: string } {
  const payload = {
    author_name: String(raw.author_name || ''),
    author_role: String(raw.author_role || ''),
    company_name: String(raw.company_name || ''),
    author_url: String(raw.author_url || ''),
    quote: String(raw.quote || ''),
    company_site: '',
  }
  const validated = validateTestimonialSubmitPayload(payload)
  if (!validated.ok) {
    return { ok: false, error: validated.error || 'Invalid testimonial.' }
  }
  return { ok: true, payload: validated.payload }
}
