import type Stripe from 'stripe'

import {
  BASIC_PUBLISH_TIER,
  FEATURED_PROFILE_PRODUCT_TIER,
  isPublishTierId,
  type PublishTierId,
} from './directory-featured-profile'

/**
 * Test 1 / Conversion Test 4 / Conversion Test 5 — directory listing monetization.
 *
 * Master switch defaults OFF so merging this PR does not start charging.
 * To turn on Test 4 (together with SQL directory_publish_fee_test_enabled → true):
 *   1. Set Worker/env DIRECTORY_PUBLISH_FEE_ENABLED=true, and/or
 *   2. Set `enabled: true` below.
 * First SQL enable stamps launch_at and grandfathers existing rows (ensure_launch_at).
 * Optional: DIRECTORY_PUBLISH_FEE_PRICE_ID for a Stripe Price; unset → inline €19 price_data.
 * Optional: DIRECTORY_FEATURED_PROFILE_PRICE_ID for Featured Profile; unset → inline price_data.
 *
 * Conversion Test 4 (~7-day): set `allCategories: true` (alias PUBLISH_FEE_ALL_CATEGORIES)
 * so every new listing pays €19. Roll back with a one-line flip to `allCategories: false`
 * (plus SQL directory_publish_fee_all_categories() → false) to restore the original
 * 4-category crowded list: eSim, TravelTech, Software, App.
 *
 * Conversion Test 5 (FREE basic + optional Featured Profile €19 add-on):
 * AFTER applying migration 20261229000001, set `tiersEnabled: true`
 * (and/or DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=true). Free submissions do not write
 * `tier` / `publish_tier` columns. Featured payment + seed needs the migration.
 * Defaults OFF so production can deploy this code before the migration (Test 4 path
 * unchanged). Roll back to Test 4 with `tiersEnabled: false` and/or env false.
 */
export const DIRECTORY_PUBLISH_FEE_CONFIG = {
  /** Master switch — OFF until intentionally enabled. */
  enabled: false,
  /**
   * Conversion Test 4 — charge ALL categories for new submissions.
   * Set to `false` to roll back to `gatedCategories` only (one-line revert).
   */
  allCategories: true,
  /**
   * Conversion Test 5 — free basic listing + optional Featured Profile (€19 one-time).
   * Defaults false for deploy-before-migration safety. Enable only after SQL migration
   * 20261229000001 is applied. Set false (or env false) to restore Test 4 €19 publish fee.
   */
  tiersEnabled: false,
  /** EUR cents for Test 4 publish fee (19.00 EUR). */
  amountCents: 1900,
  /** EUR cents for Featured Profile add-on (Test 5 — 19.00 EUR). */
  featuredProfileAmountCents: 1900,
  currency: 'eur' as const,
  /**
   * Original Test 1 crowded set — used when `allCategories` is false.
   * Keep this list intact for easy rollback after the ~7-day test.
   */
  gatedCategories: ['eSim', 'TravelTech', 'Software', 'App'] as const,
} as const

/** One-line alias for Conversion Test 4 — mirrors `DIRECTORY_PUBLISH_FEE_CONFIG.allCategories`. */
export const PUBLISH_FEE_ALL_CATEGORIES = DIRECTORY_PUBLISH_FEE_CONFIG.allCategories

/** One-line alias for Conversion Test 5 — mirrors `DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled`. */
export const PUBLISH_FEE_TIERS_ENABLED = DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled

/** Clearer alias: Test 5 = free submission + optional Featured Profile add-on. */
export const TEST_5_FEATURED_ADDON_ENABLED = DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled

export type { PublishTierId }
export { BASIC_PUBLISH_TIER, FEATURED_PROFILE_PRODUCT_TIER, isPublishTierId }

export type PublishFeeGatedCategory = (typeof DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories)[number]

/** Runtime config override (enabled may flip via env without changing the const literal type). */
export type PublishFeeRuntimeConfig = {
  enabled: boolean
  allCategories?: boolean
  tiersEnabled?: boolean
  gatedCategories: readonly string[]
  amountCents?: number
  featuredProfileAmountCents?: number
  currency?: string
}

export const PUBLISH_FEE_PRODUCT_TYPE = 'directory_publish_fee'

/** Cloudflare / wrangler binding: set `true` to turn the fee test on without a code change. */
export const DIRECTORY_PUBLISH_FEE_ENABLED_ENV = 'DIRECTORY_PUBLISH_FEE_ENABLED'

/** Cloudflare / wrangler binding for an optional Stripe Price ID (Basic / €19). */
export const DIRECTORY_PUBLISH_FEE_PRICE_ENV = 'DIRECTORY_PUBLISH_FEE_PRICE_ID'

/** Cloudflare / wrangler binding for Featured Profile (€19) Stripe Price ID. */
export const DIRECTORY_FEATURED_PROFILE_PRICE_ENV = 'DIRECTORY_FEATURED_PROFILE_PRICE_ID'

/** Optional env override for Conversion Test 5 (true/false); unset → config.tiersEnabled. */
export const DIRECTORY_PUBLISH_FEE_TIERS_ENABLED_ENV = 'DIRECTORY_PUBLISH_FEE_TIERS_ENABLED'

