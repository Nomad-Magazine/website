import { describe, expect, test } from 'bun:test'
import {
  FEATURED_BADGE_ALT,
  FEATURED_BADGE_CATEGORY_LABELS,
  FEATURED_BADGE_CONSOLE_URL,
  FEATURED_BADGE_PLATFORM_TIPS,
  FEATURED_BADGE_PLACEMENT_HINT,
  FEATURED_BADGE_SECTION_HEADING,
  FEATURED_BADGE_SIZE,
  FEATURED_BADGE_TRUST_COPY,
  escapeFeaturedBadgeMarkup,
  featuredBadgeApprovalEmailLine,
  featuredBadgeAssetPath,
  featuredBadgeAssetUrl,
  featuredBadgeCategorySlug,
  featuredBadgeEmbed,
  featuredBadgeListingPath,
  featuredBadgeListingUrl,
  resolveFeaturedBadgeCategory,
} from '../src/utils/directory-featured-badge.ts'
import {
  trackFeaturedBadgeSectionView,
  trackFeaturedBadgeSnippetCopy,
} from '../src/utils/directory-featured-badge-analytics.ts'

describe('directory featured badge', () => {
  test('listing path and tracked URL keep the stable hash', () => {
    expect(featuredBadgeListingPath('abc-123')).toBe('/nomad_directory/#listing-abc-123')
    const url = featuredBadgeListingUrl('abc-123', 'bar')
    expect(url.startsWith('https://nomad-magazine.com/nomad_directory/?')).toBe(true)
    expect(url).toContain('utm_source=directory_badge')
    expect(url).toContain('utm_medium=referral')
    expect(url).toContain('utm_campaign=featured_badge')
    expect(url).toContain('utm_content=bar')
    expect(url).toContain('ref=directory_badge')
    expect(url.endsWith('#listing-abc-123')).toBe(true)
  })

  test('embed uses plain link without rel and brand alt text', () => {
    const embed = featuredBadgeEmbed('listing-1', 'Coworking', 'tile')
    expect(embed).toContain('<a href="https://nomad-magazine.com/nomad_directory/?')
    expect(embed).toContain('#listing-listing-1')
    expect(embed).toContain(`alt="${FEATURED_BADGE_ALT}"`)
    expect(embed).toContain(`width="${FEATURED_BADGE_SIZE.tile.width}"`)
    expect(embed).toContain(`height="${FEATURED_BADGE_SIZE.tile.height}"`)
    expect(embed).toContain(escapeFeaturedBadgeMarkup(featuredBadgeAssetUrl('Coworking', 'tile', 'svg')))
    // Query ampersands must be HTML-escaped in the snippet attribute.
    expect(embed).toContain('utm_source=directory_badge&amp;utm_medium=referral')
    expect(embed).not.toMatch(/href="[^"]*&utm_/)
    expect(embed).not.toMatch(/\srel=/)
    expect(embed).not.toMatch(/noopener|noreferrer|nofollow|sponsored/i)
    expect(embed.toLowerCase()).not.toContain('boost')
    expect(embed.toLowerCase()).not.toContain('seo')
  })

  test('png embed points at @2x png assets; bar uses bar dimensions', () => {
    const embed = featuredBadgeEmbed('x', 'Coliving', 'bar', 'png')
    expect(embed).toContain(featuredBadgeAssetPath('Coliving', 'bar', 'png'))
    expect(featuredBadgeAssetPath('Coworking', 'tile', 'svg')).toBe(
      '/images/directory-featured-badge/tile-coworking.svg',
    )
    expect(featuredBadgeAssetPath('Coworking', 'tile', 'png')).toBe(
      '/images/directory-featured-badge/tile-coworking@2x.png',
    )
    expect(embed).toContain(`width="${FEATURED_BADGE_SIZE.bar.width}"`)
    expect(embed).toContain(`height="${FEATURED_BADGE_SIZE.bar.height}"`)
  })

  test('category slug and resolve fallback', () => {
    expect(featuredBadgeCategorySlug('Legal & Taxes')).toBe('legal-taxes')
    expect(featuredBadgeCategorySlug('Community Platform')).toBe('community-platform')
    expect(resolveFeaturedBadgeCategory('Coworking')).toBe('Coworking')
    expect(resolveFeaturedBadgeCategory('unknown-thing')).toBe('Other')
    expect(FEATURED_BADGE_CATEGORY_LABELS).toContain('Publishing Software')
  })

  test('empty listing id yields empty embed', () => {
    expect(featuredBadgeEmbed('', 'Coworking')).toBe('')
    expect(featuredBadgeEmbed('   ', 'Coworking')).toBe('')
  })

  test('markup escaping for alt helpers', () => {
    expect(escapeFeaturedBadgeMarkup(`a&b<"'>`)).toBe('a&amp;b&lt;&quot;&apos;&gt;')
  })

  test('owner-facing copy avoids SEO promises and boost language', () => {
    const blob = [
      FEATURED_BADGE_SECTION_HEADING,
      FEATURED_BADGE_TRUST_COPY,
      FEATURED_BADGE_PLACEMENT_HINT,
      ...FEATURED_BADGE_PLATFORM_TIPS.map((t) => `${t.platform}: ${t.tip}`),
      featuredBadgeApprovalEmailLine().html,
      featuredBadgeApprovalEmailLine().text,
    ].join('\n')
    expect(FEATURED_BADGE_SECTION_HEADING).toBe('Add the Nomad Directory badge to your site')
    expect(blob.toLowerCase()).not.toContain('boost')
    expect(blob.toLowerCase()).not.toMatch(/\bseo\b|ranking|pagerank|backlink|domain rating|ahrefs|dofollow|guaranteed indexing|traffic/i)
    expect(FEATURED_BADGE_PLATFORM_TIPS.map((t) => t.platform)).toEqual([
      'WordPress',
      'Webflow',
      'Wix',
      'Squarespace',
      'Framer',
    ])
    const wix = FEATURED_BADGE_PLATFORM_TIPS.find((t) => t.platform === 'Wix')
    expect(wix?.tip.toLowerCase()).toContain('image')
    expect(wix?.tip.toLowerCase()).toContain('footer')
    expect(wix?.tip.toLowerCase()).toContain('web address')
    expect(wix?.tip.toLowerCase()).toContain('plain listing url')
    expect(wix?.tip.toLowerCase()).toContain('not the escaped href')
    expect(wix?.tip.toLowerCase()).not.toContain('badge url')
    expect(wix?.tip.toLowerCase()).toContain('sandboxed iframe')
    expect(wix?.tip.toLowerCase().indexOf('image')).toBeLessThan(wix?.tip.toLowerCase().indexOf('embed html') ?? -1)
    for (const tip of FEATURED_BADGE_PLATFORM_TIPS) {
      expect(tip.tip.toLowerCase()).toContain('plain listing url')
    }
    expect(FEATURED_BADGE_PLACEMENT_HINT.toLowerCase()).toContain('footer')
    expect(FEATURED_BADGE_PLACEMENT_HINT.toLowerCase()).toContain('award tile')
    expect(FEATURED_BADGE_PLACEMENT_HINT.toLowerCase()).toContain('compact bar')
  })

  test('approval email line links to the console featured section', () => {
    const line = featuredBadgeApprovalEmailLine()
    expect(line.html).toContain(FEATURED_BADGE_CONSOLE_URL)
    expect(line.html).toContain('Optional:')
    expect(line.html.toLowerCase()).toContain('award tile')
    expect(line.text).toContain(FEATURED_BADGE_CONSOLE_URL)
  })

  test('analytics helpers fire gtag when available and never throw', () => {
    const events = []
    globalThis.window = {
      gtag(...args) {
        events.push(args)
      },
    }
    trackFeaturedBadgeSectionView({ listing_id: 'abc' })
    trackFeaturedBadgeSnippetCopy({ variant: 'tile', listing_id: 'abc' })
    expect(events).toEqual([
      ['event', 'directory_featured_badge_section_view', { listing_id: 'abc' }],
      ['event', 'directory_featured_badge_snippet_copy', { variant: 'tile', listing_id: 'abc' }],
    ])
    globalThis.window = { gtag: undefined }
    expect(() => trackFeaturedBadgeSectionView()).not.toThrow()
    expect(() => trackFeaturedBadgeSnippetCopy({ variant: 'bar_png' })).not.toThrow()
    delete globalThis.window
  })
})
