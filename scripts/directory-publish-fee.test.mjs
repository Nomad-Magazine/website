import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  buildPublishFeeCheckoutSessionParams,
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_ENABLED_ENV,
  DIRECTORY_PUBLISH_FEE_PRICE_ENV,
  duplicatePublishFeeRefundIdempotencyKey,
  isActivePublishFeeUniqueViolation,
  isDirectoryPublishFeeEnabled,
  isPublishFeeGatedCategory,
  isPublishFeeGatedCategoryLabel,
  listingAwaitingPublishFeePayment,
  listingMayReachPendingWithoutPublishFee,
  listingPublishFeeTransitionOk,
  PUBLISH_FEE_ALL_CATEGORIES,
  PUBLISH_FEE_COPY,
  PUBLISH_FEE_PRODUCT_TYPE,
  publishFeeAdminBadge,
  publishFeeAmountCents,
  publishFeeCheckoutLineItem,
  publishFeePaidReturnUi,
  publishFeeRefundIdempotencyKey,
  publishFeeRejectRefundPlan,
  publishFeeSubjectAfterUpdate,
  directoryCtaSupportLine,
  publishFeeMarketingCopy,
  publishFeeUiCopy,
  publishFeeValueBenefits,
  PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_ALL,
  PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_GATED,
  requiresPublishFee,
  resolvePublishFeePriceId,
  shouldBecomePublishFeeSubjectOnUpdate,
  shouldFirePublishFeePaidAnalytics,
  shouldMoveListingToPendingAfterPublishFee,
  shouldRefundPublishFeeOnReject,
} from '../src/utils/directory-publish-fee.ts'

/** Crowded-only mode (Test 1 / rollback) — allCategories explicitly false. */
const on = {
  enabled: true,
  allCategories: false,
  gatedCategories: DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories,
}

/** Conversion Test 4 — every category pays. */
const onAll = {
  enabled: true,
  allCategories: true,
  gatedCategories: DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories,
}

