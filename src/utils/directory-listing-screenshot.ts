/** Shared listing website-screenshot rules for owner add + edit flows. */

export const LISTING_SCREENSHOT_ACCEPT = 'image/png,image/jpeg,image/webp'
export const LISTING_SCREENSHOT_HINT =
  "Upload a screenshot of your homepage or app (16:10 works best). Skip it and we'll capture one automatically. PNG, JPG or WebP under 10 MB — we convert to WebP (max 2 MB)."
export const LISTING_SCREENSHOT_INPUT_MAX_BYTES = 10 * 1024 * 1024
export const LISTING_SCREENSHOT_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
/** Matches Playwright capture viewport used for automatic Spotlight shots. */
export const LISTING_SCREENSHOT_WIDTH = 800
export const LISTING_SCREENSHOT_HEIGHT = 500

/**
 * Screenshots accepted by public.directory_clean_payload: WebP files uploaded to our own
 * storage only (storage://<owner>/<uuid>.webp). External https and /images paths are rejected.
 */
export const LISTING_SCREENSHOT_URL_RE = /^storage:\/\/[a-zA-Z0-9/_-]+\.webp$/

export type ListingScreenshotKind = 'png' | 'jpeg' | 'webp'

export function sniffListingScreenshotKind(bytes: Uint8Array): ListingScreenshotKind | null {
  if (bytes.byteLength >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png'
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  if (isWebpScreenshotBytes(bytes)) return 'webp'
  return null
}

export function isWebpScreenshotBytes(bytes: Uint8Array): boolean {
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

export function isAcceptedListingScreenshotUrl(screenshot: string): boolean {
  const value = String(screenshot || '').trim()
  if (!value) return true
  return LISTING_SCREENSHOT_URL_RE.test(value)
}

/** Unchanged draft/published screenshots skip format re-validation (storage ownership is still checked). */
export function isUnchangedListingScreenshot(
  screenshot: string,
  previous: { draft?: string | null; published?: string | null } | string | null | undefined,
): boolean {
  const value = String(screenshot || '').trim()
  if (!value) return false
  if (typeof previous === 'string' || previous == null) {
    return value === String(previous || '').trim()
  }
  const draft = String(previous.draft || '').trim()
  const published = String(previous.published || '').trim()
  return value === draft || value === published
}
