/**
 * GA4 events for the console partnership feed. Never PostHog.
 */

export type PartnershipAnalyticsEvent =
  | 'partnership_post_submit'
  | 'partnership_feed_filter'
  | 'partnership_intro_open'
  | 'partnership_intro_submit'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

export function trackPartnershipEvent(
  name: PartnershipAnalyticsEvent,
  params: Record<string, string | number | boolean> = {},
): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    gtag('event', name, { ...params })
  } catch {
    /* Tracking must never block the board. */
  }
}
