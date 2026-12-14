import type { ListingPayload } from './directory-workspace'

/** Steps of the public add-listing wizard (/nomad-directory-add/), in order. */
export const ADD_LISTING_STEPS = [
  { id: 'business', label: 'Business' },
  { id: 'about', label: 'Details' },
  { id: 'logo', label: 'Logo' },
  { id: 'boost', label: 'Boost' },
  { id: 'verify', label: 'Email' },
] as const
export type AddListingStepId = (typeof ADD_LISTING_STEPS)[number]['id']
export type AddListingBoost = 'free' | 'monthly' | 'yearly'
export type AddListingValues = Omit<ListingPayload, 'image'> & { boost: AddListingBoost; email: string; contact_first_name: string; contact_last_name: string; newsletter_opt_in: boolean }
export type AddListingErrors = Partial<Record<keyof AddListingValues | 'logo', string>>

export type AddListingBoostPlan = {
  label: string
  /** Compact price string used in admin notes and the done screen (keep stable). */
  price: string
  /** Large figure on the plan card (yearly shows monthly equivalent). */
  priceMain: string
  period: string
  blurb: string
  billedAs?: string
  savingsBadge?: string
  recommended?: boolean
}

export const emptyAddListing: AddListingValues = {
  title: '',
  category: '',
  website: '',
  description: '',
  location: '',
  special_offer: '',
  // Yearly is the conversion default (recommended); free stays available via the secondary path.
  boost: 'yearly',
  email: '',
  contact_first_name: '',
  contact_last_name: '',
  newsletter_opt_in: false,
}

/** Paid options shown on the upsell step; prices match the existing Stripe Boost prices (console /console/boost/). */
export const ADD_LISTING_BOOST_PLANS: Record<Exclude<AddListingBoost, 'free'>, AddListingBoostPlan> = {
  monthly: {
    label: 'Boost monthly',
    price: '€19 / month',
    priceMain: '€19',
    period: '/ month',
    blurb: 'Sponsored spotlight · cancel any time',
  },
  yearly: {
    label: 'Boost yearly',
    price: '€190 / year',
    priceMain: '€15.83',
    period: '/ month',
    billedAs: '€190 billed yearly',
    savingsBadge: 'Save 2 months',
    blurb: 'Best value — same spotlight, 2 months free',
    recommended: true,
  },
}

/** Benefit bullets for the Boost upsell step (shared with the page for a single source of copy). */
export const ADD_LISTING_BOOST_BENEFITS = [
  'Top spot in the directory Spotlight row (clearly labelled SPONSORED)',
  'Also shown on matching category and country pages',
  'More clicks through to your website from nomads browsing the directory',
] as const

/** Honest scarcity line — matches SPOTLIGHT_MAX_SPONSORED in directory-spotlight. */
export const ADD_LISTING_BOOST_SCARCITY = 'Only 4 Sponsored spots'

export const ADD_LISTING_BOOST_PAY_COPY =
  "You'll pay securely with Stripe after confirming your email. Your Boost starts the moment your listing is approved — if it isn't approved, you get a full refund."

export const ADD_LISTING_BOOST_SOLD_OUT_COPY =
  'All 4 Sponsored spots are currently filled. You can still Boost — after approval your listing joins the Sponsored pool and appears when a spot opens (sponsors rotate).'

