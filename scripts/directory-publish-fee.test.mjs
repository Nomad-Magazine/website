import { describe, expect, test } from 'bun:test'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  isPublishFeeGatedCategory,
  publishFeeAdminBadge,
  publishFeeAmountCents,
  publishFeeCheckoutLineItem,
  requiresPublishFee,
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

  test('checkout line item uses price id when present, else price_data', () => {
    const withPrice = publishFeeCheckoutLineItem({ priceId: 'price_test_publish_fee' })
    expect(withPrice).toEqual({ price: 'price_test_publish_fee', quantity: 1 })
    const inline = publishFeeCheckoutLineItem({ priceId: 'STRIPE_PRICE_PUBLISH_FEE_PLACEHOLDER' })
    expect(inline.price_data?.unit_amount).toBe(1900)
    expect(inline.price_data?.currency).toBe('eur')
  })

  test('reject refunds only paid publish fees on brand-new listings', () => {
    expect(shouldRefundPublishFeeOnReject(false, { status: 'paid' })).toBe(true)
    expect(shouldRefundPublishFeeOnReject(true, { status: 'paid' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, { status: 'refunded' })).toBe(false)
    expect(shouldRefundPublishFeeOnReject(false, null)).toBe(false)
  })

  test('admin badge maps order status', () => {
    expect(publishFeeAdminBadge({ status: 'paid' })).toBe('paid')
    expect(publishFeeAdminBadge({ status: 'refunded' })).toBe('refunded')
    expect(publishFeeAdminBadge(null)).toBe(null)
  })
})
