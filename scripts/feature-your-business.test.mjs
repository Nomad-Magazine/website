import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FEATURE_SPOTLIGHT_CTA_PRIMARY,
  FEATURE_SPOTLIGHT_CTA_SECONDARY,
  FEATURE_SPOTLIGHT_FAQ,
  FEATURE_SPOTLIGHT_HEADLINE,
  FEATURE_SPOTLIGHT_INTRO,
  FEATURE_SPOTLIGHT_OBJECTION_Q,
} from '../src/utils/directory-add-listing'

const root = join(import.meta.dir, '..')

describe('feature-your-business sales page', () => {
  const page = readFileSync(join(root, 'src/pages/feature-your-business.astro'), 'utf8')
  const spotlight = readFileSync(join(root, 'src/components/DirectorySpotlightRow.astro'), 'utf8')

  test('is a dedicated value-first Spotlight offer page', () => {
    expect(page).toContain("export const prerender = true")
    expect(page).toContain('FEATURE_SPOTLIGHT_HEADLINE')
    expect(FEATURE_SPOTLIGHT_HEADLINE).toBe('Skip the scroll. Take one of 4 spots at the front.')
    expect(FEATURE_SPOTLIGHT_HEADLINE.length).toBeGreaterThanOrEqual(50)
    expect(FEATURE_SPOTLIGHT_HEADLINE.length).toBeLessThanOrEqual(60)
    expect(page).toContain('FEATURE_SPOTLIGHT_INTRO')
    expect(FEATURE_SPOTLIGHT_INTRO).toMatch(/homepage directory section/i)
    expect(page).toContain('FEATURE_SPOTLIGHT_BENEFITS')
    expect(page).toContain('FEATURE_SPOTLIGHT_OBJECTION_Q')
    expect(FEATURE_SPOTLIGHT_OBJECTION_Q).toMatch(/Why pay for Spotlight/)
    expect(page).toContain('FEATURE_SPOTLIGHT_WHO_FOR')
    expect(page).toContain('FEATURE_SPOTLIGHT_FAQ')
    expect(FEATURE_SPOTLIGHT_FAQ).toHaveLength(3)
    expect(page).toContain('DirectoryBoostOffer')
    expect(page).toContain('showBenefits={false}')
    expect(page).toContain('/nomad-directory-add/?plan=monthly')
    expect(page).toContain("primary.href = '/nomad-directory-add/'")
    expect(page).toContain('publishFeeMarketingCopy')
    expect(page).toContain('featureSoldOutCta')
    expect(page).toContain('Already listed? Join the waitlist →')
    expect(page).toContain('FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY')
    expect(page).not.toContain('Submit free now')
    expect(page).not.toMatch(/primary\.textContent = 'Add your business for free →'/)
    expect(page).toContain('/nomad-directory-edit/?next=%2Fconsole%2Fboost%2F')
    expect(page).toContain('trackFeatureYourBusinessCta')
    expect(page).toContain('ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE')
    expect(page).toContain('FEATURE_SPOTLIGHT_CTA_PRIMARY')
    expect(page).toContain('FEATURE_SPOTLIGHT_CTA_SECONDARY')
    expect(FEATURE_SPOTLIGHT_CTA_PRIMARY).toBe('Claim a Spotlight spot →')
    expect(FEATURE_SPOTLIGHT_CTA_SECONDARY).toBe('Already listed? Upgrade to Spotlight →')
    const copyBlob = [
      FEATURE_SPOTLIGHT_HEADLINE,
      FEATURE_SPOTLIGHT_INTRO,
      FEATURE_SPOTLIGHT_CTA_PRIMARY,
      FEATURE_SPOTLIGHT_CTA_SECONDARY,
      ...FEATURE_SPOTLIGHT_FAQ.flatMap((item) => [item.q, item.a]),
    ].join('\n')
    expect(copyBlob.toLowerCase()).not.toMatch(/\bboost\b/)
    expect(copyBlob).not.toMatch(/guaranteed visits|dofollow|exclusive Featured badge/i)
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