export const PUBLISH_FEE_COPY = {
  noticeHeading: '€19 once — permanent listing',
  noticeBody:
    '€19 once for a permanent Nomad Directory listing. No subscription. You pay with Stripe after confirming your email, and only at the end. Our team reviews every listing before it goes live — so you appear among real, reviewed projects. If we don’t approve your listing, you get a full refund.',
  noticeBodyGated:
    'This category is high-volume. Publishing here is €19 once for a permanent listing — no subscription. You pay with Stripe after confirming your email. Our team reviews every listing before it goes live. If we don’t approve it, you get a full refund.',
  noticeShort: '€19 once. Permanent listing. Reviewed before it goes live. Full refund if we don’t approve.',
  noticeShortGated: '€19 once in this category. Reviewed before it goes live. Full refund if we don’t approve.',
  heroFree:
    'List your business in the Nomad Directory. It takes about 3 minutes and listing is free. Every listing is reviewed before it goes live.',
  heroAll:
    '€19 once. No subscription. Takes about 3 minutes, and you only pay at the end. Edits stay free anytime.',
  heroGated:
    'Most categories are free; high-volume categories (eSIM, TravelTech, Software, App) are €19 once for a permanent listing. Edits stay free anytime. Every listing is reviewed before it goes live.',
  heroTiers:
    'Get a permanent listing in the Nomad Directory — logo, short description, and link to your site — reviewed before it goes live alongside 280+ vetted companies for digital nomads. Free to submit. Takes about 3 minutes.',
  heroTiersValueBullets: [
    'Permanent reviewed listing with your logo, description, and website link',
    'Shown to digital nomads browsing 280+ vetted companies',
    'Free to submit — optional extras come later',
  ] as const,
  singlePagePaidHint:
    'Confirm your email, then choose optional Featured upgrades. The standard listing is €19 once — permanent, no subscription.',
  singlePagePaidHintGated:
    'Confirm your email, then choose optional Featured upgrades. Crowded categories need €19 once for a permanent listing.',
  singlePagePaidHintTiers:
    'Confirm your email, then optionally add a Featured Profile (€19) and Monthly Spotlight.',
  whyFeeHeading: 'Why isn’t it free?',
  whyFeeReason:
    'The €19 one-time fee keeps spam and abandoned projects out, so your business sits among reviewed companies nomads trust.',
  whyFeeReasonShort:
    'The €19 one-time fee keeps spam and abandoned projects out, so your business sits among reviewed companies nomads trust.',
  whyFeeIncludes: 'Pay once for a permanent listing — no subscription. Edits anytime stay free.',
  whyTiersHeading: 'Why a Featured Profile?',
  whyTiersReason:
    'Directory cards are short. A Featured Profile gives room for your story, screenshots, pricing, features, and FAQs — so visitors understand you before they leave for your site.',
  whyTiersIncludes:
    'One-time €19. Your page lives on nomad-magazine.com and opens when someone clicks your listing in the directory. A clear Visit website button sends them on. No subscription. Edits stay free after review.',
  priceLine: '€19 once. No subscription. Takes about 3 minutes, and you only pay at the end.',
  refundLine: 'If we don’t approve your listing, you get a full refund.',
  publishButton: 'Publish my listing — €19 once',
  continueButton: 'Start my listing — pay €19 only at the end',
  donePendingHeading: 'Your listing is saved — finish your €19 listing to send it for review',
  donePendingBody:
    'Your listing is saved. Finish your €19 permanent listing to send it for review — or complete payment later from My listings.',
  doneUnconfirmedHeading: 'Payment not confirmed yet',
  doneUnconfirmedBody:
    'We could not confirm your €19 listing payment yet. Finish below to send it for review, or try again from My listings.',
  donePayButton: 'Finish my €19 listing',
  soldOutSubmitPaid: 'All 4 Featured spots are taken. You can still publish a standard listing for €19 once.',
  soldOutSubmitPaidGated:
    'All 4 Featured spots are taken. You can still publish in this category for €19 once.',
  soldOutSubmitTiers:
    'All 4 Monthly Spotlight spots are taken. You can still publish free, with or without a Featured Profile.',
  marketingTierSubtitleAll: '€19 once · permanent listing',
  marketingTierSubtitleGated: 'Free for most categories',
  marketingTierSubtitleTiers: 'Free to list · Featured Profile €19',
  marketingTierPriceAll: '€19 once',
  marketingTierPriceGated: 'Mostly free',
  marketingTierPriceTiers: 'Free · Featured €19',
  marketingTierBlurbAll:
    'A permanent place in our curated directory alongside vetted businesses. Reviewed by our team before it goes live. Edits stay free anytime. Full refund if we don’t approve.',
  marketingTierBlurbGated:
    'Most categories are free to list. High-volume categories (eSIM, TravelTech, Software, App) are €19 once for a permanent listing — reviewed before it goes live.',
  marketingTierBlurbTiers:
    'Listing is free. Optionally add a Featured Profile (€19 one-time) with a dedicated project page on nomad-magazine.com.',
  marketingCtaAll: 'List your business',
  marketingCtaGated: 'List your business',
  marketingCtaFree: 'List your business',
  marketingIntroAll:
    'Start with a Nomad Directory listing (€19 once for a permanent place among reviewed projects; edits stay free), then choose your growth path: grow your digital presence or feature in our premium print magazine.',
  marketingIntroGated:
    'Start with a Nomad Directory listing — free for most categories, with a one-time €19 fee in high-volume ones — then choose your growth path: grow your digital presence or feature in our premium print magazine.',
  marketingIntroTiers:
    'Start with a free Nomad Directory listing. Optionally add a Featured Profile (€19) with your own project page. Then choose Monthly Spotlight or feature in our premium print magazine.',
  marketingIntroFree:
    'Start with a Nomad Directory listing, then choose your growth path: grow your digital presence or feature in our premium print magazine.',
  featureSoldOutCtaAll: 'List your business →',
  featureSoldOutCtaGated: 'List your business →',
  featureSoldOutCtaFree: 'List your business →',
  directoryCtaSupportAll:
    'Building for nomads? Get a permanent place in our curated directory alongside vetted businesses. €19 once, full refund if we don’t approve your listing.',
  directoryCtaSupportGated:
    'Building for nomads? Get a permanent place in our curated directory alongside vetted businesses. Most categories are free; high-volume ones (eSIM, TravelTech, Software, App) are €19 once — full refund if we don’t approve.',
  directoryCtaSupportFree:
    'Building for nomads? Get a permanent place in our curated directory alongside vetted businesses.',
  consolePayHeading: 'Pay the €19 publish fee to submit for review',
  consolePayButton: 'Pay €19 to submit',
  consolePayHeadingTiers: 'Add a Featured Profile page (€19 one-time)',
  consolePayBasicButton: 'Publish free listing',
  consolePayFeaturedButton: 'Pay €19 Featured Profile',
  adminBadgePaid: 'Publish fee paid',
  adminBadgePaidBasic: 'Basic listing paid',
  adminBadgePaidFeatured: 'Featured Profile paid',
  adminBadgeRefunded: 'Publish fee refunded',
  adminBadgeManualRefund: 'Publish fee: manual refund needed',
  returnPendingHeading: 'Payment not confirmed yet',
  returnPendingBody:
    'We could not confirm the €19 publish fee yet. Finish payment below, or try again from My listings.',
  returnPendingBodyFeatured:
    'We could not confirm the €19 Featured Profile payment yet. Finish payment below, or try again from My listings.',
  consolePaidFlash: 'Publish fee received. Your listing is in review.',
  consolePaidFlashFeatured:
    'Featured Profile payment received. Complete your project page anytime from My listings — a sensible page is ready now.',
  consolePendingFlash:
    'Publish fee payment is still confirming. If you were charged, wait a moment and refresh — or pay again below if the listing still shows as awaiting payment.',
  tierPickerHeading: 'Give your listing its own dedicated page on Nomad Magazine',
  tierPickerSubline:
    'Turn a basic directory link into a full product overview so nomads understand what you offer before they click through.',
  tierBasicLabel: 'No thanks, submit my free listing',
  tierBasicCta: 'No thanks, submit my free listing',
  tierBasicPrice: '€0',
  tierBasicPeriod: 'free',
  tierBasicBlurb:
    'Standard directory card that links straight to your website. Reviewed before it goes live. You can add a Featured Profile later from My listings.',
  tierFeaturedLabel: 'Featured Profile',
  tierFeaturedCta: 'Add my Featured Profile — €19 once',
  tierFeaturedPrice: '€19',
  tierFeaturedPeriod: 'one-time',
  tierFeaturedPriceFraming: 'one-time (no subscription)',
  tierFeaturedPriceAside: 'Less than a coworking day pass.',
  tierFeaturedBlurb:
    'A dedicated project page on nomad-magazine.com you write yourself — longer story, screenshots, key features, FAQs, and a prominent Visit website button. Directory visitors open your page first.',
  tierFeaturedHighlight: 'Your own page on nomad-magazine.com',
  tierFeaturedBullets: [
    'Show, don’t just tell: add 3–5 screenshots, key features and your pricing model.',
    'Pre-qualify your clicks: say who it’s best for and answer common questions right on the page.',
    'A permanent, shareable nomad-magazine.com page you can link from your socials, press kit or pitch deck.',
    '€19 once. No subscription, no renewals.',
  ] as const,
  tierFeaturedRiskReversal: 'If we don’t approve your new listing, we’ll refund you in full.',
  tierFeaturedPreviewTitle: 'What visitors see',
  tierFeaturedPreviewBody:
    'Longer description · Screenshots · Key features · FAQs · Visit website button · Page on nomad-magazine.com',
  tierDisclaimer:
    'No guaranteed traffic, ranking, or indexing. You write the page; we review it before it goes live. You can skip and submit free.',
  doneUpgradeHeading: 'Changed your mind?',
  doneUpgradeBody: 'Upgrade to a Featured Profile for €19 once.',
  doneUpgradeCta: 'Add Featured Profile — €19 once',
  emailUpgradeLine:
    'Want to add screenshots, pricing and FAQs so visitors know what you do? Upgrade to a Featured Profile for €19 once.',
  profileFormHeading: 'Complete your Featured Profile',
  profileFormIntro:
    'Your listing is in review. Fill in the project page below — it goes live with your listing when we approve it. Later edits also go through review before the public page updates. You can finish later from My listings.',
  profileFormSkip: 'Finish later from My listings',
} as const

