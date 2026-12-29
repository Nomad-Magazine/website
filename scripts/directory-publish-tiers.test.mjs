import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  BASIC_PUBLISH_TIER,
  DIRECTORY_PUBLISH_FEE_CONFIG,
  FEATURED_PROFILE_PRODUCT_TIER,
  PUBLISH_FEE_COPY,
  PUBLISH_FEE_TIERS_ENABLED,
  buildPublishFeeCheckoutSessionParams,
  directoryPublishFeeEnvBinding,
  isDirectoryPublishFeeTiersEnabled,
  isPublishTierId,
  orderPublishTierId,
  publishFeeAdminBadge,
  publishFeeCheckoutLineItem,
  publishFeeUiCopy,
  publishTiersAmountCents,
  publishTiersLabel,
  readPublishFeeTiersEnabledFromEnv,
  resolvePublishTierId,
} from '../src/utils/directory-publish-fee.ts'
import {
  FEATURED_PROFILE_LIMITS,
  featuredProfilePath,
  isAllowedFeaturedScreenshot,
  isFeaturedProfileComplete,
  normalizeFeaturedProfile,
  reconcileFeaturedScreenshots,
  seedFeaturedProfileFromListing,
  validateFeaturedProfile,
} from '../src/utils/directory-featured-profile.ts'

const root = path.join(import.meta.dir, '..')

