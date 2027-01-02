import manifest from './directory-screenshots.json'

export type DirectoryScreenshotEntry = {
  file: string
  capturedAt: string
  website: string
  /** When true, capture refresh/retry must never overwrite or re-exclude this shot. */
  pinned?: boolean
}

const screenshots = manifest as Record<string, DirectoryScreenshotEntry>

/** Automatic CI-captured Spotlight shot path, or null when missing. */
export function getListingScreenshot(listingId: string): string | null {
  return screenshots[listingId]?.file ?? null
}

/**
 * Display precedence for listing cards:
 * 1) owner-uploaded screenshot URL (already public / resolved by the caller)
 * 2) automatic capture
 * 3) null → callers fall back to logo
 */
export function resolveListingCardScreenshot(
  listingId: string,
  ownerScreenshot?: string | null,
): string | null {
  const owner = String(ownerScreenshot || '').trim()
  if (owner) return owner
  return getListingScreenshot(listingId)
}