/** GA4 copy version for the value-first publish-fee sell. */
export const PUBLISH_FEE_COPY_VERSION = 'value_v1' as const

/** Live listing logos shown on the add-form intro (“You’ll be listed alongside…”). */
export const DIRECTORY_ADD_SOCIAL_PROOF_LOGOS = [
  { title: 'SafetyWing', id: '655f7bb3e8c7214499517c0d' },
  { title: 'Holafly', id: '691c85a57e3b3231aa18de43' },
  { title: 'Saily', id: '68b5d05831349d1cba458b3f' },
  { title: 'Anytime Mailbox', id: '69a767f00466f8918a25f888' },
  { title: 'WESPA Spaces', id: '699ecb92ed362d3e7f723d6a' },
  { title: 'Find Your Coliving', id: '6a0f2e4f8698d89c76d070e5' },
] as const

export function directoryAddSocialProofLogoSrc(id: string): string {
  return `/images/directory-logos/${id}.webp`
}

/** Headline with live listing count (falls back when count unknown). */
export function publishFeeValueHeadline(listingCount: number): string {
  const n = Number.isFinite(listingCount) && listingCount > 0 ? Math.floor(listingCount) : 280
  return `List your business alongside ${n} vetted companies for digital nomads`
}

export const PUBLISH_FEE_VALUE_SUBHEAD =
  'A curated directory published by Nomad Magazine. Every listing is reviewed by our team, stays live permanently, and is free to edit anytime.'

/** Preferred live listings for the add-form “Example listing” card (SafetyWing, then Holafly). */
export const DIRECTORY_ADD_EXAMPLE_LISTING_IDS = [
  '655f7bb3e8c7214499517c0d',
  '691c85a57e3b3231aa18de43',
] as const

export const PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_ALL =
  'A permanent home: pay once, no subscription, free edits anytime.'

/** Rollback / free-category copy — never say “pay once” when most listings are free. */
export const PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_GATED =
  'A permanent home: stays live after review, free edits anytime.'

export const PUBLISH_FEE_VALUE_BENEFITS = [
  'Nomads browsing eSIMs, coliving and tools see your logo, offer and link.',
  'Your place where they look — the main directory and your category page, with country filters.',
  'Good company: every listing is reviewed before going live.',
  PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_ALL,
] as const

/**
 * “What you get” bullets — permanent-home line adapts when only crowded categories pay
 * OR when the fee master switch is off (never say “pay once” if fee is disabled).
 */
export function publishFeeValueBenefits(
  allCategories: boolean = DIRECTORY_PUBLISH_FEE_CONFIG.allCategories,
  feeEnabled: boolean = true,
): readonly string[] {
  const payOnce = feeEnabled && allCategories
  return [
    PUBLISH_FEE_VALUE_BENEFITS[0],
    PUBLISH_FEE_VALUE_BENEFITS[1],
    PUBLISH_FEE_VALUE_BENEFITS[2],
    payOnce ? PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_ALL : PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_GATED,
  ]
}



export type PublishFeeUiCopy = {
  hero: string
  noticeHeading: string
  noticeBody: string
  noticeShort: string
  singlePagePaidHint: string
  whyFeeHeading: string
  whyFeeReason: string
  whyFeeReasonShort: string
  whyFeeIncludes: string
  priceLine: string
  refundLine: string
  publishButton: string
  continueButton: string
  donePendingHeading: string
  donePendingBody: string
  doneUnconfirmedHeading: string
  doneUnconfirmedBody: string
  donePayButton: string
  soldOutSubmit: string
  marketingTierSubtitle: string
  marketingTierPrice: string
  marketingTierBlurb: string
  marketingCta: string
  marketingIntro: string
  featureSoldOutCta: string
  directoryCtaSupport: string
  tiersEnabled: boolean
}

