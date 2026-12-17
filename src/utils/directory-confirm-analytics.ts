/**
 * GA4 event for owner listing confirmation. No PII.
 */

export type DirectoryConfirmEvent = 'directory_listing_confirmed'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

/** Fire a GA4 event when gtag is available; never throw. */
export function trackDirectoryListingConfirmed(params: { listing_id: string } = { listing_id: '' }): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    const listingId = String(params.listing_id || '').trim()
    gtag('event', 'directory_listing_confirmed' satisfies DirectoryConfirmEvent, {
      ...(listingId ? { listing_id: listingId } : {}),
    })
  } catch {
    /* Tracking must never block confirm. */
  }
}