describe('directory publish fee gating', () => {
  test('master switch defaults OFF so merge alone does not charge', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.enabled).toBe(false)
    expect(isDirectoryPublishFeeEnabled(undefined)).toBe(false)
    expect(isDirectoryPublishFeeEnabled(null)).toBe(false)
    expect(DIRECTORY_PUBLISH_FEE_ENABLED_ENV).toBe('DIRECTORY_PUBLISH_FEE_ENABLED')
  })

  test('Conversion Test 4 allCategories flag defaults ON with one-line rollback alias', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.allCategories).toBe(true)
    expect(PUBLISH_FEE_ALL_CATEGORIES).toBe(true)
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories).toEqual(['eSim', 'TravelTech', 'Software', 'App'])
  })

  test('DIRECTORY_PUBLISH_FEE_ENABLED env overrides config', () => {
    expect(isDirectoryPublishFeeEnabled('true')).toBe(true)
    expect(isDirectoryPublishFeeEnabled('1')).toBe(true)
    expect(isDirectoryPublishFeeEnabled('false', { enabled: true })).toBe(false)
    expect(isDirectoryPublishFeeEnabled('', { enabled: true })).toBe(true)
  })

  test('gates exact crowded category labels when enabled (rollback mode)', () => {
    for (const category of ['eSim', 'TravelTech', 'Software', 'App']) {
      expect(isPublishFeeGatedCategory(category, on)).toBe(true)
      expect(requiresPublishFee({ category, isNewListing: true, config: on })).toBe(true)
    }
  })

  test('leaves other categories free in rollback (allCategories false)', () => {
    for (const category of ['Coworking', 'Coliving', 'Cafe', 'Insurance', 'Other', 'Accommodation App', 'Events']) {
      expect(isPublishFeeGatedCategory(category, on)).toBe(false)
      expect(requiresPublishFee({ category, isNewListing: true, config: on })).toBe(false)
    }
  })

  test('allCategories mode charges every non-empty category including formerly free ones', () => {
    for (const category of ['Coworking', 'Events', 'Coliving', 'Cafe', 'Insurance', 'Other', 'eSim', 'App']) {
      expect(isPublishFeeGatedCategoryLabel(category, onAll)).toBe(true)
      expect(isPublishFeeGatedCategory(category, onAll)).toBe(true)
      expect(requiresPublishFee({ category, isNewListing: true, config: onAll })).toBe(true)
    }
    expect(isPublishFeeGatedCategoryLabel('', onAll)).toBe(false)
    expect(isPublishFeeGatedCategoryLabel(null, onAll)).toBe(false)
  })

  test('flipping allCategories false restores crowded-only gate (one-line rollback)', () => {
    const rolledBack = { ...onAll, allCategories: false }
    expect(requiresPublishFee({ category: 'Coworking', isNewListing: true, config: rolledBack })).toBe(false)
    expect(requiresPublishFee({ category: 'Software', isNewListing: true, config: rolledBack })).toBe(true)
  })

  test('never charges when master switch is off', () => {
    expect(isPublishFeeGatedCategory('eSim', { ...onAll, enabled: false })).toBe(false)
    expect(requiresPublishFee({ category: 'Coworking', isNewListing: true, config: { ...onAll, enabled: false } })).toBe(
      false,
    )
    expect(isPublishFeeGatedCategory('eSim')).toBe(false)
    expect(requiresPublishFee({ category: 'eSim', isNewListing: true })).toBe(false)
  })

  test('never charges edits or previously published listings (all-categories mode)', () => {
    expect(requiresPublishFee({ category: 'Coworking', isNewListing: false, config: onAll })).toBe(false)
    expect(
      requiresPublishFee({ category: 'Events', isNewListing: true, hadPublished: true, config: onAll }),
    ).toBe(false)
    expect(requiresPublishFee({ category: 'App', publishFeeSubject: false, config: onAll })).toBe(false)
    expect(requiresPublishFee({ category: 'eSim', isNewListing: false, config: on })).toBe(false)
    expect(requiresPublishFee({ category: 'Software', isNewListing: true, hadPublished: true, config: on })).toBe(false)
    expect(requiresPublishFee({ category: 'App', publishFeeSubject: false, config: on })).toBe(false)
  })

  test('UI copy reflects all-categories vs crowded-only', () => {
    // Test 4 rollback UX (tiersEnabled false) — Test 5 has its own suite.
    const allCopy = publishFeeUiCopy({ ...onAll, tiersEnabled: false })
    expect(allCopy.hero).toBe(PUBLISH_FEE_COPY.heroAll)
    expect(allCopy.noticeBody).toMatch(/€19 once/i)
    expect(allCopy.noticeBody).toMatch(/real, reviewed projects/i)
    expect(allCopy.noticeBody).not.toMatch(/crowded/i)
    expect(allCopy.hero).not.toMatch(/\bboost\b/i)
    expect(allCopy.hero).toMatch(/€19 once/i)
    expect(allCopy.hero).not.toMatch(/listing is free/i)
    const gatedCopy = publishFeeUiCopy({ ...on, tiersEnabled: false })
    expect(gatedCopy.hero).toBe(PUBLISH_FEE_COPY.heroGated)
    expect(gatedCopy.noticeBody).toMatch(/high-volume/i)
    expect(gatedCopy.hero).toMatch(/Most categories are free/i)
    expect(gatedCopy.hero).toMatch(/eSIM, TravelTech, Software, App/)
    expect(gatedCopy.hero).not.toMatch(/listing is free\./i)
  })

  test('Why isn’t it free explanation is buyer-benefit and shared for both fee scopes', () => {
    const allCopy = publishFeeUiCopy({ ...onAll, tiersEnabled: false })
    const gatedCopy = publishFeeUiCopy({ ...on, tiersEnabled: false })
    for (const copy of [allCopy, gatedCopy]) {
      expect(copy.whyFeeHeading).toMatch(/Why isn’t it free/i)
      expect(copy.whyFeeReason).toMatch(/spam/i)
      expect(copy.whyFeeReason).toMatch(/reviewed companies/i)
      expect(copy.whyFeeReason).not.toMatch(/hard to verify/i)
      expect(copy.whyFeeReasonShort).toMatch(/spam/i)
      expect(copy.whyFeeIncludes).toMatch(/permanent listing/i)
      expect(copy.whyFeeIncludes).toMatch(/no subscription/i)
      expect(copy.whyFeeIncludes).toMatch(/Edits anytime stay free/i)
      expect(copy.priceLine).toMatch(/€19 once/i)
      expect(copy.refundLine).toMatch(/full refund/i)
      expect(copy.publishButton).toMatch(/Publish my listing — €19 once/)
      expect(copy.whyFeeHeading).not.toMatch(/\bboost\b/i)
      expect(copy.whyFeeReason).not.toMatch(/\bboost\b/i)
      expect(copy.whyFeeIncludes).not.toMatch(/\bboost\b/i)
      expect(copy.donePendingHeading).toMatch(/finish your €19 listing/i)
      expect(copy.donePayButton).toMatch(/Finish my €19 listing/i)
    }
    expect(allCopy.continueButton).toMatch(/Start my listing — pay €19 only at the end/)
    expect(gatedCopy.continueButton).toMatch(/Continue — create my listing/)
    expect(allCopy.soldOutSubmit).toMatch(/€19 once/i)
    expect(allCopy.soldOutSubmit).not.toMatch(/Submit free/i)
    expect(gatedCopy.soldOutSubmit).toMatch(/€19 once/i)
    expect(gatedCopy.soldOutSubmit).not.toMatch(/Submit free/i)
  })

  test('marketing CTA copy adapts to allCategories and fee-off rollback', () => {
    const all = publishFeeMarketingCopy({ allCategories: true, tiersEnabled: false })
    expect(all.marketingTierPrice).toBe('€19 once')
    expect(all.marketingCta).toBe('List your business')
    expect(all.marketingCta).not.toMatch(/free/i)
    expect(all.marketingIntro).not.toMatch(/free directory listing/i)
    expect(all.featureSoldOutCta).toBe('List your business →')
    expect(all.featureSoldOutCta).not.toMatch(/for free/i)

    const gated = publishFeeMarketingCopy({ allCategories: false, tiersEnabled: false })
    expect(gated.marketingTierPrice).toBe('Mostly free')
    expect(gated.marketingTierBlurb).toMatch(/Most categories are free/i)
    expect(gated.marketingTierBlurb).toMatch(/eSIM, TravelTech, Software, App/)
    expect(gated.marketingIntro).toMatch(/free for most categories/i)
    expect(gated.featureSoldOutCta).toBe('List your business →')

    const feeOff = publishFeeMarketingCopy({ feeEnabled: false })
    expect(feeOff.marketingTierPrice).toBe('Free')
    expect(feeOff.marketingCta).toBe('List your business')
    expect(feeOff.featureSoldOutCta).toBe('List your business →')
  })

  test('add-listing page copy uses value-first publish fee wording when allCategories', () => {
    const page = readFileSync(path.join(import.meta.dir, '../src/pages/nomad-directory-add.astro'), 'utf8')
    expect(page).toContain('publishFeeUiCopy')
    expect(page).toContain('data-value-intro')
    expect(page).toContain('data-why-not-free')
    expect(page).toContain('data-publish-fee-why-reason')
    expect(page).toContain('data-intro-card-preview')
    expect(page).toContain('data-publish-fee-all-categories')
    expect(page).toContain('showValueFirstPitch')
    expect(page).toContain('data-social-proof')
    expect(page).not.toMatch(/This category is crowded/)
    expect(page).not.toMatch(/other categories stay free/i)
    expect(page).not.toMatch(/hard to verify/i)
    expect(PUBLISH_FEE_COPY.heroAll).toMatch(/€19 once/i)
    expect(PUBLISH_FEE_COPY.heroAll).toMatch(/No subscription/i)
    expect(PUBLISH_FEE_COPY.noticeBody).toMatch(/real, reviewed projects/i)
    expect(PUBLISH_FEE_COPY.whyFeeHeading).toMatch(/Why isn’t it free/i)
    expect(PUBLISH_FEE_COPY.whyFeeReason).not.toMatch(/hard to verify/i)
    expect(PUBLISH_FEE_COPY.continueButton).toMatch(/Start my listing — pay €19 only at the end/)
    // Active all-categories copy must never say "boost"
    expect(PUBLISH_FEE_COPY.heroAll).not.toMatch(/\bboost\b/i)
    expect(PUBLISH_FEE_COPY.noticeBody).not.toMatch(/\bboost\b/i)
    expect(PUBLISH_FEE_COPY.singlePagePaidHint).not.toMatch(/\bboost\b/i)
    expect(PUBLISH_FEE_COPY.whyFeeReason).not.toMatch(/\bboost\b/i)
    expect(PUBLISH_FEE_COPY.whyFeeIncludes).not.toMatch(/\bboost\b/i)
  })

  test('directory CTA support line respects fee switch and allCategories', () => {
    expect(directoryCtaSupportLine({ feeEnabled: false, listingCount: 290 })).not.toMatch(/€19/)
    expect(directoryCtaSupportLine({ feeEnabled: false, listingCount: 290 })).toMatch(/290 vetted/)
    expect(
      directoryCtaSupportLine({ feeEnabled: true, allCategories: true, listingCount: 290 }),
    ).toMatch(/€19 once/)
    expect(
      directoryCtaSupportLine({ feeEnabled: true, allCategories: false, listingCount: 290 }),
    ).toMatch(/Most categories are free/)
    expect(
      directoryCtaSupportLine({ feeEnabled: true, allCategories: false, listingCount: 290 }),
    ).toMatch(/eSIM, TravelTech, Software, App/)
  })

  test('What you get permanent-home bullet is neutral in rollback mode', () => {
    const all = publishFeeValueBenefits(true)
    const gated = publishFeeValueBenefits(false)
    expect(all.at(-1)).toBe(PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_ALL)
    expect(all.at(-1)).toMatch(/pay once/i)
    expect(gated.at(-1)).toBe(PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_GATED)
    expect(gated.at(-1)).not.toMatch(/pay once/i)
    expect(gated.at(-1)).toMatch(/free edits anytime/i)
    // Fee master switch off must not say “pay once” even when allCategories is true.
    expect(publishFeeValueBenefits(true, false).at(-1)).toBe(PUBLISH_FEE_VALUE_BENEFIT_PERMANENT_GATED)
    expect(publishFeeValueBenefits(true, false).at(-1)).not.toMatch(/pay once/i)
  })

  test('rollback mode: free category (Coworking) submits without publish-fee checkout', () => {
    const rollback = {
      enabled: true,
      allCategories: false,
      gatedCategories: DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories,
    }
    // API: needsPublishFee → false → submitForReview true, no awaiting_publish_fee / checkout
    expect(requiresPublishFee({ category: 'Coworking', isNewListing: true, config: rollback })).toBe(false)
    expect(isPublishFeeGatedCategory('Coworking', rollback)).toBe(false)
    expect(requiresPublishFee({ category: 'eSim', isNewListing: true, config: rollback })).toBe(true)
    expect(isPublishFeeGatedCategory('eSim', rollback)).toBe(true)

    const api = readFileSync(
      path.join(import.meta.dir, '../src/pages/api/directory-add-listing.ts'),
      'utf8',
    )
    expect(api).toContain('requiresPublishFee')
    expect(api).toMatch(/const needsPublishFee =\s*needsFeaturedPayment \|\|\s*requiresPublishFee\(/)
    expect(api).toMatch(/const submitForReview = !needsPublishFee/)
    expect(api).toMatch(/requires_publish_fee:\s*needsPublishFee/)

    const page = readFileSync(path.join(import.meta.dir, '../src/pages/nomad-directory-add.astro'), 'utf8')
    expect(page).toMatch(/if \(data\.requires_publish_fee\)/)
    expect(page).toContain('startPublishFeeCheckout')
    expect(page).toContain('DirectoryEntryCard')
    expect(page).toContain('data-example-listing')
    expect(page).toContain('Example listing')
  })

  test('ListYourProjectFooter description follows fee switch via directoryCtaSupportLine', () => {
    const footer = readFileSync(
      path.join(import.meta.dir, '../src/components/ListYourProjectFooter.astro'),
      'utf8',
    )
    expect(footer).toContain('directoryCtaSupportLine')
    expect(footer).not.toMatch(/€19 once, full refund if we don’t approve your listing\.'/)
  })

  test('price is 1900 EUR cents', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.amountCents).toBe(1900)
    expect(publishFeeAmountCents()).toBe(1900)
  })

  test('checkout line item uses DIRECTORY_PUBLISH_FEE_PRICE_ID when set, else price_data', () => {
    expect(DIRECTORY_PUBLISH_FEE_PRICE_ENV).toBe('DIRECTORY_PUBLISH_FEE_PRICE_ID')
    expect(resolvePublishFeePriceId('price_test_publish_fee')).toBe('price_test_publish_fee')
    expect(resolvePublishFeePriceId('DIRECTORY_PUBLISH_FEE_PRICE_ID_PLACEHOLDER')).toBe(null)
    expect(resolvePublishFeePriceId('')).toBe(null)
    const withPrice = publishFeeCheckoutLineItem({ priceId: resolvePublishFeePriceId('price_test_publish_fee') })
    expect(withPrice).toEqual({ price: 'price_test_publish_fee', quantity: 1 })
    const inline = publishFeeCheckoutLineItem({
      priceId: resolvePublishFeePriceId('DIRECTORY_PUBLISH_FEE_PRICE_ID_PLACEHOLDER'),
    })
    expect(inline.price_data?.unit_amount).toBe(1900)
    expect(inline.price_data?.currency).toBe('eur')
  })

  test('does not hardcode a live Stripe price id', () => {
    const src = readFileSync(path.join(import.meta.dir, '../src/utils/directory-publish-fee.ts'), 'utf8')
    expect(src).not.toMatch(/price_1Unev9EJuUtwGv3RK4fFcu2P/)
    expect(src).not.toMatch(/DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID/)
  })

  test('reject refunds only paid publish fees on brand-new listings', () => {
    expect(shouldRefundPublishFeeOnReject(false, { status: 'paid' })).toBe(true)
    expect(shouldRefundPublishFeeOnReject(true, { status: 'paid' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, { status: 'refunded' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, null)).toBe(false)
  })

  test('admin badge maps order status including manual refund', () => {
    // With Test 5 tiersEnabled, plain paid maps to paid_basic (legacy paid still accepted for refunded).
    expect(publishFeeAdminBadge({ status: 'paid' })).toBe(
      DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled ? 'paid_basic' : 'paid',
    )
    expect(publishFeeAdminBadge({ status: 'refunded' })).toBe('refunded')
    expect(publishFeeAdminBadge({ status: 'paid', refund_manual_needed: true })).toBe('manual_refund')
    expect(publishFeeAdminBadge({ status: 'refunded', refund_manual_needed: true })).toBe('refunded')
    expect(publishFeeAdminBadge(null)).toBe(null)
  })
})