/** Hero / notice / value-pitch strings for the current fee scope (all categories vs crowded-only vs tiers). */
export function publishFeeUiCopy(
  config: Pick<PublishFeeRuntimeConfig, 'allCategories' | 'tiersEnabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): PublishFeeUiCopy {
  const all =
    typeof config.allCategories === 'boolean'
      ? config.allCategories
      : DIRECTORY_PUBLISH_FEE_CONFIG.allCategories
  const tiers =
    typeof config.tiersEnabled === 'boolean'
      ? config.tiersEnabled
      : DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled
  if (tiers) {
    return {
      hero: PUBLISH_FEE_COPY.heroTiers,
      noticeHeading: PUBLISH_FEE_COPY.tierPickerHeading,
      noticeBody: PUBLISH_FEE_COPY.tierPickerSubline,
      noticeShort: 'Listing is free. Featured Profile €19 optional — one-time. Reviewed before it goes live.',
      singlePagePaidHint: PUBLISH_FEE_COPY.singlePagePaidHintTiers,
      whyFeeHeading: PUBLISH_FEE_COPY.whyTiersHeading,
      whyFeeReason: PUBLISH_FEE_COPY.whyTiersReason,
      whyFeeReasonShort: PUBLISH_FEE_COPY.whyTiersReason,
      whyFeeIncludes: PUBLISH_FEE_COPY.whyTiersIncludes,
      priceLine: 'Featured Profile €19 once. Listing itself is free.',
      refundLine: PUBLISH_FEE_COPY.tierFeaturedRiskReversal,
      publishButton: PUBLISH_FEE_COPY.tierFeaturedCta,
      continueButton: 'Next',
      donePendingHeading: 'Saved — finish your Featured Profile',
      donePendingBody:
        'Your listing is saved. Pay for Featured Profile to send it for review — or finish payment later from My listings.',
      doneUnconfirmedHeading: PUBLISH_FEE_COPY.doneUnconfirmedHeading,
      doneUnconfirmedBody:
        'We could not confirm the Featured Profile payment yet. Finish payment below, or try again from My listings — we only mark the listing submitted after payment is verified.',
      donePayButton: 'Pay €19 publish fee',
      soldOutSubmit: PUBLISH_FEE_COPY.soldOutSubmitTiers,
      marketingTierSubtitle: PUBLISH_FEE_COPY.marketingTierSubtitleTiers,
      marketingTierPrice: PUBLISH_FEE_COPY.marketingTierPriceTiers,
      marketingTierBlurb: PUBLISH_FEE_COPY.marketingTierBlurbTiers,
      marketingCta: PUBLISH_FEE_COPY.marketingCtaFree,
      marketingIntro: PUBLISH_FEE_COPY.marketingIntroTiers,
      featureSoldOutCta: PUBLISH_FEE_COPY.featureSoldOutCtaFree,
      directoryCtaSupport: PUBLISH_FEE_COPY.directoryCtaSupportFree,
      tiersEnabled: true,
    }
  }
  return {
    hero: all ? PUBLISH_FEE_COPY.heroAll : PUBLISH_FEE_COPY.heroGated,
    noticeHeading: PUBLISH_FEE_COPY.noticeHeading,
    noticeBody: all ? PUBLISH_FEE_COPY.noticeBody : PUBLISH_FEE_COPY.noticeBodyGated,
    noticeShort: all ? PUBLISH_FEE_COPY.noticeShort : PUBLISH_FEE_COPY.noticeShortGated,
    singlePagePaidHint: all ? PUBLISH_FEE_COPY.singlePagePaidHint : PUBLISH_FEE_COPY.singlePagePaidHintGated,
    whyFeeHeading: PUBLISH_FEE_COPY.whyFeeHeading,
    whyFeeReason: PUBLISH_FEE_COPY.whyFeeReason,
    whyFeeReasonShort: PUBLISH_FEE_COPY.whyFeeReasonShort,
    whyFeeIncludes: PUBLISH_FEE_COPY.whyFeeIncludes,
    priceLine: PUBLISH_FEE_COPY.priceLine,
    refundLine: PUBLISH_FEE_COPY.refundLine,
    publishButton: PUBLISH_FEE_COPY.publishButton,
    continueButton: all ? PUBLISH_FEE_COPY.continueButton : 'Continue — create my listing',
    donePendingHeading: PUBLISH_FEE_COPY.donePendingHeading,
    donePendingBody: PUBLISH_FEE_COPY.donePendingBody,
    doneUnconfirmedHeading: PUBLISH_FEE_COPY.doneUnconfirmedHeading,
    doneUnconfirmedBody: PUBLISH_FEE_COPY.doneUnconfirmedBody,
    donePayButton: PUBLISH_FEE_COPY.donePayButton,
    soldOutSubmit: all ? PUBLISH_FEE_COPY.soldOutSubmitPaid : PUBLISH_FEE_COPY.soldOutSubmitPaidGated,
    marketingTierSubtitle: all
      ? PUBLISH_FEE_COPY.marketingTierSubtitleAll
      : PUBLISH_FEE_COPY.marketingTierSubtitleGated,
    marketingTierPrice: all ? PUBLISH_FEE_COPY.marketingTierPriceAll : PUBLISH_FEE_COPY.marketingTierPriceGated,
    marketingTierBlurb: all ? PUBLISH_FEE_COPY.marketingTierBlurbAll : PUBLISH_FEE_COPY.marketingTierBlurbGated,
    marketingCta: all ? PUBLISH_FEE_COPY.marketingCtaAll : PUBLISH_FEE_COPY.marketingCtaGated,
    marketingIntro: all ? PUBLISH_FEE_COPY.marketingIntroAll : PUBLISH_FEE_COPY.marketingIntroGated,
    featureSoldOutCta: all ? PUBLISH_FEE_COPY.featureSoldOutCtaAll : PUBLISH_FEE_COPY.featureSoldOutCtaGated,
    directoryCtaSupport: all
      ? PUBLISH_FEE_COPY.directoryCtaSupportAll
      : PUBLISH_FEE_COPY.directoryCtaSupportGated,
    tiersEnabled: false,
  }
}

/**
 * Directory hero / bottom CTA support line.
 * Fee off → no price. Fee on → all-categories vs gated wording, with live count when provided.
 */