const httpsUrl = /^https:\/\/[a-zA-Z0-9][^\s]+$/
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Accepts "example.com" or "http://example.com" and returns the HTTPS form the directory requires. */
export function normalizeWebsite(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^https:\/\//i.test(trimmed)) return 'https://' + trimmed.slice(8)
  if (/^http:\/\//i.test(trimmed)) return 'https://' + trimmed.slice(7)
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed
  return 'https://' + trimmed.replace(/^\/+/, '')
}

const fieldsByStep: Record<AddListingStepId, Array<keyof AddListingValues | 'logo'>> = {
  business: ['title', 'category', 'website'],
  about: ['description', 'location', 'special_offer'],
  logo: ['logo'],
  boost: ['boost'],
  verify: ['email', 'contact_first_name', 'contact_last_name', 'newsletter_opt_in'],
}

/** Same limits as the console form and public.directory_clean_payload, so the database never rejects a wizard submission. */
export function validateAddListing(
  values: AddListingValues,
  categories: readonly string[],
  step?: AddListingStepId,
  options: { hasLogo?: boolean } = {},
): AddListingErrors {
  const errors: AddListingErrors = {}
  const only = step ? new Set(fieldsByStep[step]) : null
  const check = (field: keyof AddListingErrors, message: string | false) => {
    if (message && (!only || only.has(field))) errors[field] = message
  }
  const title = values.title.trim()
  const description = values.description.trim()
  const website = normalizeWebsite(values.website)
  check('title', !title ? 'Enter your business name.' : title.length < 2 || title.length > 120 ? 'Use 2–120 characters for the name.' : false)
  check('category', !categories.includes(values.category) ? 'Choose a category.' : false)
  check('website', !website ? 'Enter your website.' : !httpsUrl.test(website) || website.length > 2000 ? 'Enter a valid website, for example https://yourbusiness.com' : false)
  check(
    'description',
    !description
      ? 'Describe your business in a few sentences.'
      : description.length > 4000
        ? 'Keep the description under 4,000 characters.'
        : false,
  )
  check('location', values.location.trim().length > 300 ? 'Keep the location under 300 characters.' : false)
  check('special_offer', values.special_offer.trim().length > 4000 ? 'Keep the offer under 4,000 characters.' : false)
  check('boost', !['free', 'monthly', 'yearly'].includes(values.boost) ? 'Choose a listing option.' : false)
  // Logo is required on the public add wizard (Step 3 + final submit). Owner edit keeps legacy empty logos.
  if (options.hasLogo !== undefined) {
    check('logo', options.hasLogo ? false : 'Upload a logo to continue.')
  }
  if (step === 'verify') {
    // Only check email if not provided (signed-in visitors don't need to re-enter email)
    if (values.email.trim()) {
      check('email', !emailPattern.test(values.email.trim()) ? 'Enter a valid email address.' : false)
    }
    const firstName = values.contact_first_name.trim()
    const lastName = values.contact_last_name.trim()
    check('contact_first_name', !firstName ? 'Enter your first name.' : firstName.length < 1 || firstName.length > 100 ? 'Use 1–100 characters for your first name.' : false)
    check('contact_last_name', !lastName ? 'Enter your last name.' : lastName.length < 1 || lastName.length > 100 ? 'Use 1–100 characters for your last name.' : false)
  }
  return errors
}

/** The listing payload saved through directory_save_listing (same shape as the console form). */
export function addListingPayload(values: AddListingValues, image = ''): ListingPayload {
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    website: normalizeWebsite(values.website),
    category: values.category,
    location: values.location.trim(),
    special_offer: values.special_offer.trim(),
    image,
  }
}

export type AddListingBoostPaymentState = 'unpaid' | 'paid' | 'unknown'

/** One line for the admin review email with the Boost plan chosen on the upsell step. */
export function addListingBoostNote(
  boost: AddListingBoost,
  payment: AddListingBoostPaymentState = 'unpaid',
): string {
  if (boost === 'free') return 'Boost plan chosen: Free listing.'
  const plan = ADD_LISTING_BOOST_PLANS[boost]
  const base = 'Boost plan chosen: ' + plan.label + ' (' + plan.price + ').'
  if (payment === 'paid') {
    return (
      base +
      ' PAID via Stripe. Boost goes live only when this listing is approved. If you reject it, refund and cancel the subscription.'
    )
  }
  return (
    base +
    ' Payment via Stripe Checkout after email verification (may still be unpaid if they abandoned checkout). Boost goes live only on approval; reject must refund if paid.'
  )
}