describe('1 — publish_fee_subject grandfathering (mirrors DB)', () => {
  test('pre-launch pending / rejected / draft (subject=false) can always reach pending', () => {
    for (const category of ['eSim', 'Software', 'App']) {
      expect(
        listingMayReachPendingWithoutPublishFee({
          publishFeeSubject: false,
          category,
          hasSatisfiedPublishFee: false,
          config: on,
        }),
      ).toBe(true)
      expect(requiresPublishFee({ category, publishFeeSubject: false, config: on })).toBe(false)
    }
  })

  test('new gated subject without payment cannot reach pending', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: true,
        category: 'eSim',
        hasSatisfiedPublishFee: false,
        config: on,
      }),
    ).toBe(false)
  })

  test('draft subject switched to free category can submit; switching back still needs fee', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: true,
        category: 'Coworking',
        hasSatisfiedPublishFee: false,
        config: on,
      }),
    ).toBe(true)
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: true,
        category: 'Software',
        hasSatisfiedPublishFee: false,
        config: on,
      }),
    ).toBe(false)
  })

  test('paid-then-refunded resubmission is free (satisfied = paid or refunded)', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: true,
        category: 'App',
        hasSatisfiedPublishFee: true,
        config: on,
      }),
    ).toBe(true)
    expect(
      requiresPublishFee({
        category: 'App',
        publishFeeSubject: true,
        hasSatisfiedPublishFee: true,
        config: on,
      }),
    ).toBe(false)
  })

  test('subject migration + save_gate SQL encode grandfathering and service_role', () => {
    const subjectSql = readFileSync(
      path.join(import.meta.dir, '../supabase/migrations/20261217000003_directory_publish_fee_subject.sql'),
      'utf8',
    )
    expect(subjectSql).toContain('publish_fee_subject boolean not null default false')
    expect(subjectSql).toContain('directory_listing_has_satisfied_publish_fee')
    expect(subjectSql).toContain("status in ('paid', 'refunded')")
    expect(subjectSql).toContain('grant execute on function public.directory_save_listing')
    expect(subjectSql).toContain('service_role')
    expect(subjectSql).toMatch(/subject := public\.directory_category_requires_publish_fee/)
    expect(subjectSql).toMatch(/needs_fee := subject/)

    const gateSql = readFileSync(
      path.join(import.meta.dir, '../supabase/migrations/20261217000002_directory_publish_fee_save_gate.sql'),
      'utf8',
    )
    expect(gateSql).toMatch(/select false;/)
    expect(gateSql).toContain('service_role')
  })

  test('post-launch free→gated switch marks subject for draft, pending, and rejected', () => {
    const launchAt = '2026-12-17T12:00:00.000Z'
    const postLaunch = '2026-12-17T15:00:00.000Z'
    for (const _status of ['draft', 'pending', 'rejected']) {
      expect(
        shouldBecomePublishFeeSubjectOnUpdate({
          alreadySubject: false,
          grandfathered: false,
          category: 'eSim',
          storedCategory: 'Coworking',
          hadPublished: false,
          createdAt: postLaunch,
          launchAt,
          config: on,
        }),
      ).toBe(true)
    }
    const subject = publishFeeSubjectAfterUpdate({
      alreadySubject: false,
      category: 'eSim',
      storedCategory: 'Coworking',
      hadPublished: false,
      createdAt: postLaunch,
      launchAt,
      config: on,
    })
    expect(subject).toBe(true)
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: subject,
        category: 'eSim',
        hasSatisfiedPublishFee: false,
        config: on,
      }),
    ).toBe(false)
  })

  test('pre-launch free→gated switch stays exempt', () => {
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'Software',
        storedCategory: 'Coworking',
        hadPublished: false,
        createdAt: '2026-12-01T00:00:00.000Z',
        launchAt: '2026-12-17T12:00:00.000Z',
        config: on,
      }),
    ).toBe(false)
  })

  test('already gated stored category or published stays exempt on category switch', () => {
    const launchAt = '2026-12-17T12:00:00.000Z'
    const postLaunch = '2026-12-17T15:00:00.000Z'
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'App',
        storedCategory: 'Software',
        hadPublished: false,
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(false)
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'App',
        storedCategory: 'Coworking',
        hadPublished: true,
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(false)
  })

  test('submitted while fee off (grandfathered) never becomes subject on resubmit', () => {
    const launchAt = '2026-12-17T12:00:00.000Z'
    const createdDuringGap = '2026-12-17T10:00:00.000Z'
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        grandfathered: true,
        category: 'Software',
        storedCategory: 'Software',
        hadPublished: false,
        createdAt: createdDuringGap,
        launchAt,
        config: on,
      }),
    ).toBe(false)
    expect(
      listingMayReachPendingWithoutPublishFee({
        publishFeeSubject: false,
        category: 'Software',
        hasSatisfiedPublishFee: false,
        config: on,
      }),
    ).toBe(true)
  })

  test('null launch_at (fee not yet enabled) never marks subject', () => {
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'eSim',
        storedCategory: 'Coworking',
        hadPublished: false,
        createdAt: '2026-12-17T15:00:00.000Z',
        launchAt: null,
        config: on,
      }),
    ).toBe(false)
  })

  test('settings + grandfather migrations encode launch-on-enable, RLS, and free→gated flip', () => {
    const settingsSql = readFileSync(
      path.join(
        import.meta.dir,
        '../supabase/migrations/20261217000004_directory_publish_fee_subject_on_category_switch.sql',
      ),
      'utf8',
    )
    expect(settingsSql).toContain('directory_publish_fee_settings')
    expect(settingsSql).toContain('enable row level security')
    expect(settingsSql).toContain('revoke all on table public.directory_publish_fee_settings')
    expect(settingsSql).toContain('anon, authenticated')

    const sql = readFileSync(
      path.join(
        import.meta.dir,
        '../supabase/migrations/20261217000005_directory_publish_fee_grandfather_and_category_switch.sql',
      ),
      'utf8',
    )
    expect(sql).toContain('publish_fee_grandfathered')
    expect(sql).toContain('directory_publish_fee_ensure_launch_at')
    expect(sql).toContain('directory_category_is_publish_fee_gated_label')
    expect(sql).toContain('row_created_at >= launch_at')
    expect(sql).toContain('not public.directory_category_is_publish_fee_gated_label(stored_category)')
    expect(sql).toContain('publish_fee_subject=subject')
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('service_role')
  })

  test('Conversion Test 4 SQL toggle expands gated labels to all categories with rollback path', () => {
    const sql = readFileSync(
      path.join(import.meta.dir, '../supabase/migrations/20261222000001_directory_publish_fee_all_categories.sql'),
      'utf8',
    )
    expect(sql).toContain('directory_publish_fee_all_categories')
    expect(sql).toContain('select true')
    expect(sql).toContain("'eSim', 'TravelTech', 'Software', 'App'")
    expect(sql).toContain('directory_category_is_publish_fee_gated_label')
  })
})

