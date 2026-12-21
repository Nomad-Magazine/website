import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  REVIEW_BUNDLE_PRICE_ID,
  REVIEW_OFFER_COPY,
  REVIEW_PAGE_PRICE_ID,
  REVIEW_PRODUCT_TYPE,
  activateReviewFeaturedFromPending,
  amountCentsForReviewOffer,
  checkoutSessionMatchesReviewOwner,
  isDirectoryReviewMetadata,
  listingHasActiveBoostForReviewOffer,
  listingHasReviewPage,
  priceIdForReviewOffer,
  resolveReviewBundleFeaturedState,
  reviewOrderCountsTowardSalesCap,
  reviewOfferAfterBoostPayment,
  selectReviewOfferVariant,
  shouldRefundReviewOrderOnReject,
  sponsoredSpotAvailable,
} from '../src/utils/directory-review-offer.ts'
import { buildAdminReviewOrderEmail, buildOwnerApprovalEmail, buildOwnerReviewOrderConfirmationEmail, emailContentSanityCheck } from '../src/utils/directory-console-email.ts'
import {
  duplicateReviewRefundIdempotencyKey,
  isActiveReviewOrderUniqueViolation,
  isStripeAlreadyRefundedError,
  reviewRefundIdempotencyKey,
} from '../src/utils/directory-review-guards.ts'

describe('selectReviewOfferVariant', () => {
  test('hides when listing already bought a review page', () => {
    expect(
      selectReviewOfferVariant({
        hasReviewPage: true,
        hasActiveBoost: false,
        sponsoredSpotAvailable: true,
      }),
    ).toBe('hidden')
  })

  test('shows €149 bundle when spot free and no active Boost', () => {
    expect(
      selectReviewOfferVariant({
        hasReviewPage: false,
        hasActiveBoost: false,
        sponsoredSpotAvailable: true,
      }),
    ).toBe('review_bundle')
  })

  test('shows €129 page-only when Boost is active', () => {
    expect(
      selectReviewOfferVariant({
        hasReviewPage: false,
        hasActiveBoost: true,
        sponsoredSpotAvailable: true,
      }),
    ).toBe('review_page')
  })

  test('shows €129 page-only when Sponsored spots are full', () => {
    expect(
      selectReviewOfferVariant({
        hasReviewPage: false,
        hasActiveBoost: false,
        sponsoredSpotAvailable: false,
      }),
    ).toBe('review_page')
  })
})

describe('reviewOfferAfterBoostPayment', () => {
  test('downgrades bundle to page-only right after Boost payment', () => {
    expect(reviewOfferAfterBoostPayment('review_bundle', true)).toBe('review_page')
    expect(reviewOfferAfterBoostPayment('review_page', true)).toBe('review_page')
    expect(reviewOfferAfterBoostPayment('hidden', true)).toBe('hidden')
  })

  test('leaves API offer unchanged when Boost was not just paid', () => {
    expect(reviewOfferAfterBoostPayment('review_bundle', false)).toBe('review_bundle')
    expect(reviewOfferAfterBoostPayment('review_page', false)).toBe('review_page')
  })
})

describe('review offer helpers', () => {
  test('price ids and amounts', () => {
    expect(priceIdForReviewOffer('review_bundle')).toBe(REVIEW_BUNDLE_PRICE_ID)
    expect(priceIdForReviewOffer('review_page')).toBe(REVIEW_PAGE_PRICE_ID)
    expect(amountCentsForReviewOffer('review_bundle')).toBe(14900)
    expect(amountCentsForReviewOffer('review_page')).toBe(12900)
  })

  test('spot availability at 4', () => {
    expect(sponsoredSpotAvailable(3)).toBe(true)
    expect(sponsoredSpotAvailable(4)).toBe(false)
  })

  test('listingHasReviewPage ignores refunded', () => {
    expect(listingHasReviewPage([{ status: 'refunded' }])).toBe(false)
    expect(listingHasReviewPage([{ status: 'paid' }])).toBe(true)
    expect(listingHasReviewPage([{ status: 'awaiting_spot' }])).toBe(true)
  })

  test('active Boost detection uses period end', () => {
    const future = new Date(Date.now() + 86400000).toISOString()
    const past = new Date(Date.now() - 86400000).toISOString()
    expect(listingHasActiveBoostForReviewOffer({ status: 'active', current_period_end: future })).toBe(true)
    expect(listingHasActiveBoostForReviewOffer({ status: 'active', current_period_end: past })).toBe(false)
    expect(listingHasActiveBoostForReviewOffer({ status: 'canceled', current_period_end: future })).toBe(false)
  })

  test('sales cap counting for review featured', () => {
    const future = new Date(Date.now() + 86400000).toISOString()
    expect(
      reviewOrderCountsTowardSalesCap({
        offer: 'review_bundle',
        status: 'awaiting_approval',
        featured_until: null,
      }),
    ).toBe(true)
    expect(
      reviewOrderCountsTowardSalesCap({
        offer: 'review_bundle',
        status: 'awaiting_spot',
        featured_until: null,
      }),
    ).toBe(false)
    expect(
      reviewOrderCountsTowardSalesCap({
        offer: 'review_bundle',
        status: 'paid',
        featured_until: future,
      }),
    ).toBe(true)
    expect(
      reviewOrderCountsTowardSalesCap({
        offer: 'review_page',
        status: 'paid',
        featured_until: null,
      }),
    ).toBe(false)
  })
})