export function directoryCtaSupportLine(options: {
  feeEnabled: boolean
  allCategories?: boolean
  tiersEnabled?: boolean
  listingCount?: number
}): string {
  const n =
    Number.isFinite(options.listingCount) && (options.listingCount as number) > 0
      ? Math.floor(options.listingCount as number)
      : 280
  const tiers = options.tiersEnabled ?? DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled
  if (tiers) {
    return `Building for nomads? Get a free permanent place in our curated directory alongside ${n} vetted businesses. Optional Featured Profile for €19 once.`
  }
  if (!options.feeEnabled) {
    return `Building for nomads? Get a permanent place in our curated directory alongside ${n} vetted businesses.`
  }
  const all =
    typeof options.allCategories === 'boolean'
      ? options.allCategories
      : DIRECTORY_PUBLISH_FEE_CONFIG.allCategories
  if (all) {
    return `Building for nomads? Get a permanent place in our curated directory alongside ${n} vetted businesses. €19 once, full refund if we don’t approve your listing.`
  }
  return `Building for nomads? Get a permanent place in our curated directory alongside ${n} vetted businesses. Most categories are free; high-volume ones (eSIM, TravelTech, Software, App) are €19 once — full refund if we don’t approve.`
}


/**
 * Marketing CTA copy for prerendered pages that link to /nomad-directory-add/.
 * Uses `allCategories` / `tiersEnabled` when the fee test is the live product intent.
 * Pass `feeEnabled: false` to restore unqualified “free” CTAs when the fee is off.
 */
export function publishFeeMarketingCopy(
  options: {
    allCategories?: boolean
    tiersEnabled?: boolean
    /** When false, restore free-listing marketing copy. Defaults to treating fee as on. */
    feeEnabled?: boolean
  } = {},
): Pick<
  PublishFeeUiCopy,
  | 'marketingTierSubtitle'
  | 'marketingTierPrice'
  | 'marketingTierBlurb'
  | 'marketingCta'
  | 'marketingIntro'
  | 'featureSoldOutCta'
> {
  const feeEnabled = options.feeEnabled !== false
  if (!feeEnabled) {
    return {
      marketingTierSubtitle: 'Directory listing',
      marketingTierPrice: 'Free',
      marketingTierBlurb: 'Submit your project with or without exclusive offers. Every listing is reviewed before it goes live.',
      marketingCta: PUBLISH_FEE_COPY.marketingCtaFree,
      marketingIntro: PUBLISH_FEE_COPY.marketingIntroFree,
      featureSoldOutCta: PUBLISH_FEE_COPY.featureSoldOutCtaFree,
    }
  }
  const ui = publishFeeUiCopy({
    allCategories:
      typeof options.allCategories === 'boolean'
        ? options.allCategories
        : DIRECTORY_PUBLISH_FEE_CONFIG.allCategories,
    tiersEnabled:
      typeof options.tiersEnabled === 'boolean'
        ? options.tiersEnabled
        : DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled,
  })
  return {
    marketingTierSubtitle: ui.marketingTierSubtitle,
    marketingTierPrice: ui.marketingTierPrice,
    marketingTierBlurb: ui.marketingTierBlurb,
    marketingCta: ui.marketingCta,
    marketingIntro: ui.marketingIntro,
    featureSoldOutCta: ui.featureSoldOutCta,
  }
}

export type DirectoryPublishFeeOrder = {
  id: string
  listing_id: string
  user_id: string
  stripe_session_id: string
  payment_intent: string | null
  amount: number
  currency: string
  category: string
  /** Conversion Test 5 tier; null/omit on pre-Test-5 orders (treated as basic). */
  tier?: PublishTierId | null
  status: 'paid' | 'refunded'
  refund_manual_needed?: boolean | null
  refund_manual_note?: string | null
  created_at: string
  updated_at?: string
}

/**
 * Env `true`/`1` turns the test on; `false`/`0` forces off; unset → config.enabled (default false).
 */
export function isDirectoryPublishFeeEnabled(
  envValue?: string | null,
  config: Pick<PublishFeeRuntimeConfig, 'enabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  const raw = String(envValue ?? '').trim().toLowerCase()
  if (raw === 'true' || raw === '1' || raw === 'yes') return true
  if (raw === 'false' || raw === '0' || raw === 'no') return false
  return config.enabled
}

/**
 * Conversion Test 5 tier picker. Env overrides config; unset → config.tiersEnabled.
 */
export function isDirectoryPublishFeeTiersEnabled(
  envValue?: string | null,
  config: Pick<PublishFeeRuntimeConfig, 'tiersEnabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  const raw = String(envValue ?? '').trim().toLowerCase()
  if (raw === 'true' || raw === '1' || raw === 'yes') return true
  if (raw === 'false' || raw === '0' || raw === 'no') return false
  return Boolean(config.tiersEnabled ?? DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled)
}

/** Skip Cloudflare placeholder bindings so unset env falls through to config. */
export function directoryPublishFeeEnvBinding(
  envRecord: Record<string, string | undefined> | null | undefined,
  key: string,
): string | undefined {
  const value = String(envRecord?.[key] ?? '').trim()
  if (!value || /_PLACEHOLDER$/i.test(value)) return undefined
  return value
}

/**
 * Shared Test 5 resolver for page, checkout, console, and Stripe webhook.
 * Honors DIRECTORY_PUBLISH_FEE_TIERS_ENABLED when set; otherwise config.tiersEnabled.
 */
export function readPublishFeeTiersEnabledFromEnv(
  envRecord?: Record<string, string | undefined> | null,
  config: Pick<PublishFeeRuntimeConfig, 'tiersEnabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  return isDirectoryPublishFeeTiersEnabled(
    directoryPublishFeeEnvBinding(envRecord, DIRECTORY_PUBLISH_FEE_TIERS_ENABLED_ENV),
    config,
  )
}

/**
 * Prefer DIRECTORY_PUBLISH_FEE_PRICE_ID when set.
 * Empty / placeholder → null so Checkout falls back to inline €19 price_data.
 */
export function resolvePublishFeePriceId(envValue?: string | null): string | null {
  const trimmed = String(envValue || '').trim()
  if (!trimmed || /_PLACEHOLDER$/i.test(trimmed)) return null
  return trimmed
}