describe('2 — confirm-only success / analytics after Checkout return', () => {
  test('?publish_fee=paid alone is retry; confirmed payment is success', () => {
    expect(publishFeePaidReturnUi(false)).toBe('retry')
    expect(publishFeePaidReturnUi(true)).toBe('success')
    expect(shouldFirePublishFeePaidAnalytics(false)).toBe(false)
    expect(shouldFirePublishFeePaidAnalytics(true)).toBe(true)
  })
})

describe('3 — webhook pending transition + retryable failures', () => {
  test('listing transition ok only when pending and awaiting cleared', () => {
    expect(listingPublishFeeTransitionOk({ status: 'pending', awaiting_publish_fee: false })).toBe(true)
    expect(listingPublishFeeTransitionOk({ status: 'draft', awaiting_publish_fee: false })).toBe(false)
    expect(listingPublishFeeTransitionOk({ status: 'pending', awaiting_publish_fee: true })).toBe(false)
    expect(listingPublishFeeTransitionOk(null)).toBe(false)
  })

  test('only draft+awaiting may move to pending — never approved/rejected/pending', () => {
    expect(listingAwaitingPublishFeePayment({ status: 'draft', awaiting_publish_fee: true })).toBe(true)
    expect(shouldMoveListingToPendingAfterPublishFee({ status: 'draft', awaiting_publish_fee: true })).toBe(true)
    expect(shouldMoveListingToPendingAfterPublishFee({ status: 'pending', awaiting_publish_fee: false })).toBe(false)
    expect(shouldMoveListingToPendingAfterPublishFee({ status: 'approved', awaiting_publish_fee: false })).toBe(false)
    expect(shouldMoveListingToPendingAfterPublishFee({ status: 'rejected', awaiting_publish_fee: false })).toBe(false)
    expect(shouldMoveListingToPendingAfterPublishFee({ status: 'draft', awaiting_publish_fee: false })).toBe(false)
  })

  test('active paid-order unique violations are detected for duplicate Checkout', () => {
    expect(
      isActivePublishFeeUniqueViolation({
        code: '23505',
        message: 'duplicate key value violates unique constraint "directory_publish_fee_orders_one_paid_per_listing"',
      }),
    ).toBe(true)
    expect(
      isActivePublishFeeUniqueViolation({
        code: '23505',
        message: 'duplicate key value violates unique constraint "directory_publish_fee_orders_stripe_session_id_key"',
      }),
    ).toBe(false)
  })

  test('duplicate refund idempotency keys are stable', () => {
    expect(duplicatePublishFeeRefundIdempotencyKey('cs_abc')).toBe('directory-publish-fee-dup-refund:cs_abc')
    expect(publishFeeRefundIdempotencyKey('ord_1')).toBe('directory-publish-fee-refund:ord_1')
  })
})