describe('review bundle featured state / cap race', () => {
  test('cap race stores awaiting_spot without featured_until', () => {
    const resolved = resolveReviewBundleFeaturedState({
      listingApproved: true,
      spotAvailable: false,
      nowMs: 1_700_000_000_000,
    })
    expect(resolved).toEqual({
      status: 'awaiting_spot',
      featured_until: null,
      pendingMention: true,
    })
  })

  test('approved + spot available starts 30-day featured', () => {
    const nowMs = 1_700_000_000_000
    const resolved = resolveReviewBundleFeaturedState({
      listingApproved: true,
      spotAvailable: true,
      nowMs,
    })
    expect(resolved.status).toBe('paid')
    expect(resolved.pendingMention).toBe(false)
    expect(resolved.featured_until).toBe(activateReviewFeaturedFromPending(nowMs).featured_until)
  })

  test('pending listing with spot awaits approval', () => {
    const resolved = resolveReviewBundleFeaturedState({
      listingApproved: false,
      spotAvailable: true,
    })
    expect(resolved).toEqual({
      status: 'awaiting_approval',
      featured_until: null,
      pendingMention: false,
    })
  })
})

describe('webhook idempotency helpers', () => {
  test('metadata gate', () => {
    expect(isDirectoryReviewMetadata({ product_type: REVIEW_PRODUCT_TYPE, offer: 'review_page' })).toBe(true)
    expect(isDirectoryReviewMetadata({ product_type: 'directory_sponsorship' })).toBe(false)
  })

  test('checkoutSessionMatchesReviewOwner', () => {
    const listingId = '11111111-1111-4111-8111-111111111111'
    const meta = {
      product_type: REVIEW_PRODUCT_TYPE,
      user_id: 'u1',
      listing_id: listingId,
      offer: 'review_page',
    }
    expect(checkoutSessionMatchesReviewOwner({ metadata: meta }, 'u1', listingId)).toBe(true)
    expect(checkoutSessionMatchesReviewOwner({ metadata: meta }, 'u2', listingId)).toBe(false)
  })
})

describe('reject refund gate', () => {
  test('refunds paid review orders only on brand-new listings', () => {
    expect(shouldRefundReviewOrderOnReject(false, { status: 'paid' })).toBe(true)
    expect(shouldRefundReviewOrderOnReject(false, { status: 'awaiting_spot' })).toBe(true)
    expect(shouldRefundReviewOrderOnReject(true, { status: 'paid' })).toBe(false)
    expect(shouldRefundReviewOrderOnReject(false, { status: 'refunded' })).toBe(false)
    expect(shouldRefundReviewOrderOnReject(false, null)).toBe(false)
  })
})

describe('review offer email copy', () => {
  test('approval email includes review CTA when offered', () => {
    const content = buildOwnerApprovalEmail({
      title: 'Cafe Nomad',
      firstPublish: true,
      directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
      consoleUrl: 'https://nomad-magazine.com/console/',
      reviewOffer: 'review_bundle',
      reviewCtaUrl: 'https://nomad-magazine.com/console/boost/?review_listing=abc',
    })
    expect(content.text).toContain(REVIEW_OFFER_COPY.heading)
    expect(content.text).toContain(REVIEW_OFFER_COPY.bundleLine)
    expect(content.html).toContain(REVIEW_OFFER_COPY.button)
    expect(content.text).toContain('/console/boost/?review_listing=abc')
    expect(content.text).not.toMatch(/dofollow|pagerank/i)
    emailContentSanityCheck(content)
  })

  test('owner confirmation is signed as Valeria without delivery date promises', () => {
    const content = buildOwnerReviewOrderConfirmationEmail({
      title: 'Cafe Nomad',
      offer: 'review_page',
    })
    expect(content.text).toContain('— Valeria')
    expect(content.text).toContain("We'll email you shortly to gather the details")
    expect(content.text).not.toMatch(/within \d+ days|by friday|guaranteed/i)
  })

  test('admin order email mentions pending featured when cap raced', () => {
    const content = buildAdminReviewOrderEmail({
      title: 'Cafe Nomad',
      listingId: 'listing-1',
      offer: 'review_bundle',
      amountCents: 14900,
      ownerEmail: 'owner@example.com',
      featuredPending: true,
      reviewQueueUrl: 'https://nomad-magazine.com/console/admin/directory/',
    })
    expect(content.text).toContain('Featured month pending')
    expect(content.text).toContain('owner@example.com')
    expect(content.text).toContain('€149')
  })
})

