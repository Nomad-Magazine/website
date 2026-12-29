/**
 * Conversion Test 5 — Featured Profile (one-time paid add-on; price from PUBLISH_FEE_COPY / config).
 * Dedicated indexable project page on nomad-magazine.com; owners edit fields themselves.
 */

import type { ListingPayload } from './directory-workspace'

export const FEATURED_PROFILE_PRODUCT_TIER = 'featured_profile' as const
export const BASIC_PUBLISH_TIER = 'basic' as const

export type PublishTierId = typeof BASIC_PUBLISH_TIER | typeof FEATURED_PROFILE_PRODUCT_TIER

export type FeaturedFaq = { question: string; answer: string }

export type FeaturedProfilePayload = {
  /** Longer about / project story (beyond the directory card blurb). */
  body: string
  pricing_model: string
  best_for: string
  /** Exactly 3 key features when complete; may be shorter while drafting. */
  features: string[]
  /** 1–2 FAQs. */
  faqs: FeaturedFaq[]
  /** 3–5 screenshots — only `storage://…` paths uploaded via the server. */
  screenshots: string[]
}

/** Screenshots must be storage:// paths from our upload pipeline — never arbitrary remote URLs. */
export function isAllowedFeaturedScreenshot(value: string): boolean {
  const path = String(value || '').trim()
  return path.startsWith('storage://') && path.length > 'storage://'.length && !path.includes('..')
}

export const FEATURED_PROFILE_LIMITS = {
  bodyMax: 4000,
  pricingModelMax: 200,
  bestForMax: 200,
  featureMax: 120,
  featureCount: 3,
  faqQuestionMax: 200,
  faqAnswerMax: 1000,
  faqMin: 1,
  faqMax: 2,
  screenshotMin: 3,
  screenshotMax: 5,
} as const

export const emptyFeaturedProfile: FeaturedProfilePayload = {
  body: '',
  pricing_model: '',
  best_for: '',
  features: ['', '', ''],
  faqs: [{ question: '', answer: '' }],
  screenshots: [],
}

/** Public path for a featured project page (trailing slash). Uses managed listing uuid. */
export function featuredProfilePath(listingId: string): string {
  const id = String(listingId || '').trim()
  return `/nomad_directory/p/${id}/`
}

export function isPublishTierId(value: unknown): value is PublishTierId {
  return value === BASIC_PUBLISH_TIER || value === FEATURED_PROFILE_PRODUCT_TIER
}

export function normalizeFeaturedProfile(
  raw: Partial<FeaturedProfilePayload> | null | undefined,
): FeaturedProfilePayload {
  const features = Array.isArray(raw?.features)
    ? raw!.features.map((f) => String(f || '').trim()).slice(0, FEATURED_PROFILE_LIMITS.featureCount)
    : []
  while (features.length < FEATURED_PROFILE_LIMITS.featureCount) features.push('')
  const faqs = Array.isArray(raw?.faqs)
    ? raw!
        .faqs!.map((faq) => ({
          question: String(faq?.question || '').trim(),
          answer: String(faq?.answer || '').trim(),
        }))
        .filter((faq) => faq.question || faq.answer)
        .slice(0, FEATURED_PROFILE_LIMITS.faqMax)
    : []
  const screenshots = Array.isArray(raw?.screenshots)
    ? raw!.screenshots
        .map((s) => String(s || '').trim())
        .filter((s) => isAllowedFeaturedScreenshot(s))
        .slice(0, FEATURED_PROFILE_LIMITS.screenshotMax)
    : []
  return {
    body: String(raw?.body || '').trim(),
    pricing_model: String(raw?.pricing_model || '').trim(),
    best_for: String(raw?.best_for || '').trim(),
    features,
    faqs: faqs.length ? faqs : [{ question: '', answer: '' }],
    screenshots,
  }
}

/**
 * Keep only screenshots the owner already had on the profile or just uploaded via the API.
 * Drops client-supplied arbitrary URLs.
 */
export function reconcileFeaturedScreenshots(options: {
  existing: string[]
  requested: string[]
  uploaded: string[]
}): string[] {
  const allowedExisting = new Set(options.existing.filter((s) => isAllowedFeaturedScreenshot(s)))
  const uploaded = options.uploaded.filter((s) => isAllowedFeaturedScreenshot(s))
  const kept = options.requested.filter((s) => allowedExisting.has(s))
  return [...kept, ...uploaded].filter(isAllowedFeaturedScreenshot).slice(0, FEATURED_PROFILE_LIMITS.screenshotMax)
}

/**
 * Sensible defaults so a paid Featured listing can go live before the owner
 * finishes the extended form (card description → body; empty structured fields).
 */
export function seedFeaturedProfileFromListing(
  listing: Pick<ListingPayload, 'title' | 'description' | 'category'>,
): FeaturedProfilePayload {
  const description = String(listing.description || '').trim()
  const category = String(listing.category || '').trim()
  return normalizeFeaturedProfile({
    body: description,
    pricing_model: '',
    best_for: category ? `Digital nomads looking for ${category}` : 'Digital nomads',
    features: [
      description ? description.slice(0, FEATURED_PROFILE_LIMITS.featureMax) : 'Listed in the Nomad Directory',
      'Visit the website for current pricing and availability',
      'Contact the owner via their website',
    ],
    faqs: [
      {
        question: `What is ${listing.title || 'this project'}?`,
        answer: description || 'See the website for details.',
      },
    ],
    screenshots: [],
  })
}

