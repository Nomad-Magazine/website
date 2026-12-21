/**
 * GA4 events for the Verified 2027 post-confirm upsell funnel. No PII.
 */

export type DirectoryVerifiedEvent =
  | 'directory_verified_upsell_view'
  | 'directory_verified_upsell_click'
  | 'directory_verified_upsell_dismiss'
  | 'directory_verified_paid'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

function fire(event: DirectoryVerifiedEvent, params: { listing_id?: string } = {}): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    const listingId = String(params.listing_id || '').trim()
    gtag('event', event, {
      ...(listingId ? { listing_id: listingId } : {}),
    })
  } catch {
    /* Tracking must never block checkout. */
  }
}

export function trackDirectoryVerifiedUpsellView(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_view', params)
}

export function trackDirectoryVerifiedUpsellClick(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_click', params)
}

export function trackDirectoryVerifiedUpsellDismiss(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_dismiss', params)
}

export function trackDirectoryVerifiedPaid(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_paid', params)
}