describe('5 — never mark refunded without Stripe success', () => {
  test('missing payment_intent plans manual flag, not refunded status', () => {
    expect(publishFeeRejectRefundPlan({ status: 'paid', payment_intent: null })).toBe('manual_flag')
    expect(publishFeeRejectRefundPlan({ status: 'paid', payment_intent: '' })).toBe('manual_flag')
    expect(publishFeeRejectRefundPlan({ status: 'paid', payment_intent: 'pi_123' })).toBe('stripe_refund')
    expect(publishFeeRejectRefundPlan({ status: 'refunded', payment_intent: 'pi_123' })).toBe('skip')
    expect(publishFeeRejectRefundPlan(null)).toBe('skip')
  })
})

describe('VAT-ready publish fee Checkout session params', () => {
  const listingId = '11111111-2222-3333-4444-555555555555'
  const category = 'Software'
  const lineItems = [publishFeeCheckoutLineItem({ priceId: null })]
  const metadata = {
    product_type: PUBLISH_FEE_PRODUCT_TYPE,
    listing_id: listingId,
    category,
  }
  const baseInput = {
    listingId,
    category,
    successUrl: 'https://example.com/ok/',
    cancelUrl: 'https://example.com/cancel/',
    lineItems,
    metadata,
  }

  function assertVatInvoiceFlags(params) {
    expect(params.mode).toBe('payment')
    expect(params.adaptive_pricing).toEqual({ enabled: false })
    expect(params.billing_address_collection).toBe('required')
    expect(params.tax_id_collection).toEqual({ enabled: true })
    expect(params.invoice_creation?.enabled).toBe(true)
    expect(params.invoice_creation?.invoice_data?.description).toBe(
      'Nomad Directory one-time permanent listing fee',
    )
    expect(params.invoice_creation?.invoice_data?.metadata).toEqual({
      product_type: PUBLISH_FEE_PRODUCT_TYPE,
      listing_id: listingId,
      category,
      publish_tier: 'basic',
    })
  }

  function assertNoMutuallyExclusiveCustomerParams(params) {
    const hasCustomer = Object.prototype.hasOwnProperty.call(params, 'customer')
    const hasCustomerCreation = Object.prototype.hasOwnProperty.call(params, 'customer_creation')
    const hasCustomerEmail = Object.prototype.hasOwnProperty.call(params, 'customer_email')
    if (hasCustomer) {
      expect(hasCustomerCreation).toBe(false)
      expect(hasCustomerEmail).toBe(false)
    }
    if (hasCustomerCreation || hasCustomerEmail) {
      expect(hasCustomer).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(params, 'customer_update')).toBe(false)
    }
  }

  test('existing stripe_customer_id uses customer + customer_update only', () => {
    const params = buildPublishFeeCheckoutSessionParams({
      ...baseInput,
      stripeCustomerId: 'cus_existing_123',
      customerEmail: 'owner@example.com',
    })
    assertVatInvoiceFlags(params)
    assertNoMutuallyExclusiveCustomerParams(params)
    expect(params.customer).toBe('cus_existing_123')
    expect(params.customer_update).toEqual({ name: 'auto', address: 'auto' })
    expect(params).not.toHaveProperty('customer_creation')
    expect(params).not.toHaveProperty('customer_email')
  })

  test('new customer with email uses customer_creation + customer_email', () => {
    const params = buildPublishFeeCheckoutSessionParams({
      ...baseInput,
      stripeCustomerId: null,
      customerEmail: 'owner@example.com',
    })
    assertVatInvoiceFlags(params)
    assertNoMutuallyExclusiveCustomerParams(params)
    expect(params.customer_creation).toBe('always')
    expect(params.customer_email).toBe('owner@example.com')
    expect(params).not.toHaveProperty('customer')
    expect(params).not.toHaveProperty('customer_update')
  })

  test('new customer without email uses customer_creation only', () => {
    const params = buildPublishFeeCheckoutSessionParams({
      ...baseInput,
      stripeCustomerId: '',
      customerEmail: '',
    })
    assertVatInvoiceFlags(params)
    assertNoMutuallyExclusiveCustomerParams(params)
    expect(params.customer_creation).toBe('always')
    expect(params).not.toHaveProperty('customer')
    expect(params).not.toHaveProperty('customer_email')
    expect(params).not.toHaveProperty('customer_update')
  })

  test('checkout API wires the VAT-ready helper', () => {
    const source = readFileSync(
      path.join(import.meta.dir, '../src/pages/api/directory-publish-fee-checkout.ts'),
      'utf8',
    )
    expect(source).toContain('buildPublishFeeCheckoutSessionParams')
    expect(source).toContain('stripeCustomerId: priorBilling?.stripe_customer_id')
    expect(source).toContain('customerEmail: user.email')
    expect(source).toContain('fee_scope')
    // Starting Checkout resets the recovery wait so we never email while the buyer is paying.
    expect(source).toContain("nudgePublishFeeRecoveryUnpaid(listingId, 'checkout_started')")
    const helper = readFileSync(path.join(import.meta.dir, '../src/utils/directory-publish-fee.ts'), 'utf8')
    expect(helper).toContain("billing_address_collection: 'required'")
    expect(helper).toContain('tax_id_collection: { enabled: true }')
    expect(helper).toContain('invoice_creation:')
  })

  test('checkout line item description is permanent listing fee (not crowded-only)', () => {
    const inline = publishFeeCheckoutLineItem({ priceId: null })
    expect(inline.price_data?.product_data?.description).toMatch(/permanent fee/i)
    expect(inline.price_data?.product_data?.description).not.toMatch(/crowded/i)
  })
})