export type FeaturedProfileErrors = Partial<{
  body: string
  pricing_model: string
  best_for: string
  features: string
  faqs: string
  screenshots: string
}>

/** Soft validation for drafts (owner can save incomplete). Strict mode for “mark complete”. */
export function validateFeaturedProfile(
  values: FeaturedProfilePayload,
  options: { strict?: boolean } = {},
): FeaturedProfileErrors {
  const errors: FeaturedProfileErrors = {}
  const body = values.body.trim()
  if (!body) errors.body = 'Add a longer project description.'
  else if (body.length > FEATURED_PROFILE_LIMITS.bodyMax) {
    errors.body = `Keep the description under ${FEATURED_PROFILE_LIMITS.bodyMax} characters.`
  }
  if (values.pricing_model.trim().length > FEATURED_PROFILE_LIMITS.pricingModelMax) {
    errors.pricing_model = `Keep pricing model under ${FEATURED_PROFILE_LIMITS.pricingModelMax} characters.`
  }
  if (values.best_for.trim().length > FEATURED_PROFILE_LIMITS.bestForMax) {
    errors.best_for = `Keep “best for” under ${FEATURED_PROFILE_LIMITS.bestForMax} characters.`
  }
  const filledFeatures = values.features.map((f) => f.trim()).filter(Boolean)
  for (const feature of values.features) {
    if (feature.trim().length > FEATURED_PROFILE_LIMITS.featureMax) {
      errors.features = `Each feature must be under ${FEATURED_PROFILE_LIMITS.featureMax} characters.`
      break
    }
  }
  const filledFaqs = values.faqs.filter((f) => f.question.trim() && f.answer.trim())
  for (const faq of values.faqs) {
    if (faq.question.trim().length > FEATURED_PROFILE_LIMITS.faqQuestionMax) {
      errors.faqs = `Keep FAQ questions under ${FEATURED_PROFILE_LIMITS.faqQuestionMax} characters.`
      break
    }
    if (faq.answer.trim().length > FEATURED_PROFILE_LIMITS.faqAnswerMax) {
      errors.faqs = `Keep FAQ answers under ${FEATURED_PROFILE_LIMITS.faqAnswerMax} characters.`
      break
    }
  }
  if (values.screenshots.length > FEATURED_PROFILE_LIMITS.screenshotMax) {
    errors.screenshots = `Use at most ${FEATURED_PROFILE_LIMITS.screenshotMax} screenshots.`
  }
  if (values.screenshots.some((s) => !isAllowedFeaturedScreenshot(s))) {
    errors.screenshots = 'Screenshots must be uploaded as WebP images (invalid image path).'
  }

  if (options.strict) {
    if (!values.pricing_model.trim()) errors.pricing_model = 'Add a pricing model (for example Free, Freemium, or Paid).'
    if (!values.best_for.trim()) errors.best_for = 'Say who this is best for.'
    if (filledFeatures.length < FEATURED_PROFILE_LIMITS.featureCount) {
      errors.features = `Add ${FEATURED_PROFILE_LIMITS.featureCount} key features.`
    }
    if (filledFaqs.length < FEATURED_PROFILE_LIMITS.faqMin) {
      errors.faqs = 'Add at least one FAQ.'
    }
    if (values.screenshots.length < FEATURED_PROFILE_LIMITS.screenshotMin) {
      errors.screenshots = `Add ${FEATURED_PROFILE_LIMITS.screenshotMin}–${FEATURED_PROFILE_LIMITS.screenshotMax} screenshots.`
    }
  }
  return errors
}

/** True when the owner has filled the extended fields enough to treat the profile as complete. */
export function isFeaturedProfileComplete(values: FeaturedProfilePayload): boolean {
  return Object.keys(validateFeaturedProfile(values, { strict: true })).length === 0
}

export type PublicFeaturedProfile = {
  listing_id: string
  public_id: string
  title: string
  category: string
  description: string
  website: string
  image: string
  location: string
  special_offer: string
  profile: FeaturedProfilePayload
  profile_complete: boolean
  updated_at: string
}

export function featuredProfileSchema(options: {
  title: string
  description: string
  url: string
  website: string
  image?: string
  site: string
}) {
  return {
    '@context': 'https://schema.org' as const,
    '@type': 'WebPage' as const,
    name: options.title,
    description: options.description,
    url: options.url,
    ...(options.image ? { primaryImageOfPage: options.image } : {}),
    about: {
      '@type': 'SoftwareApplication' as const,
      name: options.title,
      description: options.description,
      url: options.website,
      applicationCategory: 'BusinessApplication',
      offers: {
        '@type': 'Offer' as const,
        url: options.website,
        availability: 'https://schema.org/InStock' as const,
      },
    },
    publisher: {
      '@type': 'Organization' as const,
      name: 'Nomad Magazine',
      url: options.site,
    },
    isPartOf: {
      '@type': 'CollectionPage' as const,
      name: 'Nomad Directory',
      url: `${options.site}nomad_directory/`,
    },
  }
}
