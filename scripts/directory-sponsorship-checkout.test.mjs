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
