import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID,
  DIRECTORY_PUBLISH_FEE_PRICE_ENV,
  duplicatePublishFeeRefundIdempotencyKey,
  isActivePublishFeeUniqueViolation,
  isPublishFeeGatedCategory,
  listingMayReachPendingWithoutPublishFee,
  listingPublishFeeTransitionOk,
  publishFeeAdminBadge,
  publishFeeAmountCents,
  publishFeeCheckoutLineItem,
  publishFeePaidReturnUi,
  publishFeeRefundIdempotencyKey,
  publishFeeRejectRefundPlan,
  requiresPublishFee,
  resolvePublishFeePriceId,
  shouldFirePublishFeePaidAnalytics,
  shouldRefundPublishFeeOnReject,
} from '../src/utils/directory-publish-fee.ts'

describe('directory publish fee gating', () => {
  test('gates exact crowded category labels when enabled', () => {
    for (const category of ['eSim', 'TravelTech', 'Software', 'App']) {
      expect(isPublishFeeGatedCategory(category)).toBe(true)
      expect(requiresPublishFee({ category, isNewListing: true })).toBe(true)
    }
  })

  test('leaves other categories free', () => {
    for (const category of ['Coworking', 'Coliving', 'Cafe', 'Insurance', 'Other', 'Accommodation App']) {
      expect(isPublishFeeGatedCategory(category)).toBe(false)
      expect(requiresPublishFee({ category, isNewListing: true })).toBe(false)
    }
  })

  test('never charges edits or previously published listings', () => {
    expect(requiresPublishFee({ category: 'eSim', isNewListing: false })).toBe(false)
    expect(requiresPublishFee({ category: 'Software', isNewListing: true, hadPublished: true })).toBe(false)
    expect(requiresPublishFee({ category: 'App', isNewListing: false, hadPublished: true })).toBe(false)
  })

  test('config off switch disables gating without rewrite', () => {
    const off = { enabled: false, gatedCategories: DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories }
    expect(isPublishFeeGatedCategory('eSim', off)).toBe(false)
    expect(requiresPublishFee({ category: 'TravelTech', isNewListing: true, config: off })).toBe(false)
    expect(requiresPublishFee({ category: 'Software', isNewListing: true, config: { ...off, enabled: true } })).toBe(true)
  })

  test('price is 1900 EUR cents', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.amountCents).toBe(1900)
    expect(publishFeeAmountCents()).toBe(1900)
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.enabled).toBe(true)
  })

  test('checkout line item uses DIRECTORY_PUBLISH_FEE_PRICE_ID when set, else price_data', () => {
    expect(DIRECTORY_PUBLISH_FEE_PRICE_ENV).toBe('DIRECTORY_PUBLISH_FEE_PRICE_ID')
    expect(DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID).toBe('price_1Unev9EJuUtwGv3RK4fFcu2P')
    expect(resolvePublishFeePriceId(DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID)).toBe(DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID)
    expect(resolvePublishFeePriceId('DIRECTORY_PUBLISH_FEE_PRICE_ID_PLACEHOLDER')).toBe(null)
    expect(resolvePublishFeePriceId('')).toBe(null)
    const withPrice = publishFeeCheckoutLineItem({ priceId: resolvePublishFeePriceId(DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID) })
    expect(withPrice).toEqual({ price: DIRECTORY_PUBLISH_FEE_LIVE_PRICE_ID, quantity: 1 })
    const inline = publishFeeCheckoutLineItem({
      priceId: resolvePublishFeePriceId('DIRECTORY_PUBLISH_FEE_PRICE_ID_PLACEHOLDER'),
    })
    expect(inline.price_data?.unit_amount).toBe(1900)
    expect(inline.price_data?.currency).toBe('eur')
  })

  test('reject refunds only paid publish fees on brand-new listings', () => {
    expect(shouldRefundPublishFeeOnReject(false, { status: 'paid' })).toBe(true)
    expect(shouldRefundPublishFeeOnReject(true, { status: 'paid' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, { status: 'refunded' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, null)).toBe(false)
  })

  test('admin badge maps order status including manual refund', () => {
    expect(publishFeeAdminBadge({ status: 'paid' })).toBe('paid')
    expect(publishFeeAdminBadge({ status: 'refunded' })).toBe('refunded')
    expect(publishFeeAdminBadge({ status: 'paid', refund_manual_needed: true })).toBe('manual_refund')
    expect(publishFeeAdminBadge({ status: 'refunded', refund_manual_needed: true })).toBe('refunded')
    expect(publishFeeAdminBadge(null)).toBe(null)
  })
})

describe('1 — server-side fee gate (mirrors DB)', () => {
  test('new gated listing cannot reach pending without a paid fee', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        category: 'eSim',
        hadPublished: false,
        hasPaidPublishFee: false,
      }),
    ).toBe(false)
    expect(
      listingMayReachPendingWithoutPublishFee({
        category: 'eSim',
        hadPublished: false,
        hasPaidPublishFee: true,
      }),
    ).toBe(true)
  })

  test('draft switched from free category to gated still requires payment', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        category: 'Coworking',
        hadPublished: false,
        hasPaidPublishFee: false,
      }),
    ).toBe(true)
    expect(
      listingMayReachPendingWithoutPublishFee({
        category: 'Software',
        hadPublished: false,
        hasPaidPublishFee: false,
      }),
    ).toBe(false)
  })

  test('live / legacy edits never require a fee', () => {
    expect(
      listingMayReachPendingWithoutPublishFee({
        category: 'App',
        hadPublished: true,
        hasPaidPublishFee: false,
      }),
    ).toBe(true)
  })

  test('save_gate migration blocks unpaid submit for gated categories', () => {
    const sql = readFileSync(
      path.join(import.meta.dir, '../supabase/migrations/20261217000002_directory_publish_fee_save_gate.sql'),
      'utf8',
    )
    expect(sql).toContain('directory_category_requires_publish_fee')
    expect(sql).toContain('directory_listing_has_paid_publish_fee')
    expect(sql).toContain("raise exception 'Publish fee required for this category before review.'")
    expect(sql).toMatch(/needs_fee := \(not had_published\) and public\.directory_category_requires_publish_fee/)
    expect(sql).toContain('refund_manual_needed')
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