describe('Conversion Test 5 publish tiers config', () => {
  test('tiersEnabled defaults OFF for deploy-before-migration safety', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled).toBe(false)
    expect(PUBLISH_FEE_TIERS_ENABLED).toBe(false)
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.amountCents).toBe(1900)
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.featuredProfileAmountCents).toBe(1900)
  })

  test('DIRECTORY_PUBLISH_FEE_TIERS_ENABLED env overrides config', () => {
    expect(isDirectoryPublishFeeTiersEnabled('false', { tiersEnabled: true })).toBe(false)
    expect(isDirectoryPublishFeeTiersEnabled('true', { tiersEnabled: false })).toBe(true)
    expect(isDirectoryPublishFeeTiersEnabled('', { tiersEnabled: true })).toBe(true)
    expect(isDirectoryPublishFeeTiersEnabled(undefined, { tiersEnabled: false })).toBe(false)
  })

  test('shared env resolver honors binding for page/checkout/webhook', () => {
    expect(readPublishFeeTiersEnabledFromEnv({ DIRECTORY_PUBLISH_FEE_TIERS_ENABLED: 'true' }, { tiersEnabled: false })).toBe(
      true,
    )
    expect(readPublishFeeTiersEnabledFromEnv({ DIRECTORY_PUBLISH_FEE_TIERS_ENABLED: 'false' }, { tiersEnabled: true })).toBe(
      false,
    )
    expect(readPublishFeeTiersEnabledFromEnv({}, { tiersEnabled: false })).toBe(false)
    expect(readPublishFeeTiersEnabledFromEnv({}, { tiersEnabled: true })).toBe(true)
    expect(
      directoryPublishFeeEnvBinding(
        { DIRECTORY_PUBLISH_FEE_TIERS_ENABLED: 'DIRECTORY_PUBLISH_FEE_TIERS_ENABLED_PLACEHOLDER' },
        'DIRECTORY_PUBLISH_FEE_TIERS_ENABLED',
      ),
    ).toBeUndefined()
    const sync = readFileSync(path.join(root, 'src/utils/directory-publish-fee-stripe-sync.ts'), 'utf8')
    expect(sync).toContain('readPublishFeeTiersEnabledFromEnv')
    expect(sync).toContain("from 'cloudflare:workers'")
    const checkout = readFileSync(path.join(root, 'src/pages/api/directory-publish-fee-checkout.ts'), 'utf8')
    expect(checkout).toContain('readPublishFeeTiersEnabledFromEnv')
  })

  test('flipping tiersEnabled true enables Test 5 copy; false restores Test 4', () => {
    const tiers = publishFeeUiCopy({ allCategories: true, tiersEnabled: true })
    const test4 = publishFeeUiCopy({ allCategories: true, tiersEnabled: false })
    expect(tiers.tiersEnabled).toBe(true)
    expect(tiers.hero).toContain('Free to submit')
    expect(tiers.hero).not.toContain('€49')
    expect(test4.tiersEnabled).toBe(false)
    expect(test4.noticeHeading).toContain('€19')
    expect(test4.hero).not.toContain('€49')
  })

  test('server resolves tier and amount; never trusts client for featured unlock price', () => {
    expect(resolvePublishTierId('featured_profile', { tiersEnabled: true })).toBe(FEATURED_PROFILE_PRODUCT_TIER)
    expect(resolvePublishTierId('basic', { tiersEnabled: true })).toBe(BASIC_PUBLISH_TIER)
    expect(resolvePublishTierId('nope', { tiersEnabled: true })).toBe(BASIC_PUBLISH_TIER)
    expect(resolvePublishTierId('featured_profile', { tiersEnabled: false })).toBe(BASIC_PUBLISH_TIER)
    expect(publishTiersAmountCents('basic', { tiersEnabled: true, amountCents: 1900, featuredProfileAmountCents: 1900 })).toBe(0)
    expect(publishTiersAmountCents('basic')).toBe(1900)
    expect(publishTiersAmountCents('featured_profile')).toBe(1900)
    expect(publishTiersLabel('featured_profile')).toBe('Featured Profile')
    expect(publishTiersLabel('basic')).toBe('No thanks, submit my free listing')
  })

  test('checkout line item uses tier-specific amount and product name', () => {
    const basic = publishFeeCheckoutLineItem({ tier: 'basic' })
    const featured = publishFeeCheckoutLineItem({ tier: 'featured_profile' })
    expect(basic.price_data?.unit_amount).toBe(1900)
    expect(featured.price_data?.unit_amount).toBe(1900)
    expect(String(featured.price_data?.product_data?.name || '')).toContain('Featured Profile')
    expect(String(basic.price_data?.product_data?.name || '').toLowerCase()).not.toContain('boost')
    expect(String(featured.price_data?.product_data?.description || '').toLowerCase()).not.toContain('boost')
  })

  test('VAT checkout session includes publish_tier in invoice metadata', () => {
    const params = buildPublishFeeCheckoutSessionParams({
      listingId: '11111111-1111-4111-8111-111111111111',
      category: 'Coworking',
      tier: 'featured_profile',
      successUrl: 'https://example.com/ok/',
      cancelUrl: 'https://example.com/cancel/',
      lineItems: [publishFeeCheckoutLineItem({ tier: 'featured_profile' })],
      metadata: { product_type: 'directory_publish_fee', publish_tier: 'featured_profile' },
      customerEmail: 'owner@example.com',
    })
    expect(params.invoice_creation?.invoice_data?.metadata?.publish_tier).toBe('featured_profile')
    expect(String(params.invoice_creation?.invoice_data?.description || '')).toContain('Featured Profile')
    expect(params.tax_id_collection?.enabled).toBe(true)
  })

  test('admin badge distinguishes featured vs basic; plain paid when tiers off', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled).toBe(false)
    expect(publishFeeAdminBadge({ status: 'paid', amount: 1900, tier: 'basic' })).toBe('paid')
    expect(publishFeeAdminBadge({ status: 'paid', amount: 4900, tier: 'featured_profile' })).toBe(
      'paid_featured',
    )
    expect(orderPublishTierId({ amount: 4900, tier: null })).toBe('featured_profile')
    expect(orderPublishTierId({ amount: 1900, tier: null })).toBe('basic')
    expect(isPublishTierId('featured_profile')).toBe(true)
    expect(isPublishTierId('free')).toBe(false)
  })
})