/** Prefer DIRECTORY_FEATURED_PROFILE_PRICE_ID; empty / placeholder → inline €19 Featured price_data. */
export function resolveFeaturedProfilePriceId(envValue?: string | null): string | null {
  return resolvePublishFeePriceId(envValue)
}

/** Normalize client-supplied tier; when Test 5 is off, always basic (Test 4 path). */
export function resolvePublishTierId(
  raw: unknown,
  config: Pick<PublishFeeRuntimeConfig, 'tiersEnabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): PublishTierId {
  if (!isDirectoryPublishFeeTiersEnabled(undefined, config)) return BASIC_PUBLISH_TIER
  if (isPublishTierId(raw)) return raw
  return BASIC_PUBLISH_TIER
}

/** True when the owner chose the optional Featured Profile add-on (Test 5). */
export function wantsFeaturedProfileAddon(
  raw: unknown,
  config: Pick<PublishFeeRuntimeConfig, 'tiersEnabled'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  return (
    isDirectoryPublishFeeTiersEnabled(undefined, config) &&
    resolvePublishTierId(raw, config) === FEATURED_PROFILE_PRODUCT_TIER
  )
}

/** Server-side amount for a publish tier (never trust client amounts). */
export function publishTiersAmountCents(
  tier: PublishTierId,
  config: Pick<PublishFeeRuntimeConfig, 'amountCents' | 'featuredProfileAmountCents' | 'tiersEnabled'> =
    DIRECTORY_PUBLISH_FEE_CONFIG,
): number {
  if (tier === FEATURED_PROFILE_PRODUCT_TIER) {
    return config.featuredProfileAmountCents ?? DIRECTORY_PUBLISH_FEE_CONFIG.featuredProfileAmountCents
  }
  if (isDirectoryPublishFeeTiersEnabled(undefined, config)) return 0
  return config.amountCents ?? DIRECTORY_PUBLISH_FEE_CONFIG.amountCents
}

export function publishTiersLabel(tier: PublishTierId): string {
  return tier === FEATURED_PROFILE_PRODUCT_TIER
    ? PUBLISH_FEE_COPY.tierFeaturedLabel
    : PUBLISH_FEE_COPY.tierBasicLabel
}

export function orderPublishTierId(
  order: Pick<DirectoryPublishFeeOrder, 'tier' | 'amount'> | null | undefined,
): PublishTierId {
  if (order?.tier && isPublishTierId(order.tier)) return order.tier
  // Legacy Test 5 (€49 Featured): amount alone could imply featured when Basic was €19.
  // Current Test 5 uses €19 for Featured too — never infer featured from amount alone.
  if (
    order &&
    order.amount >= 4900 &&
    order.amount >= (DIRECTORY_PUBLISH_FEE_CONFIG.featuredProfileAmountCents || 1900)
  ) {
    return FEATURED_PROFILE_PRODUCT_TIER
  }
  return BASIC_PUBLISH_TIER
}

/**
 * Pure gate mirroring SQL: only listings marked publish_fee_subject can be blocked,
 * and only while the category is still gated and no paid/refunded fee order exists.
 * Pre-launch rows (subject=false) always pass.
 */
export function listingMayReachPendingWithoutPublishFee(options: {
  publishFeeSubject: boolean
  category: string | null | undefined
  hasSatisfiedPublishFee: boolean
  config?: Pick<PublishFeeRuntimeConfig, 'enabled' | 'gatedCategories' | 'allCategories'>
}): boolean {
  if (!options.publishFeeSubject) return true
  if (options.hasSatisfiedPublishFee) return true
  return !isPublishFeeGatedCategory(options.category, options.config ?? DIRECTORY_PUBLISH_FEE_CONFIG)
}

/**
 * Category label membership for the fee set (ignores on/off switch).
 * Mirrors SQL directory_category_is_publish_fee_gated_label.
 * When allCategories is true, any non-empty category label is gated.
 */
export function isPublishFeeGatedCategoryLabel(
  category: string | null | undefined,
  config: Pick<PublishFeeRuntimeConfig, 'gatedCategories' | 'allCategories'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  const label = String(category || '').trim()
  if (!label) return false
  const allCategories = config.allCategories ?? DIRECTORY_PUBLISH_FEE_CONFIG.allCategories
  if (allCategories) return true
  return (config.gatedCategories as readonly string[]).includes(label)
}

/**
 * Mirrors SQL update path: a post-launch unpublished listing whose stored category
 * was free becomes a fee subject when moving into a gated category (any status).
 * Exempt: grandfathered, published/legacy, pre-launch, already submitted in a gated category.
 */
export function shouldBecomePublishFeeSubjectOnUpdate(options: {
  alreadySubject: boolean
  /** Submitted while fee was off, or existed when fee was first enabled. */
  grandfathered?: boolean
  /** New category on this save. */
  category: string | null | undefined
  /** Stored draft/published category before this save. */
  storedCategory?: string | null | undefined
  hadPublished: boolean
  createdAt: string | Date | null | undefined
  /** Null until the fee is first enabled. */
  launchAt: string | Date | null | undefined
  config?: Pick<PublishFeeRuntimeConfig, 'enabled' | 'gatedCategories' | 'allCategories'>
}): boolean {
  if (options.alreadySubject) return false
  if (options.grandfathered) return false
  if (!isPublishFeeGatedCategory(options.category, options.config ?? DIRECTORY_PUBLISH_FEE_CONFIG)) return false
  if (options.hadPublished) return false
  if (isPublishFeeGatedCategoryLabel(options.storedCategory, options.config ?? DIRECTORY_PUBLISH_FEE_CONFIG)) {
    return false
  }
  if (!options.createdAt || !options.launchAt) return false
  const created = options.createdAt instanceof Date ? options.createdAt : new Date(options.createdAt)
  const launch = options.launchAt instanceof Date ? options.launchAt : new Date(options.launchAt)
  if (Number.isNaN(created.getTime()) || Number.isNaN(launch.getTime())) return false
  return created.getTime() >= launch.getTime()
}

/** Effective subject after an update (existing subject OR newly marked). */
export function publishFeeSubjectAfterUpdate(
  options: Parameters<typeof shouldBecomePublishFeeSubjectOnUpdate>[0],
): boolean {
  return options.alreadySubject || shouldBecomePublishFeeSubjectOnUpdate(options)
}

/** True when the test is on and this category label is gated. */
export function isPublishFeeGatedCategory(
  category: string | null | undefined,
  config: Pick<PublishFeeRuntimeConfig, 'enabled' | 'gatedCategories' | 'allCategories'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): boolean {
  if (!config.enabled) return false
  return isPublishFeeGatedCategoryLabel(category, config)
}

