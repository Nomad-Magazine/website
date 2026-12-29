/**
 * "Featured in Nomad Directory" website badge helpers.
 * Optional for listed companies — never a condition of listing, approval or payment.
 */

export const FEATURED_BADGE_SITE = 'https://nomad-magazine.com'
export const FEATURED_BADGE_CONSOLE_PATH = '/console/badges/#featured'
export const FEATURED_BADGE_CONSOLE_URL = `${FEATURED_BADGE_SITE}${FEATURED_BADGE_CONSOLE_PATH}`
export const FEATURED_BADGE_ALT = 'Featured in Nomad Directory'
export const FEATURED_BADGE_WIDTH = 200
export const FEATURED_BADGE_HEIGHT = 60

export const featuredBadgeVariants = ['light', 'dark'] as const
export type FeaturedBadgeVariant = (typeof featuredBadgeVariants)[number]

export const FEATURED_BADGE_SECTION_HEADING = 'Add the Nomad Directory badge to your site'

export const FEATURED_BADGE_TRUST_COPY =
  'Show visitors you’re part of a curated directory of vetted companies for digital nomads.'

export const FEATURED_BADGE_OPTIONAL_NOTE =
  'Optional — sharing this badge is never required for your listing.'

const UTM = {
  utm_source: 'directory_badge',
  utm_medium: 'referral',
  utm_campaign: 'featured_badge',
} as const

export function escapeFeaturedBadgeMarkup(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"']/g, (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!,
    )
}

/** Public listing URL used by the badge (stable hash target). */
export function featuredBadgeListingPath(listingPublicId: string): string {
  const id = String(listingPublicId || '').trim()
  return `/nomad_directory/#listing-${encodeURIComponent(id)}`
}

export function featuredBadgeListingUrl(
  listingPublicId: string,
  variant: FeaturedBadgeVariant = 'light',
): string {
  const path = featuredBadgeListingPath(listingPublicId)
  const params = new URLSearchParams({
    ...UTM,
    utm_content: variant,
    ref: 'directory_badge',
  })
  // Keep hash after query so GA4 / analytics can read utm on the listing page.
  const [pathname, hash] = path.split('#')
  return `${FEATURED_BADGE_SITE}${pathname}?${params.toString()}#${hash}`
}

export function featuredBadgeAssetPath(
  variant: FeaturedBadgeVariant,
  format: 'svg' | 'png' = 'svg',
): string {
  return `/images/directory-featured-badge/featured-${variant}.${format}`
}

export function featuredBadgeAssetUrl(
  variant: FeaturedBadgeVariant,
  format: 'svg' | 'png' = 'svg',
): string {
  return `${FEATURED_BADGE_SITE}${featuredBadgeAssetPath(variant, format)}`
}

/**
 * Default copy-paste snippet: plain <a> without rel (voluntary editorial badge may be followed).
 * Uses SVG by default; PNG path is documented separately for site builders.
 */
export function featuredBadgeEmbed(
  listingPublicId: string,
  variant: FeaturedBadgeVariant = 'light',
  format: 'svg' | 'png' = 'svg',
): string {
  const id = String(listingPublicId || '').trim()
  if (!id) return ''
  const href = featuredBadgeListingUrl(id, variant)
  const src = featuredBadgeAssetUrl(variant, format)
  const alt = escapeFeaturedBadgeMarkup(FEATURED_BADGE_ALT)
  return `<a href="${href}">\n  <img src="${src}" alt="${alt}" width="${FEATURED_BADGE_WIDTH}" height="${FEATURED_BADGE_HEIGHT}" loading="lazy" style="max-width:100%;height:auto" />\n</a>`
}

export type FeaturedBadgePlatformTip = { platform: string; tip: string }

export const FEATURED_BADGE_PLATFORM_TIPS: FeaturedBadgePlatformTip[] = [
  {
    platform: 'WordPress',
    tip: 'In the block editor, add a Custom HTML block and paste the snippet. Or use an Image block, upload the PNG, then link it to the URL in the snippet.',
  },
  {
    platform: 'Webflow',
    tip: 'Add an Embed element and paste the snippet, or drop an Image, set the PNG, and wrap it with a Link using the href from the snippet.',
  },
  {
    platform: 'Wix',
    tip: 'In the editor, add an Image in your footer, upload the PNG badge, then link it (Link → Web address) to the badge URL from the snippet. Embed HTML also works if you paste the snippet, but Wix shows that code inside a sandboxed iframe.',
  },
  {
    platform: 'Squarespace',
    tip: 'Add a Code block and paste the snippet. If SVG is blocked, upload the PNG as an Image block and link it to the listing URL.',
  },
  {
    platform: 'Framer',
    tip: 'Add an Embed component and paste the snippet, or place an Image with the PNG and set its link to the listing URL.',
  },
]

export const FEATURED_BADGE_PLACEMENT_HINT =
  'A good fit for your footer, About page, or Press page.'

/** Short optional line for the “listing is live” approval email. */
export function featuredBadgeApprovalEmailLine(): { html: string; text: string } {
  const html = `<p>Optional: add a Nomad Directory badge to your site — <a href="${FEATURED_BADGE_CONSOLE_URL}">get the snippet in your console</a>.</p>`
  const text = `Optional: add a Nomad Directory badge to your site — get the snippet in your console: ${FEATURED_BADGE_CONSOLE_URL}`
  return { html, text }
}
