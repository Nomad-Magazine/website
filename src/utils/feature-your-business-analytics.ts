/**
 * GA4 events for the public /feature-your-business/ sales page.
 * No PII: never send emails, names, or free-text that could identify a person.
 */

export type FeatureYourBusinessCta = 'primary_add' | 'secondary_boost'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

/** Fire a GA4 event when gtag is available; never throw. */
export function trackFeatureYourBusinessEvent(
  name: 'feature_your_business_cta',
  params: Record<string, string | number | boolean> = {},
): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    gtag('event', name, { ...params })
  } catch {
    /* Tracking must never block navigation. */
  }
}

export function trackFeatureYourBusinessCta(
  cta: FeatureYourBusinessCta,
  plan: 'monthly' | 'yearly' = 'monthly',
): void {
  trackFeatureYourBusinessEvent('feature_your_business_cta', {
    cta_type: cta,
    boost_plan: plan,
  })
}
