import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

describe('feature-your-business sales page', () => {
  const page = readFileSync(join(root, 'src/pages/feature-your-business.astro'), 'utf8')
  const spotlight = readFileSync(join(root, 'src/components/DirectorySpotlightRow.astro'), 'utf8')

  test('is a dedicated offer page (not a duplicate of boost-options/partners)', () => {
    expect(page).toContain("export const prerender = true")
    expect(page).toContain('Get featured at the top of the Nomad Directory')
    expect(page).toContain('Starting at €9/month')
    expect(page).toContain("price: '9'")
    expect(page).toContain('DirectoryBoostOffer')
    expect(page).toContain('/nomad-directory-add/?plan=monthly')
    expect(page).toContain("primary.href = '/nomad-directory-add/'")
    expect(page).toContain('publishFeeMarketingCopy')
    expect(page).toContain('featureSoldOutCta')
    expect(page).toContain('Already listed? Join the waitlist →')
    expect(page).toContain('FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY')
    expect(page).not.toContain('Submit free now')
    // Sold-out CTA must follow DIRECTORY_PUBLISH_FEE_CONFIG (no unconditional "for free")
    expect(page).not.toMatch(/primary\.textContent = 'Add your business for free →'/)
    expect(page).toContain('/nomad-directory-edit/?next=%2Fconsole%2Fboost%2F')
    expect(page).toContain('trackFeatureYourBusinessCta')
    expect(page).toContain('ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE')
  })

  test('fires a dedicated GA4 CTA event without PII', () => {
    const analytics = readFileSync(join(root, 'src/utils/feature-your-business-analytics.ts'), 'utf8')
    expect(analytics).toContain("name: 'feature_your_business_cta'")
    expect(analytics).toContain('cta_type')
    expect(analytics).toContain('boost_plan')
    expect(analytics).toContain('No PII')
    expect(analytics).not.toContain('user_email')
    expect(analytics).not.toContain('user_id')
  })

  test('Spotlight header links to the offer page', () => {
    expect(spotlight).toContain('href="/feature-your-business/"')
    expect(spotlight).toContain('Sponsored · Get your business featured →')
    expect(spotlight).not.toContain('SponsoredHighlightOffer')
  })
})