/**
 * Whether a brand-new create should be marked publish_fee_subject / charged.
 * Edits of pre-launch listings pass publishFeeSubject=false and are never charged.
 * Paid-then-refunded resubmits pass hasSatisfiedPublishFee=true and are never charged again.
 */
export function requiresPublishFee(options: {
  category: string | null | undefined
  /** For creates: omit or true when this will be a new gated subject. For edits: row.publish_fee_subject. */
  publishFeeSubject?: boolean
  /** True when any paid or refunded publish-fee order exists for the listing. */
  hasSatisfiedPublishFee?: boolean
  /** When false, never charge (edit path without a subject flag). */
  isNewListing?: boolean
  hadPublished?: boolean
  config?: Pick<PublishFeeRuntimeConfig, 'enabled' | 'gatedCategories' | 'allCategories' | 'tiersEnabled'>
}): boolean {
  if (options.hadPublished) return false
  if (options.hasSatisfiedPublishFee) return false
  const config = options.config ?? DIRECTORY_PUBLISH_FEE_CONFIG
  // Test 5: basic listing is free — never require the Test 4 publish fee.
  // Featured Profile checkout is a separate optional add-on path.
  if (isDirectoryPublishFeeTiersEnabled(undefined, config)) return false
  if (!isPublishFeeGatedCategory(options.category, config)) return false
  // Explicit subject flag (edits / SQL mirror).
  if (typeof options.publishFeeSubject === 'boolean') return options.publishFeeSubject
  // New create path: gated + enabled ⇒ will become a subject.
  if (options.isNewListing === false) return false
  return true
}

/**
 * Test 5: whether this submit should hold the listing as draft until Featured Profile (€19) is paid.
 * Independent of Test 4 publish-fee gating so free submissions never need new columns.
 */
export function requiresFeaturedProfilePayment(options: {
  publishTier?: unknown
  hasSatisfiedPublishFee?: boolean
  hadPublished?: boolean
  config?: Pick<PublishFeeRuntimeConfig, 'tiersEnabled'>
}): boolean {
  if (options.hadPublished) return false
  if (options.hasSatisfiedPublishFee) return false
  return wantsFeaturedProfileAddon(options.publishTier, options.config)
}

export function isDirectoryPublishFeeMetadata(metadata: Stripe.Metadata | null | undefined): boolean {
  return metadata?.product_type === PUBLISH_FEE_PRODUCT_TYPE
}

export function publishFeeAmountCents(
  config: Pick<typeof DIRECTORY_PUBLISH_FEE_CONFIG, 'amountCents'> = DIRECTORY_PUBLISH_FEE_CONFIG,
): number {
  return config.amountCents
}

export function publishFeeAdminBadge(
  order: Pick<DirectoryPublishFeeOrder, 'status' | 'refund_manual_needed' | 'tier' | 'amount'> | null | undefined,
): 'paid' | 'paid_basic' | 'paid_featured' | 'refunded' | 'manual_refund' | null {
  if (!order) return null
  if (order.refund_manual_needed && order.status === 'paid') return 'manual_refund'
  if (order.status === 'paid') {
    const tier = orderPublishTierId(order)
    if (tier === FEATURED_PROFILE_PRODUCT_TIER) return 'paid_featured'
    // Test 5 no longer sells paid basic; keep label for legacy Basic €19 orders only.
    if (DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled && tier === BASIC_PUBLISH_TIER) return 'paid'
    return 'paid'
  }
  if (order.status === 'refunded') return 'refunded'
  return null
}

export function shouldRefundPublishFeeOnReject(
  hadPublished: boolean,
  order: Pick<DirectoryPublishFeeOrder, 'status'> | null | undefined,
): boolean {
  if (hadPublished) return false
  if (!order) return false
  return order.status === 'paid'
}

/**
 * Return-from-Checkout UX: never treat `?publish_fee=paid` alone as success.
 * Analytics + "Submitted for review" only after server confirms payment.
 */
export function publishFeePaidReturnUi(confirmed: boolean): 'success' | 'retry' {
  return confirmed ? 'success' : 'retry'
}

export function shouldFirePublishFeePaidAnalytics(confirmed: boolean): boolean {
  return confirmed === true
}

/**
 * On reject: only Stripe-refundable when a payment_intent exists.
 * Missing PI → flag manual refund; never mark status=refunded.
 */
export function publishFeeRejectRefundPlan(
  order: Pick<DirectoryPublishFeeOrder, 'status' | 'payment_intent'> | null | undefined,
): 'skip' | 'stripe_refund' | 'manual_flag' {
  if (!order || order.status !== 'paid') return 'skip'
  if (!String(order.payment_intent || '').trim()) return 'manual_flag'
  return 'stripe_refund'
}

export function publishFeeRefundIdempotencyKey(orderId: string): string {
  return `directory-publish-fee-refund:${orderId}`
}

export function duplicatePublishFeeRefundIdempotencyKey(sessionId: string): string {
  return `directory-publish-fee-dup-refund:${sessionId}`
}

export function isActivePublishFeeUniqueViolation(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: string }).code || '') : ''
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: string }).message || '')
        : String(error ?? '')
  const details =
    error && typeof error === 'object' && 'details' in error ? String((error as { details?: string }).details || '') : ''
  return code === '23505' && /directory_publish_fee_orders_one_paid/i.test(message + details)
}

/** After webhook payment, listing must be pending with awaiting_publish_fee cleared. */
export function listingPublishFeeTransitionOk(
  listing: { status?: string | null; awaiting_publish_fee?: boolean | null } | null | undefined,
): boolean {
  return Boolean(listing && listing.status === 'pending' && listing.awaiting_publish_fee === false)
}

/**
 * Only draft listings still awaiting the fee may be moved to pending.
 * Approved / rejected / already-pending listings must not be reopened by a Stripe retry.
 */
export function listingAwaitingPublishFeePayment(
  listing: { status?: string | null; awaiting_publish_fee?: boolean | null } | null | undefined,
): boolean {
  return Boolean(listing && listing.status === 'draft' && listing.awaiting_publish_fee === true)
}

export function shouldMoveListingToPendingAfterPublishFee(
  listing: { status?: string | null; awaiting_publish_fee?: boolean | null } | null | undefined,
): boolean {
  return listingAwaitingPublishFeePayment(listing)
}

