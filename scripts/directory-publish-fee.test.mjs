import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_ENABLED_ENV,
  DIRECTORY_PUBLISH_FEE_PRICE_ENV,
  duplicatePublishFeeRefundIdempotencyKey,
  isActivePublishFeeUniqueViolation,
  isDirectoryPublishFeeEnabled,
  isPublishFeeGatedCategory,
  listingAwaitingPublishFeePayment,
  listingMayReachPendingWithoutPublishFee,
  listingPublishFeeTransitionOk,
  publishFeeAdminBadge,
  publishFeeAmountCents,
  publishFeeCheckoutLineItem,
  publishFeePaidReturnUi,
  publishFeeRefundIdempotencyKey,
  publishFeeRejectRefundPlan,
  publishFeeSubjectAfterUpdate,
  requiresPublishFee,
  resolvePublishFeePriceId,
  shouldBecomePublishFeeSubjectOnUpdate,
  shouldFirePublishFeePaidAnalytics,
  shouldMoveListingToPendingAfterPublishFee,
  shouldRefundPublishFeeOnReject,
} from '../src/utils/directory-publish-fee.ts'

const on = { enabled: true, gatedCategories: DIRECTORY_PUBLISH_FEE_CONFIG.gatedCategories }

describe('directory publish fee gating', () => {
  test('master switch defaults OFF so merge alone does not charge', () => {
    expect(DIRECTORY_PUBLISH_FEE_CONFIG.enabled).toBe(false)
    expect(isDirectoryPublishFeeEnabled(undefined)).toBe(false)
    expect(isDirectoryPublishFeeEnabled(null)).toBe(false)
    expect(DIRECTORY_PUBLISH_FEE_ENABLED_ENV).toBe('DIRECTORY_PUBLISH_FEE_ENABLED')
  })

  test('DIRECTORY_PUBLISH_FEE_ENABLED env overrides config', () => {
    expect(isDirectoryPublishFeeEnabled('true')).toBe(true)
    expect(isDirectoryPublishFeeEnabled('1')).toBe(true)
    expect(isDirectoryPublishFeeEnabled('false', { enabled: true })).toBe(false)
    expect(isDirectoryPublishFeeEnabled('', { enabled: true })).toBe(true)
  })

  test('gates exact crowded category labels when enabled', () => {
    for (const category of ['eSim', 'TravelTech', 'Software', 'App']) {
      expect(isPublishFeeGatedCategory(category, on)).toBe(true)
      expect(requiresPublishFee({ category, isNewListing: true, config: on })).toBe(true)
    }
  })

  test('leaves other categories free', () => {
    for (const category of ['Coworking', 'Coliving', 'Cafe', 'Insurance', 'Other', 'Accommodation App']) {
      expect(isPublishFeeGatedCategory(category, on)).toBe(false)
      expect(requiresPublishFee({ category, isNewListing: true, config: on })).toBe(false)
    }
  })

  test('never charges when master switch is off', () => {
    expect(isPublishFeeGatedCategory('eSim')).toBe(false)
    expect(requiresPublishFee({ category: 'eSim', isNewListing: true })).toBe(false)
  })

  test('never charges edits or previously published listings', () => {
    expect(requiresPublishFee({ category: 'eSim', isNewListing: false, config: on })).toBe(false)
    expect(requiresPublishFee({ category: 'Software', isNewListing: true, hadPublished: true, config: on })).toBe(false)
    expect(requiresPublishFee({ category: 'App', publishFeeSubject: false, config: on })).toBe(false)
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
    expect(publishFeeAdminBadge({ status: 'paid' })).toBe('paid')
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

  test('post-launch free draft switched to gated becomes a subject (closes RPC bypass)', () => {
    const launchAt = '2026-12-17T12:00:00.000Z'
    const postLaunch = '2026-12-17T15:00:00.000Z'
    const preLaunch = '2026-12-10T10:00:00.000Z'

    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'eSim',
        hadPublished: false,
        status: 'draft',
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(true)

    const subject = publishFeeSubjectAfterUpdate({
      alreadySubject: false,
      category: 'eSim',
      hadPublished: false,
      status: 'draft',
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

  test('pre-launch draft switched to gated stays exempt', () => {
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'Software',
        hadPublished: false,
        status: 'draft',
        createdAt: '2026-12-01T00:00:00.000Z',
        launchAt: '2026-12-17T12:00:00.000Z',
        config: on,
      }),
    ).toBe(false)
  })

  test('already-submitted or published rows are not marked subject on category switch', () => {
    const launchAt = '2026-12-17T12:00:00.000Z'
    const postLaunch = '2026-12-17T15:00:00.000Z'
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'App',
        hadPublished: false,
        status: 'pending',
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(false)
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'App',
        hadPublished: false,
        status: 'rejected',
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(false)
    expect(
      shouldBecomePublishFeeSubjectOnUpdate({
        alreadySubject: false,
        category: 'App',
        hadPublished: true,
        status: 'draft',
        createdAt: postLaunch,
        launchAt,
        config: on,
      }),
    ).toBe(false)
  })

  test('category-switch migration encodes launch_at + subject flip on update', () => {
    const sql = readFileSync(
      path.join(
        import.meta.dir,
        '../supabase/migrations/20261217000004_directory_publish_fee_subject_on_category_switch.sql',
      ),
      'utf8',
    )
    expect(sql).toContain('directory_publish_fee_settings')
    expect(sql).toContain('directory_publish_fee_launch_at')
    expect(sql).toContain('row_created_at >= launch_at')
    expect(sql).toContain("row_status = 'draft'")
    expect(sql).toContain('publish_fee_subject=subject')
    expect(sql).toContain('service_role')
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
