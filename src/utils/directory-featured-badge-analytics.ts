/**
 * GA4 events for the Featured in Nomad Directory badge console section.
 * No PII. GA4 only — never PostHog.
 */

export type DirectoryFeaturedBadgeEvent =
  | 'directory_featured_badge_section_view'
  | 'directory_featured_badge_snippet_copy'

export type FeaturedBadgeAnalyticsVariant = 'light' | 'dark' | 'light_png' | 'dark_png'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

function fire(
  event: DirectoryFeaturedBadgeEvent,
  params: Record<string, string | number | boolean> = {},
): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    gtag('event', event, { ...params })
  } catch {
    /* Tracking must never block the console. */
  }
}

export function trackFeaturedBadgeSectionView(params: { listing_id?: string } = {}): void {
  const listingId = String(params.listing_id || '').trim()
  fire('directory_featured_badge_section_view', {
    ...(listingId ? { listing_id: listingId } : {}),
  })
}

export function trackFeaturedBadgeSnippetCopy(params: {
  variant: FeaturedBadgeAnalyticsVariant
  listing_id?: string
}): void {
  const listingId = String(params.listing_id || '').trim()
  fire('directory_featured_badge_snippet_copy', {
    variant: params.variant,
    ...(listingId ? { listing_id: listingId } : {}),
  })
}
