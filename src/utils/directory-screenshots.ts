import manifest from './directory-screenshots.json'

export type DirectoryScreenshotEntry = {
  file: string
  capturedAt: string
  website: string
  /** When true, capture refresh/retry must never overwrite or re-exclude this shot. */
  pinned?: boolean
}

const screenshots = manifest as Record<string, DirectoryScreenshotEntry>

export function getListingScreenshot(listingId: string): string | null {
  return screenshots[listingId]?.file ?? null
}