describe('review refund idempotency (pure)', () => {
  test('already-refunded orders are skipped; Request changes never refunds', () => {
    // Mirrors refundDirectoryReviewOrder early return + admin changes path.
    expect(shouldRefundReviewOrderOnReject(false, { status: 'refunded' })).toBe(false)
    // Request changes keeps paid review orders (admin path only calls refund on hardReject).
    expect(shouldRefundReviewOrderOnReject(false, { status: 'paid' })).toBe(true)
    expect(shouldRefundReviewOrderOnReject(true, { status: 'paid' })).toBe(false)
  })

  test('idempotency keys are stable per order / session', () => {
    expect(reviewRefundIdempotencyKey('ord_1')).toBe('review-refund-ord_1')
    expect(duplicateReviewRefundIdempotencyKey('cs_abc')).toBe('review-refund-dup-cs_abc')
  })

  test('already-refunded Stripe errors are treated as success on retry', () => {
    expect(isStripeAlreadyRefundedError({ code: 'charge_already_refunded', message: 'x' })).toBe(true)
    expect(isStripeAlreadyRefundedError(new Error('Charge ch_1 has already been refunded.'))).toBe(true)
    expect(isStripeAlreadyRefundedError(new Error('card declined'))).toBe(false)
  })
})

describe('review webhook guards', () => {
  test('unique active-order index violations are detected', () => {
    expect(
      isActiveReviewOrderUniqueViolation({
        code: '23505',
        message: 'duplicate key value violates unique constraint "directory_review_orders_one_active_per_listing"',
      }),
    ).toBe(true)
    expect(
      isActiveReviewOrderUniqueViolation({
        code: '23505',
        message: 'duplicate key value violates unique constraint "directory_review_orders_stripe_session_id_key"',
      }),
    ).toBe(false)
    expect(isActiveReviewOrderUniqueViolation({ code: '42501', message: 'permission' })).toBe(false)
  })
})

describe('review offer copy', () => {
  test('does not claim indexing or citations', () => {
    const blob = [...REVIEW_OFFER_COPY.benefits, REVIEW_OFFER_COPY.heading, REVIEW_OFFER_COPY.finePrint].join('\n')
    expect(blob).not.toMatch(/indexed by google|\bcite\b|dofollow|pagerank/i)
    expect(REVIEW_OFFER_COPY.benefits[1]).toBe('Built to be easy for Google, Bing and AI search tools to read.')
  })
})

describe('review offer lives on /console/boost/', () => {
  test('boost page renders DirectoryReviewOffer; overview redirects legacy review links', () => {
    const boost = readFileSync(path.join(import.meta.dir, '../src/pages/console/boost.astro'), 'utf8')
    const index = readFileSync(path.join(import.meta.dir, '../src/pages/console/index.astro'), 'utf8')
    const notify = readFileSync(path.join(import.meta.dir, '../src/utils/directory-console-notify.ts'), 'utf8')
    const offer = readFileSync(path.join(import.meta.dir, '../src/components/DirectoryReviewOffer.astro'), 'utf8')

    expect(boost).toContain("import DirectoryReviewOffer from '~/components/DirectoryReviewOffer.astro'")
    expect(boost).toContain('returnTo="boost"')
    expect(boost).toContain('review_listing')
    expect(boost).toContain('review-offer-highlight')
    expect(index).not.toContain('DirectoryReviewOffer')
    expect(index).toContain("'/console/boost/'")
    expect(index).toContain("legacyReview === 'paid'")
    expect(index).toContain('legacyReviewListing')
    expect(notify).toContain('/console/boost/?review_listing=')
    expect(notify).not.toContain('${consoleUrl}?review_listing=')
    expect(offer).toContain("'add-listing' | 'console' | 'boost'")
  })
})

describe('migration 20261214000004 keeps owner_hidden filter', () => {
  test('both Boost and review_bundle branches exclude owner_hidden listings', () => {
    const sql = readFileSync(
      path.join(import.meta.dir, '../supabase/migrations/20261214000004_directory_review_orders.sql'),
      'utf8',
    )
    const fn = sql.slice(sql.indexOf('create or replace function public.directory_public_active_sponsorships()'))
    const boostBranch = fn.slice(0, fn.indexOf('union'))
    const reviewBranch = fn.slice(fn.indexOf('union'))
    expect(boostBranch).toMatch(/and not l\.owner_hidden/)
    expect(reviewBranch).toMatch(/and not l\.owner_hidden/)
    expect(fn.match(/and not l\.owner_hidden/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
