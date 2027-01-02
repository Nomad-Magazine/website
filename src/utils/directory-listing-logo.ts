/** Shared listing-logo rules for owner edit + public add flows. */

export const LISTING_LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml'
export const LISTING_LOGO_HINT =
  'PNG, JPG or WebP, up to 2 MB after conversion. Your existing logo stays unless you upload a replacement. Logos appear on a black square — if yours is dark on a transparent background, use a version with a white or coloured background.'
export const LISTING_LOGO_INPUT_MAX_BYTES = 10 * 1024 * 1024
export const LISTING_LOGO_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
export const LISTING_LOGO_MAX_EDGE = 512

const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'])

/** Mirror of public.directory_clean_payload listing image rule (new uploads / changed logos). */
export const LISTING_LOGO_URL_RE =
  /^(https:\/\/[a-zA-Z0-9][^\s]+\.(?:webp|png|jpe?g|svg)|\/images\/[a-zA-Z0-9/_-]+\.(?:webp|png|jpe?g|svg)|storage:\/\/[a-zA-Z0-9/_-]+\.webp)$/

export function isAcceptedListingLogoMime(type: string): boolean {
  return ACCEPTED_MIME.has(String(type || '').toLowerCase())
}

export function isWebpLogoBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false
  const header = new TextDecoder('ascii').decode(bytes.slice(0, 12))
  return header.startsWith('RIFF') && header.slice(8) === 'WEBP'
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

export function shouldAcceptListingLogoUrl(
  image: string,
  previous?: { draft?: string | null; published?: string | null } | string | null,
): boolean {
  const value = String(image || '').trim()
  if (!value) return true
  if (previous !== undefined && isUnchangedListingLogo(value, previous)) return true
  return isAcceptedListingLogoUrl(value)
}

export function listingLogoValidationError(
  image: string,
  previous?: { draft?: string | null; published?: string | null } | string | null,
): string | null {
  if (shouldAcceptListingLogoUrl(image, previous)) return null
  return 'Enter a valid logo image (PNG, JPG or WebP).'
}
