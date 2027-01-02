/** Shared listing-logo rules for owner edit + public add flows. */

export const LISTING_LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml'
export const LISTING_LOGO_HINT =
  'PNG, JPG, WebP or SVG under 10 MB — we convert to WebP (max 2 MB). Your existing logo stays unless you upload a replacement. Logos appear on a black square; if yours is dark on a transparent background, use a version with a white or coloured background.'
export const LISTING_LOGO_INPUT_MAX_BYTES = 10 * 1024 * 1024
export const LISTING_LOGO_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
export const LISTING_LOGO_MAX_EDGE = 512

/** New / changed logos accepted by public.directory_clean_payload (WebP only). */
export const LISTING_LOGO_URL_RE =
  /^(https:\/\/[a-zA-Z0-9][^\s]+\.webp|\/images\/[a-zA-Z0-9/_-]+\.webp|storage:\/\/[a-zA-Z0-9/_-]+\.webp)$/

export type ListingLogoKind = 'png' | 'jpeg' | 'webp' | 'svg'

/** Detect real image bytes — never trust declared MIME alone. */
export function sniffListingLogoKind(bytes: Uint8Array): ListingLogoKind | null {
  if (bytes.byteLength >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png'
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  if (isWebpLogoBytes(bytes)) return 'webp'
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, Math.min(bytes.byteLength, 256))).trimStart()
  if (/^(<\?xml\b[\s\S]*?)?<svg[\s>]/i.test(head)) return 'svg'
  return null
}

export function isWebpLogoBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
}

export function isAcceptedListingLogoUrl(image: string): boolean {
  const value = String(image || '').trim()
  if (!value) return true
  return LISTING_LOGO_URL_RE.test(value)
}

/** Unchanged draft/published logos must never be blocked by format re-validation. */
export function isUnchangedListingLogo(
  image: string,
  previous: { draft?: string | null; published?: string | null } | string | null | undefined,
): boolean {
  const value = String(image || '').trim()
  if (!value) return false
  if (typeof previous === 'string' || previous == null) {
    return value === String(previous || '').trim()
  }
  const draft = String(previous.draft || '').trim()
  const published = String(previous.published || '').trim()
  return value === draft || value === published
}
