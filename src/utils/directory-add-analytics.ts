/**
 * GA4 funnel events for the public add-listing wizard.
 * No PII: never send emails, names, or free-text that could identify a person.
 * GA4 only — never PostHog.
 */

import type { DirectoryAddFormVariant } from './directory-add-form-variant'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  PUBLISH_FEE_COPY_VERSION,
  type PublishTierId,
} from './directory-publish-fee'

/** Identifies the value-first publish-fee copy set in GA4. */
export function publishFeeCopyVersion(): typeof PUBLISH_FEE_COPY_VERSION {
  return PUBLISH_FEE_COPY_VERSION
}

/** Fee scope for Conversion Test 4 GA4 comparison (all categories vs crowded-only). */
export function publishFeeAnalyticsScope(
  allCategories: boolean = DIRECTORY_PUBLISH_FEE_CONFIG.allCategories,
): 'all_categories' | 'gated_categories' {
  return allCategories ? 'all_categories' : 'gated_categories'
}

export type DirectoryAddBoostPlan = 'free' | 'monthly' | 'yearly'

export type DirectoryAddFunnelEvent =
  | 'directory_add_variant_impression'
  | 'directory_add_step_view'
  | 'directory_add_step_complete'
  | 'directory_add_boost_selected'
  | 'directory_add_publish_tier_selected'
  | 'directory_add_verification_email_sent'
  | 'directory_add_email_verified'
  | 'directory_add_submitted'
  | 'directory_add_checkout_redirect'
  | 'directory_add_publish_fee_notice'
  | 'directory_add_publish_fee_checkout'
  | 'directory_add_publish_fee_paid'
  | 'directory_add_featured_upsell_shown'
  | 'directory_add_featured_upgrade_clicked'
  | 'directory_add_featured_declined'
  | 'directory_add_featured_checkout'
  | 'directory_add_featured_profile_form_view'
  | 'directory_add_featured_profile_saved'
  | 'directory_add_error'

/** Where a Featured Profile upgrade CTA was shown/clicked (GA4 param `upgrade_source`). */
export type FeaturedUpgradeSource =
  | 'add_flow_upsell'
  | 'confirmation'
  | 'console'
  | 'email_approval'

export type DirectoryAddErrorType = 'validation_step' | 'cross_browser_fallback'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

let activeFormVariant: DirectoryAddFormVariant | null = null

/** Attach form_variant to every subsequent funnel event (call once after A/B assignment). */
export function setDirectoryAddFormVariant(variant: DirectoryAddFormVariant | null): void {
  activeFormVariant = variant
}

export function getDirectoryAddFormVariant(): DirectoryAddFormVariant | null {
  return activeFormVariant
}

function withVariant(params: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  const base: Record<string, string | number | boolean> = {
    copy_version: publishFeeCopyVersion(),
    ...params,
  }
  if (!activeFormVariant) return base
  return { form_variant: activeFormVariant, ...base }
}

/** Fire a GA4 event when gtag is available; never throw. */
export function trackDirectoryAddEvent(
  name: DirectoryAddFunnelEvent,
  params: Record<string, string | number | boolean> = {},
): void {
  try {
    const gtag = (typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined)
    if (typeof gtag !== 'function') return
    gtag('event', name, withVariant(params))
  } catch {
    /* Tracking must never block the wizard. */
  }
}

let lastVariantImpression: DirectoryAddFormVariant | null = null

/** Fire once per assigned variant per page load (deduped). */
export function trackDirectoryAddVariantImpression(variant: DirectoryAddFormVariant): void {
  if (lastVariantImpression === variant) return
  lastVariantImpression = variant
  setDirectoryAddFormVariant(variant)
  trackDirectoryAddEvent('directory_add_variant_impression', { form_variant: variant })
}

/** Test helper — resets the variant-impression dedupe latch. */
export function resetDirectoryAddVariantImpressionDedupe(): void {
  lastVariantImpression = null
}

export function trackDirectoryAddStepView(stepName: string, stepNumber: number): void {
  trackDirectoryAddEvent('directory_add_step_view', { step_name: stepName, step_number: stepNumber })
}

export function trackDirectoryAddStepComplete(stepName: string, stepNumber: number): void {
  trackDirectoryAddEvent('directory_add_step_complete', { step_name: stepName, step_number: stepNumber })
}

let lastBoostSelected: DirectoryAddBoostPlan | null = null