describe('Featured Profile payload + permissions helpers', () => {
  test('path uses managed listing uuid with trailing slash', () => {
    expect(featuredProfilePath('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe(
      '/nomad_directory/p/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/',
    )
  })

  test('seed from listing provides a sensible incomplete profile', () => {
    const seed = seedFeaturedProfileFromListing({
      title: 'Atlas CoWork',
      description: 'Quiet desks for remote teams.',
      category: 'Coworking',
    })
    expect(seed.body).toContain('Quiet desks')
    expect(seed.features).toHaveLength(3)
    expect(seed.faqs.length).toBeGreaterThanOrEqual(1)
    expect(isFeaturedProfileComplete(seed)).toBe(false)
  })

  test('strict validation requires structured fields and screenshots', () => {
    const incomplete = normalizeFeaturedProfile({ body: 'Hello world project story here.' })
    expect(validateFeaturedProfile(incomplete).body).toBeUndefined()
    const strictErrors = validateFeaturedProfile(incomplete, { strict: true })
    expect(strictErrors.pricing_model).toBeTruthy()
    expect(strictErrors.features).toBeTruthy()
    expect(strictErrors.screenshots).toBeTruthy()

    const complete = normalizeFeaturedProfile({
      body: 'A longer project story for digital nomads who need reliable coworking.',
      pricing_model: 'From €99/week',
      best_for: 'Remote teams',
      features: ['Fast Wi‑Fi', 'Meeting rooms', 'Community events'],
      faqs: [{ question: 'Where are you?', answer: 'Lisbon.' }],
      screenshots: ['storage://a.webp', 'storage://b.webp', 'storage://c.webp'],
    })
    expect(validateFeaturedProfile(complete, { strict: true })).toEqual({})
    expect(isFeaturedProfileComplete(complete)).toBe(true)
    expect(FEATURED_PROFILE_LIMITS.screenshotMin).toBe(3)
    expect(FEATURED_PROFILE_LIMITS.featureCount).toBe(3)
  })

  test('screenshots must be storage:// paths; reconcile drops arbitrary URLs', () => {
    expect(isAllowedFeaturedScreenshot('storage://owner/a.webp')).toBe(true)
    expect(isAllowedFeaturedScreenshot('https://evil.example/x.webp')).toBe(false)
    expect(isAllowedFeaturedScreenshot('storage://')).toBe(false)
    const reconciled = reconcileFeaturedScreenshots({
      existing: ['storage://owner/a.webp', 'storage://owner/b.webp'],
      requested: ['storage://owner/a.webp', 'https://evil.example/x.webp', 'storage://other/c.webp'],
      uploaded: ['storage://owner/c.webp'],
    })
    expect(reconciled).toEqual(['storage://owner/a.webp', 'storage://owner/c.webp'])
    const normalized = normalizeFeaturedProfile({
      body: 'x',
      screenshots: ['https://evil.example/x.webp', 'storage://ok.webp'],
    })
    expect(normalized.screenshots).toEqual(['storage://ok.webp'])
  })

  test('user-facing fee copy never says boost', () => {
    const ui = publishFeeUiCopy({ allCategories: true, tiersEnabled: true })
    const blob = [
      ui.hero,
      ui.noticeBody,
      ui.whyFeeReason,
      ui.whyFeeIncludes,
      ui.soldOutSubmit,
      ui.marketingIntro,
      ui.marketingTierBlurb,
    ]
      .join(' ')
      .toLowerCase()
    expect(blob).not.toContain('boost')
  })
})

describe('Conversion Test 5 SQL migration + switchback + security', () => {
  test('migration defines featured profiles, moderation, and service-role-only writes', () => {
    const sql = readFileSync(
      path.join(root, 'supabase/migrations/20261229000001_directory_publish_fee_tiers.sql'),
      'utf8',
    )
    expect(sql).not.toContain('directory_publish_fee_tiers_enabled')
    expect(sql).toContain('directory_featured_profiles')
    expect(sql).toContain('featured_profile')
    expect(sql).toContain('directory_public_featured_profile')
    expect(sql).toContain('directory_public_featured_profile_ids')
    expect(sql).toContain('publish_tier')
    expect(sql).toContain('published jsonb')
    expect(sql).toContain("status in ('draft', 'pending', 'approved')")
    expect(sql).toContain('fp.published is not null')
    expect(sql).toContain('grant select on public.directory_featured_profiles to authenticated')
    expect(sql).toContain('drop policy if exists "Owners update own featured profiles"')
    expect(sql).not.toMatch(/create policy "Owners update own featured profiles"/)
  })

  test('tiers gate migration allows free submits when Test 5 DB switch is on', () => {
    const sql = readFileSync(
      path.join(root, 'supabase/migrations/20261229000002_directory_publish_fee_tiers_gate.sql'),
      'utf8',
    )
    expect(sql).toContain('directory_publish_fee_tiers_enabled')
    expect(sql).toMatch(/select false/)
    expect(sql).toContain('directory_category_requires_publish_fee')
    expect(sql).toContain('not public.directory_publish_fee_tiers_enabled()')
    expect(sql).toContain('directory_publish_fee_test_enabled()')
    // Default false preserves Test 4 until both app + DB switches flip.
    expect(sql).toMatch(/Default false preserves Test 4/i)
  })

  test('checkout and admin never SELECT publish_tier while Test 5 is off', () => {
    const checkout = readFileSync(path.join(root, 'src/pages/api/directory-publish-fee-checkout.ts'), 'utf8')
    expect(checkout).toContain('Deploy-before-migration')
    expect(checkout).toContain('const listingSelect = tiersEnabled')
    expect(checkout).toContain(
      'id, owner_id, published, status, awaiting_publish_fee, publish_fee_subject, publish_tier, draft, boost_plan',
    )
    expect(checkout).toContain(
      'id, owner_id, published, status, awaiting_publish_fee, publish_fee_subject, draft, boost_plan',
    )

    const admin = readFileSync(path.join(root, 'src/pages/console/admin/directory.astro'), 'utf8')
    expect(admin).toContain('Deploy-before-migration')
    expect(admin).toContain('tiersOnForSelect')
    expect(admin).toContain('const listingSelect = tiersOnForSelect')

    const featuredApi = readFileSync(path.join(root, 'src/pages/api/directory-featured-profile.ts'), 'utf8')
    expect(featuredApi).toContain('readPublishFeeTiersEnabledFromEnv')
    expect(featuredApi).toContain('Featured Profile is not available right now.')
    expect(featuredApi).toContain('PUBLISH_FEE_COPY.tierFeaturedPrice')
    expect(featuredApi).not.toContain('€49')
  })

  test('checkout API enforces server-side tier amounts', () => {
    const src = readFileSync(path.join(root, 'src/pages/api/directory-publish-fee-checkout.ts'), 'utf8')
    expect(src).toContain('publish_tier')
    expect(src).toContain('publishTiersAmountCents')
    expect(src).toContain('resolvePublishTierId')
    expect(src).toContain('DIRECTORY_FEATURED_PROFILE_PRICE')
  })

  test('webhook unlocks featured only when tiers on; skips restore after refund', () => {
    const src = readFileSync(path.join(root, 'src/utils/directory-publish-fee-stripe-sync.ts'), 'utf8')
    expect(src).toContain('ensureFeaturedProfileSeeded')
    expect(src).toContain('setListingPublishTier')
    expect(src).toContain('expectedMin')
    expect(src).toContain('FEATURED_PROFILE_PRODUCT_TIER')
    expect(src).toContain("existing.status !== 'paid'")
    expect(src).toContain('publishTiersFeatureOn')
    expect(src).toContain('publishTiersFeatureOn() ? { tier }')
  })

  test('order insert omits tier unless provided (deploy-safe)', () => {
    const src = readFileSync(path.join(root, 'src/utils/directory-publish-fee-store.ts'), 'utf8')
    expect(src).toContain("row.tier === 'basic' || row.tier === 'featured_profile'")
    expect(src).toContain('payload.tier = row.tier')
  })

  test('featured profile API gates access and reconciles screenshots server-side', () => {
    const src = readFileSync(path.join(root, 'src/pages/api/directory-featured-profile.ts'), 'utf8')
    expect(src).toContain("publish_tier !== 'featured_profile'")
    expect(src).toContain('assertOwnerFeaturedAccess')
    expect(src).toContain('updateFeaturedProfile')
    expect(src).toContain('reconcileFeaturedScreenshots')
  })

  test('featured edits queue listing review; approval promotes published snapshot', () => {
    const store = readFileSync(path.join(root, 'src/utils/directory-featured-profile-store.ts'), 'utf8')
    expect(store).toContain("nextStatus: FeaturedProfileStatus = listingAlreadyLive ? 'pending' : 'draft'")
    expect(store).toContain("status: 'pending'")
    expect(store).toContain('promoteFeaturedProfileOnListingApproval')
    const admin = readFileSync(path.join(root, 'src/pages/console/admin/directory.astro'), 'utf8')
    expect(admin).toContain('promoteFeaturedProfileOnListingApproval')
  })

  test('success page uses payment-status tier, not URL publish_tier', () => {
    const add = readFileSync(path.join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(add).toContain('Tier comes from verified Stripe/order via payment-status')
    expect(add).not.toMatch(/params\.get\('publish_tier'\)/)
    const status = readFileSync(path.join(root, 'src/pages/api/directory-publish-fee-payment-status.ts'), 'utf8')
    expect(status).toContain('findPublishFeeOrderBySessionId')
    expect(status).toContain('orderPublishTierId')
  })

  test('multi-step submit labels for Test 5 featured vs free', () => {
    const add = readFileSync(path.join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(add).toContain('PUBLISH_FEE_COPY.tierFeaturedCta')
    expect(add).toContain('Submit free listing')
    expect(add).toContain("body.set('publish_tier'")
    expect(add).toContain('trackDirectoryAddFeaturedUpsellShown')
    expect(add).toContain('trackDirectoryAddFeaturedUpgradeClicked')
    expect(add).toContain('trackDirectoryAddFeaturedCheckout')
    expect(add).toContain('data-step="featured"')
    expect(add).toContain('data-done-featured-upgrade')
    expect(add).toContain('data-compare-basic-title')
    expect(add).toContain('hideFeaturedUpgrade')
    expect(add).toContain("selectedPublishTier !== 'featured_profile'")
  })

  test('Featured risk-reversal copy is scoped to new submissions', () => {
    expect(PUBLISH_FEE_COPY.tierFeaturedRiskReversal).toMatch(/new listing/i)
    expect(PUBLISH_FEE_COPY.tierFeaturedRiskReversal).not.toMatch(/already live|upgrade after/i)
  })

  test('tiers-off Promote and done-screen copy match Test 4 / main', () => {
    const add = readFileSync(path.join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(add).toContain('€19 once · permanent listing · no Featured spot')
    expect(add).toContain('{publishFeeCopy.donePendingBody}')
    expect(add).toContain('{publishFeeCopy.doneUnconfirmedBody}')
    const off = publishFeeUiCopy({ allCategories: true, tiersEnabled: false })
    expect(off.donePendingBody).toBe(PUBLISH_FEE_COPY.donePendingBody)
    expect(off.doneUnconfirmedBody).toBe(PUBLISH_FEE_COPY.doneUnconfirmedBody)
    expect(off.donePayButton).toBe(PUBLISH_FEE_COPY.donePayButton)
    expect(add).not.toContain('Optional: Monthly Spotlight')
    expect(add).not.toContain("gated ? 'Publish only (no Spotlight)'")
  })

  test('tiers-off keeps the value-first page from main', () => {
    const add = readFileSync(path.join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(add).toContain("publishTiersEnabled ? 'mb-4' : 'mb-6'")
    expect(add).toContain('data-step="intro"')
    expect(add).toContain('data-example-listing')
    expect(add).toContain('data-social-proof')
    expect(add).toContain('data-copy-version={PUBLISH_FEE_COPY_VERSION}')
    expect(add).toContain('migrateAddListingDraftStep')
    expect(add).toContain('publishFeeValueBenefits(publishFeeAllCategories, publishFeeEnabled && !publishTiersEnabled)')
    expect(add).toMatch(/: publishFeeEnabled\s*\? '[^']*€19 once[^']*'\s*: '[^€']*'/)
    expect(add).toContain('publishTiersEnabled && (')
    expect(add).toContain('heroTiersValueBullets')
    expect(add).not.toContain('<div class="mb-4" aria-hidden="true" />')
    // Capture preview lives under scripts/fixtures and is copied only during capture runs.
    expect(existsSync(path.join(root, 'scripts/fixtures/directory-featured-card-capture.astro'))).toBe(true)
    const capture = readFileSync(path.join(root, 'scripts/capture-conversion-test-5-pr.mjs'), 'utf8')
    expect(capture).toContain('scripts/fixtures/directory-featured-card-capture.astro')
    expect(capture).toContain('src/pages/internal/directory-featured-card-capture.astro')
    expect(capture).toContain('installedCapturePage')
    expect(capture).toMatch(/unlink\(capturePageDest\)/)
  })

  test('Test 5 visible copy never says boost or promises traffic/ranking/dofollow', () => {
    const ui = publishFeeUiCopy({ allCategories: true, tiersEnabled: true })
    const join = readFileSync(path.join(root, 'src/components/DirectoryJoinDatabaseLink.astro'), 'utf8')
    const tiersCard = readFileSync(path.join(root, 'src/components/DirectoryPublishTierCards.astro'), 'utf8')
    // Visible copy only: string literals / text nodes (skip identifiers like boost_plan).
    const quoted = (src) => [...src.matchAll(/['"`]([^'"`]{3,})['"`]/g)].map((m) => m[1])
    const blob = [
      ...Object.values(PUBLISH_FEE_COPY).flatMap((v) => (Array.isArray(v) ? [...v] : [String(v)])),
      ui.hero,
      ui.noticeBody,
      ui.whyFeeReason,
      ui.whyFeeIncludes,
      ui.soldOutSubmit,
      ui.marketingIntro,
      ui.marketingTierBlurb,
      ui.marketingCta,
      ...quoted(tiersCard),
      ...quoted(join),
      'List your business free',
    ]
      .join('\n')
      .toLowerCase()
    expect(blob).not.toMatch(/\bboost\b/)
    expect(blob).not.toMatch(/\bdofollow\b/)
    // Disclaimers ("no guaranteed traffic…") are fine; positive promises are not.
    expect(blob).not.toMatch(
      /(?<!no )\bguaranteed (traffic|ranking|indexing|visitors)\b|\brank higher\b|\bmore traffic\b|\bimprove your (seo|ranking)\b/,
    )
  })

  test('Promote defaults to the standard listing with tiers on or off', () => {
    const listing = readFileSync(path.join(root, 'src/utils/directory-add-listing.ts'), 'utf8')
    expect(listing).toMatch(/boost:\s*'free'/)
    const add = readFileSync(path.join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(add).toContain('selected="free"')
    expect(add).toContain('readPublishFeeTiersEnabledFromEnv(envRecord)')
    expect(add).not.toMatch(/publishFeeEnabled && readPublishFeeTiersEnabledFromEnv/)
  })

  test('console Test 5 featured upgrade without basic pay button', () => {
    const index = readFileSync(path.join(root, 'src/pages/console/index.astro'), 'utf8')
    expect(index).toContain('console-upgrade-featured-profile')
    expect(index).toContain('trackDirectoryAddFeaturedUpgradeClicked')
    expect(index).not.toContain('consolePayBasicButton')
    const notify = readFileSync(path.join(root, 'src/utils/directory-console-notify.ts'), 'utf8')
    expect(notify).toContain('featuredProfileUpgradeUrl')
    expect(notify).toContain('emailUpgradeLine')
  })

  test('admin promote and console featured page respect tiers-off', () => {
    const admin = readFileSync(path.join(root, 'src/pages/console/admin/directory.astro'), 'utf8')
    expect(admin).toContain('readPublishFeeTiersEnabledFromEnv')
    expect(admin).toContain('promoteFeaturedProfileOnListingApproval')
    const featured = readFileSync(path.join(root, 'src/pages/console/featured-profile.astro'), 'utf8')
    expect(featured).toContain('readPublishFeeTiersEnabledFromEnv')
    expect(featured).toContain('Featured Profile is not available right now.')
  })

  test('featured profile sitemap is registered in astro.config', () => {
    const cfg = readFileSync(path.join(root, 'astro.config.mjs'), 'utf8')
    expect(cfg).toContain('/nomad_directory/p/sitemap/')
  })
})