export function checkoutSessionMatchesPublishFeeOwner(
  session: { metadata?: Stripe.Metadata | null } | null | undefined,
  userId: string,
  listingId: string,
): boolean {
  if (!session || !userId || !listingId) return false
  if (!isDirectoryPublishFeeMetadata(session.metadata)) return false
  if (session.metadata?.user_id !== userId) return false
  if (session.metadata?.listing_id !== listingId) return false
  return true
}

export function listingEligibleForPublishFeeCheckout(
  listing: {
    owner_id: string
    status: string
    published: unknown
    awaiting_publish_fee?: boolean | null
    publish_fee_subject?: boolean | null
    publish_tier?: string | null
  } | null | undefined,
  userId: string,
  options: { featuredAddon?: boolean } = {},
): { ok: true } | { ok: false; error: string; status: number } {
  if (!listing || listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }

  // Test 5 Featured Profile add-on: free listings (pending/approved) and drafts awaiting payment.
  if (options.featuredAddon) {
    if (listing.publish_tier === FEATURED_PROFILE_PRODUCT_TIER) {
      return { ok: false, error: 'Featured Profile is already unlocked for this listing.', status: 409 }
    }
    if (listing.status === 'rejected') {
      return { ok: false, error: 'Rejected listings cannot add a Featured Profile.', status: 400 }
    }
    if (listing.status === 'draft' && listing.awaiting_publish_fee === true) return { ok: true }
    if (listing.status === 'pending') return { ok: true }
    if (listing.published || listing.status === 'approved') return { ok: true }
    return { ok: false, error: 'This listing cannot add a Featured Profile yet.', status: 400 }
  }

  if (listing.published) return { ok: false, error: 'Published listings do not pay a publish fee.', status: 400 }
  if (listing.publish_fee_subject === false) {
    return { ok: false, error: 'This listing is not subject to the publish fee.', status: 400 }
  }
  if (listing.status !== 'draft' && listing.status !== 'pending') {
    return { ok: false, error: 'Only draft listings awaiting payment can check out.', status: 400 }
  }
  if (listing.awaiting_publish_fee === false && listing.status === 'pending') {
    return { ok: false, error: 'This listing is already in review.', status: 400 }
  }
  return { ok: true }
}

/** Stripe Checkout line item — prefer env price id; otherwise inline price_data (test-friendly). */
export function publishFeeCheckoutLineItem(options: {
  priceId?: string | null
  amountCents?: number
  currency?: string
  tier?: PublishTierId
}): Stripe.Checkout.SessionCreateParams.LineItem {
  const tier = options.tier ?? BASIC_PUBLISH_TIER
  const amount =
    options.amountCents ??
    publishTiersAmountCents(tier)
  const currency = options.currency ?? DIRECTORY_PUBLISH_FEE_CONFIG.currency
  const priceId = options.priceId?.trim()
  if (priceId && !/_PLACEHOLDER$/i.test(priceId)) {
    return { price: priceId, quantity: 1 }
  }
  const isFeatured = tier === FEATURED_PROFILE_PRODUCT_TIER
  return {
    quantity: 1,
    price_data: {
      currency,
      unit_amount: amount,
      product_data: {
        name: isFeatured
          ? 'Nomad Directory Featured Profile'
          : 'Nomad Directory publish fee',
        description: isFeatured
          ? 'One-time Featured Profile: dedicated project page on nomad-magazine.com for your directory listing'
          : 'One-time permanent fee to submit a new Nomad Directory listing for review',
      },
    },
  }
}

const PUBLISH_FEE_INVOICE_DESCRIPTION = 'Nomad Directory one-time permanent listing fee'
const FEATURED_PROFILE_INVOICE_DESCRIPTION =
  'Nomad Directory Featured Profile — one-time project page add-on'

export type BuildPublishFeeCheckoutSessionParamsInput = {
  listingId: string
  category: string
  successUrl: string
  cancelUrl: string
  lineItems: Stripe.Checkout.SessionCreateParams.LineItem[]
  metadata: Stripe.MetadataParam
  /** Existing Stripe Customer from a prior sponsorship, when available. */
  stripeCustomerId?: string | null
  /** Auth user email — used only when creating a new Checkout customer. */
  customerEmail?: string | null
  tier?: PublishTierId
}

/**
 * VAT-ready Checkout session params for the one-time publish fee (Basic or Featured Profile).
 * Handles Stripe's `mode: payment` + `tax_id_collection` + `invoice_creation`
 * customer rules so mutually exclusive fields are never set together.
 */
export function buildPublishFeeCheckoutSessionParams(
  input: BuildPublishFeeCheckoutSessionParamsInput,
): Stripe.Checkout.SessionCreateParams {
  const listingId = input.listingId
  const category = input.category
  const tier = input.tier ?? BASIC_PUBLISH_TIER
  const stripeCustomerId = String(input.stripeCustomerId || '').trim()
  const customerEmail = String(input.customerEmail || '').trim()
  const invoiceDescription =
    tier === FEATURED_PROFILE_PRODUCT_TIER
      ? FEATURED_PROFILE_INVOICE_DESCRIPTION
      : PUBLISH_FEE_INVOICE_DESCRIPTION

  const base: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    // Keep Checkout in EUR — matches Spotlight/Review (apiVersion 2026-02-25.clover).
    adaptive_pricing: { enabled: false },
    line_items: input.lineItems,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: listingId,
    billing_address_collection: 'required',
    tax_id_collection: { enabled: true },
    invoice_creation: {
      enabled: true,
      invoice_data: {
        description: invoiceDescription,
        metadata: {
          product_type: PUBLISH_FEE_PRODUCT_TYPE,
          listing_id: listingId,
          category,
          publish_tier: tier,
        },
      },
    },
    // So payment_intent.payment_failed webhooks can recover unpaid listings without session lookup.
    payment_intent_data: {
      metadata: {
        product_type: PUBLISH_FEE_PRODUCT_TYPE,
        listing_id: listingId,
        category,
        publish_tier: tier,
        site_origin: String(input.metadata.site_origin || ''),
      },
    },
    metadata: input.metadata,
  }

  if (stripeCustomerId) {
    return {
      ...base,
      customer: stripeCustomerId,
      customer_update: { name: 'auto', address: 'auto' },
    }
  }

  return {
    ...base,
    customer_creation: 'always',
    ...(customerEmail ? { customer_email: customerEmail } : {}),
  }
}