/** Fire once per chosen plan (change + Continue must not double-count the same choice). */
export function trackDirectoryAddBoostSelected(plan: DirectoryAddBoostPlan): void {
  if (lastBoostSelected === plan) return
  lastBoostSelected = plan
  trackDirectoryAddEvent('directory_add_boost_selected', { boost_plan: plan })
}

/** Test helper — resets the boost-selected dedupe latch. */
export function resetDirectoryAddBoostSelectedDedupe(): void {
  lastBoostSelected = null
}

export function trackDirectoryAddError(errorType: DirectoryAddErrorType, stepName?: string): void {
  trackDirectoryAddEvent('directory_add_error', {
    error_type: errorType,
    ...(stepName ? { step_name: stepName } : {}),
  })
}

let lastPublishFeeNoticeCategory: string | null = null

/** Fire once per gated category while the fee notice is visible. */
export function trackDirectoryAddPublishFeeNotice(category: string, publishTier?: PublishTierId): void {
  const label = String(category || '').trim()
  if (!label || lastPublishFeeNoticeCategory === label) return
  lastPublishFeeNoticeCategory = label
  trackDirectoryAddEvent('directory_add_publish_fee_notice', {
    category: label,
    fee_scope: publishFeeAnalyticsScope(),
    ...(publishTier ? { publish_tier: publishTier } : {}),
  })
}

/** Test helper — resets the fee-notice dedupe latch. */
export function resetDirectoryAddPublishFeeNoticeDedupe(): void {
  lastPublishFeeNoticeCategory = null
}

let lastPublishTierSelected: PublishTierId | null = null

/** Fire once per chosen publish tier (Basic vs Featured Profile). */
export function trackDirectoryAddPublishTierSelected(tier: PublishTierId): void {
  if (lastPublishTierSelected === tier) return
  lastPublishTierSelected = tier
  trackDirectoryAddEvent('directory_add_publish_tier_selected', { publish_tier: tier })
}

/** Test helper — resets the publish-tier-selected dedupe latch. */
export function resetDirectoryAddPublishTierSelectedDedupe(): void {
  lastPublishTierSelected = null
}

export function trackDirectoryAddPublishFeeCheckout(category: string, publishTier?: PublishTierId): void {
  trackDirectoryAddEvent('directory_add_publish_fee_checkout', {
    category: String(category || '').trim(),
    fee_scope: publishFeeAnalyticsScope(),
    ...(publishTier ? { publish_tier: publishTier } : {}),
  })
}

export function trackDirectoryAddPublishFeePaid(category: string, publishTier?: PublishTierId): void {
  trackDirectoryAddEvent('directory_add_publish_fee_paid', {
    category: String(category || '').trim(),
    fee_scope: publishFeeAnalyticsScope(),
    ...(publishTier ? { publish_tier: publishTier } : {}),
  })
}

let featuredUpsellShown = false

/** Fire once when the Test 5 Featured upsell step is shown. */
export function trackDirectoryAddFeaturedUpsellShown(): void {
  if (featuredUpsellShown) return
  featuredUpsellShown = true
  trackDirectoryAddEvent('directory_add_featured_upsell_shown', {
    step_name: 'featured',
  })
}

/** Test helper — resets the featured-upsell-shown dedupe latch. */
export function resetDirectoryAddFeaturedUpsellShownDedupe(): void {
  featuredUpsellShown = false
}

export function trackDirectoryAddFeaturedUpgradeClicked(source: FeaturedUpgradeSource): void {
  trackDirectoryAddEvent('directory_add_featured_upgrade_clicked', {
    publish_tier: 'featured_profile',
    upgrade_source: source,
  })
}

export function trackDirectoryAddFeaturedDeclined(source: FeaturedUpgradeSource = 'add_flow_upsell'): void {
  trackDirectoryAddEvent('directory_add_featured_declined', {
    publish_tier: 'basic',
    upgrade_source: source,
  })
}

export function trackDirectoryAddFeaturedCheckout(source: FeaturedUpgradeSource): void {
  trackDirectoryAddEvent('directory_add_featured_checkout', {
    publish_tier: 'featured_profile',
    upgrade_source: source,
  })
}

export function trackDirectoryAddFeaturedProfileFormView(): void {
  trackDirectoryAddEvent('directory_add_featured_profile_form_view', {
    publish_tier: 'featured_profile',
  })
}

export function trackDirectoryAddFeaturedProfileSaved(complete: boolean): void {
  trackDirectoryAddEvent('directory_add_featured_profile_saved', {
    publish_tier: 'featured_profile',
    profile_complete: complete,
  })
}
