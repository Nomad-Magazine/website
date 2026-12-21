import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('directory sponsorship checkout session', () => {
  test('disables Stripe Adaptive Pricing so Checkout stays in EUR', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/pages/api/directory-sponsorship-checkout.ts'),
      'utf8',
    )
    expect(source).toContain("apiVersion: '2026-02-25.clover'")
    expect(source).toContain('adaptive_pricing: { enabled: false }')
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
