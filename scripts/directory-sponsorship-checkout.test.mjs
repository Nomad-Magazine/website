import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  SPOTLIGHT_CHECKOUT_PRODUCT_ID,
  SPOTLIGHT_PRICE_MONTHLY,
  SPOTLIGHT_PRICE_YEARLY,
} from '../src/const/spotlightPrices'
import { sponsorshipPlanFromPrice } from '../src/utils/directory-sponsorship'

describe('directory sponsorship checkout session', () => {
  test('disables Stripe Adaptive Pricing so Checkout stays in EUR', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-sponsorship-checkout.ts'),
      'utf8',
    )
    expect(source).toContain("apiVersion: '2026-02-25.clover'")
    expect(source).toContain('adaptive_pricing: { enabled: false }')
  })

  test('charges repo Spotlight Price constants for monthly and yearly (not STRIPE_PRICE_* secrets)', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-sponsorship-checkout.ts'),
      'utf8',
    )
    expect(SPOTLIGHT_CHECKOUT_PRODUCT_ID).toBe('prod_VihWzzZ2YiBP8X')
    expect(SPOTLIGHT_PRICE_MONTHLY).toBe('price_1UtTseEJuUtwGv3RRUjDPlbX')
    expect(SPOTLIGHT_PRICE_YEARLY).toBe('price_1UtTsfEJuUtwGv3RJjPOZjJF')
    expect(source).toContain("from '~/const/spotlightPrices'")
    expect(source).toContain('SPOTLIGHT_PRICE_MONTHLY')
    expect(source).toContain('SPOTLIGHT_PRICE_YEARLY')
    expect(source).toContain('const monthlyPrice = SPOTLIGHT_PRICE_MONTHLY')
    expect(source).toContain('const yearlyPrice = SPOTLIGHT_PRICE_YEARLY')
    expect(source).not.toContain("getSecret('STRIPE_PRICE_MONTHLY')")
    expect(source).not.toContain("getSecret('STRIPE_PRICE_YEARLY')")
    expect(source).not.toContain('price_1UtTsoEJuUtwGv3RcrCSsdqs')
    expect(source).not.toContain('price_1UtTspEJuUtwGv3R5sDbKMFc')
    expect(sponsorshipPlanFromPrice(SPOTLIGHT_PRICE_MONTHLY)).toBe('monthly')
    expect(sponsorshipPlanFromPrice(SPOTLIGHT_PRICE_YEARLY)).toBe('yearly')
  })
})

describe('directory review checkout session', () => {
  test('disables Stripe Adaptive Pricing so Checkout stays in EUR', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-review-checkout.ts'),
      'utf8',
    )
    expect(source).toContain("apiVersion: '2026-02-25.clover'")
    expect(source).toContain('adaptive_pricing: { enabled: false }')
    expect(source).toMatch(/adaptive_pricing:\s*\{\s*enabled:\s*false\s*\}/)
  })

  test('allows page-only checkout while bundle is still the computed variant', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-review-checkout.ts'),
      'utf8',
    )
    expect(source).toContain("requestedOffer === 'review_page' && variant === 'review_bundle'")
  })

  test('console review checkout returns to /console/boost/', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-review-checkout.ts'),
      'utf8',
    )
    expect(source).toContain('/console/boost/?review=paid')
    expect(source).toContain('/console/boost/?review=canceled')
    expect(source).toContain('/nomad-directory-add/?review=paid')
    expect(source).not.toMatch(/\$\{site\}\/console\/\?review=paid/)
    expect(source).not.toMatch(/\$\{site\}\/console\/\?review=canceled/)
  })
})
