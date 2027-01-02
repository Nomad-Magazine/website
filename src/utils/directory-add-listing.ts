import type { ListingPayload } from './directory-workspace'

/**
 * Multi-step control (Variant A) for /nomad-directory-add/.
 * Step ids `featured` / `boost` are internal; labels are user-facing.
 * `featured` is only shown when Conversion Test 5 is on (see addListingStepsForVariant).
 * Overview `intro` is always first (value-first pitch from #137).
 */
export const ADD_LISTING_STEPS = [
  { id: 'intro', label: 'Overview' },
  { id: 'business', label: 'Business' },
  { id: 'about', label: 'Details' },
  { id: 'logo', label: 'Logo' },
  { id: 'featured', label: 'Profile' },
  { id: 'boost', label: 'Promote' },
  { id: 'verify', label: 'Email' },
] as const

/**
 * Single-page treatment (Variant B): value overview, then all listing fields,
 * optional Featured Profile (Test 5), verify email, then promote/publish.
 */
export const ADD_LISTING_STEPS_SINGLE_PAGE = [
  { id: 'intro', label: 'Overview' },
  { id: 'details', label: 'Listing' },
  { id: 'featured', label: 'Profile' },
  { id: 'verify', label: 'Email' },
  { id: 'boost', label: 'Promote' },
] as const

/** Test 4 / tiers-off: omit the Featured Profile add-on step (matches main). */
export const ADD_LISTING_STEPS_NO_FEATURED = [
  { id: 'intro', label: 'Overview' },
  { id: 'business', label: 'Business' },
  { id: 'about', label: 'Details' },
  { id: 'logo', label: 'Logo' },
  { id: 'boost', label: 'Promote' },
  { id: 'verify', label: 'Email' },
] as const

export const ADD_LISTING_STEPS_SINGLE_PAGE_NO_FEATURED = [
  { id: 'intro', label: 'Overview' },
  { id: 'details', label: 'Listing' },
  { id: 'verify', label: 'Email' },
  { id: 'boost', label: 'Promote' },
] as const

export type AddListingStepId =
  | (typeof ADD_LISTING_STEPS)[number]['id']
  | (typeof ADD_LISTING_STEPS_SINGLE_PAGE)[number]['id']
  | (typeof ADD_LISTING_STEPS_NO_FEATURED)[number]['id']
  | (typeof ADD_LISTING_STEPS_SINGLE_PAGE_NO_FEATURED)[number]['id']
export type AddListingBoost = 'free' | 'monthly' | 'yearly'
export type AddListingValues = Omit<ListingPayload, 'image' | 'screenshot'> & {
  boost: AddListingBoost
  email: string
  contact_first_name: string
  contact_last_name: string
  newsletter_opt_in: boolean
}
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
  // Standard listing (€19 when fee is on) is the default; Spotlight is optional.
  boost: 'free',
  email: '',
  contact_first_name: '',
  contact_last_name: '',
  // Public add form defaults to opted-in; users can still uncheck.
  newsletter_opt_in: true,
}

/**
 * Merge a localStorage draft onto empty defaults.
 * Missing `newsletter_opt_in` stays true (default checked). An explicit `false` is kept.
 */
export function mergeAddListingDraft(saved?: Partial<AddListingValues> | null): AddListingValues {
  return { ...emptyAddListing, ...(saved || {}) }
}

/**
 * Draft schema version. v1 had no Overview step; v2 prepends intro and defaults Promote to Standard.
 * Bump the storage key when the step list changes so old indexes don't land people on the wrong step.
 */
export const ADD_LISTING_DRAFT_VERSION = 2 as const
export const ADD_LISTING_DRAFT_STORAGE_KEY = 'nomad-directory-add-v2'
/** Pre-Overview drafts (business-first multi_step / details-first single_page). */
export const ADD_LISTING_DRAFT_STORAGE_KEY_LEGACY = 'nomad-directory-add-v1'

/** Shift a pre-Overview step index forward by one (intro was prepended). */
export function migrateAddListingDraftStep(options: {
  step: number
  /** Missing / < 2 means a pre-Overview draft. */
  draftVersion?: number | null
  maxStep: number
}): number {
  const raw = Number(options.step)
  let step = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0
  const version = typeof options.draftVersion === 'number' ? options.draftVersion : 1
  if (version < ADD_LISTING_DRAFT_VERSION) step += 1
  return Math.min(step, Math.max(0, options.maxStep))
}

/**
 * Pre-Overview drafts may have Monthly Spotlight still selected from an older default.
 * Migrated drafts always resume on Standard; current-version drafts keep an explicit choice.
 */
export function migrateAddListingDraftBoost(
  boost: string | null | undefined,
  draftVersion?: number | null,
): AddListingBoost {
  const version = typeof draftVersion === 'number' ? draftVersion : 1
  if (version < ADD_LISTING_DRAFT_VERSION) return 'free'
  if (boost === 'monthly' || boost === 'yearly' || boost === 'free') return boost
  return 'free'
}

/** Options shown on the upsell step; paid prices match Stripe Spotlight (console /console/boost/). */
export const ADD_LISTING_BOOST_PLANS: Record<AddListingBoost, AddListingBoostPlan> = {
  monthly: {
    label: 'Monthly Spotlight',
    price: '€9 / month',
    priceMain: '€9',
    period: '/ month',
    blurb: 'Optional: homepage & directory Featured spot · Cancel anytime',
  },
  yearly: {
    label: 'Annual Spotlight',
    price: '€90 / year',
    priceMain: '€7.50',
    period: '/ month',
    billedAs: '€90 billed yearly',
    savingsBadge: 'Save 2 months',
    blurb: 'Optional: lock in your Featured spot for a year and get 2 months free',
  },
  free: {
    label: 'Standard listing',
    price: '€0',
    priceMain: '€0',
    period: '',
    blurb: 'Directory card, no Featured spot',
    recommended: true,
  },
}

export const ADD_LISTING_BOOST_HEADING = 'Get discovered first by nomads planning their next move'

/**
 * Promote scarcity subline with a live listing count (rounded down to nearest 10).
 * Public card still shows the SPONSORED disclosure label; marketing uses “Featured”.
 */
export function addListingBoostSubline(listingCount: number): string {
  const n =
    Number.isFinite(listingCount) && listingCount > 0 ? Math.floor(listingCount / 10) * 10 : 260
  return `Stand out from ${n}+ listings. Only 4 Featured spots available.`
}

/** Fallback when a live count is unavailable (same rounding rule as {@link addListingBoostSubline}). */
export const ADD_LISTING_BOOST_SUBLINE = addListingBoostSubline(260)

/** Benefit bullets for the Promote / Featured upsell step (shared with the page for a single source of copy). */
export const ADD_LISTING_BOOST_BENEFITS = [
  'Prime homepage & directory placement: appear first on the Nomad Magazine homepage and at the top of the directory, above the regular listings.',
  'Targeted category & country visibility: reach readers browsing your category or country.',
  'A highlighted card that draws the eye and signals an active, trusted brand.',
] as const

/** Honest scarcity line — matches SPOTLIGHT_MAX_SPONSORED in directory-spotlight. */
export const ADD_LISTING_BOOST_SCARCITY = 'Only 4 Featured spots'

export const ADD_LISTING_BOOST_PAY_COPY =
  "You'll pay securely with Stripe after confirming your email. If your listing isn't approved, you get a full refund."

/** Short transparency note for console / surfaces that are not mid email-verify. */
export const ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE =
  'Sponsored cards are clearly labelled SPONSORED. Secure checkout via Stripe — cancel anytime.'

/** Pending listing paid from console or add-flow: Spotlight is gated on approval. */
export const ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE =
  "Your Spotlight starts when the listing is approved. Full refund if it isn't."

/** Owner console eligibility one-liner (approved live or any pending review). */
export const CONSOLE_BOOST_ELIGIBILITY_NOTE =
  'Sponsorship is for approved listings, or listings pending review.'

export const ADD_LISTING_BOOST_SOLD_OUT_COPY =
  'All 4 Featured spots are taken. Continue with a standard listing.'

/** Console Promote sold-out banner — waitlist join + spot-open email are real. */
export const CONSOLE_BOOST_SOLD_OUT_COPY =
  "All 4 Featured spots are taken. Join the waitlist below and we'll email you when one opens."

/** Public /feature-your-business/ sold-out banner (no add-form “Submit free now”). */
export const FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY =
  'All 4 Featured spots are taken. A waitlist is open.'

export const ADD_LISTING_BOOST_WAITLIST_OPT_IN_LABEL = 'Email me when a Featured spot opens'

/** Console CTA when the owner has no listing yet. */
export const CONSOLE_BOOST_ADD_LISTING_HREF = '/nomad-directory-add/?plan=monthly'

/** Admin / review note when a free submit happens while Featured spots are full. */
export function addListingBoostWaitlistNote(preferredPlan: 'monthly' | 'yearly'): string {
  const plan = ADD_LISTING_BOOST_PLANS[preferredPlan]
  return `Featured waitlist: owner wants ${plan.label} (${plan.price}) when a Featured spot opens.`
}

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
  intro: [],
  business: ['title', 'category', 'website'],
  about: ['description', 'location', 'special_offer'],
  logo: ['logo'],
  details: ['title', 'category', 'website', 'description', 'location', 'special_offer', 'logo'],
  featured: [],
  boost: ['boost'],
  verify: ['email', 'contact_first_name', 'contact_last_name', 'newsletter_opt_in'],
}

/** Same limits as the console form and public.directory_clean_payload, so the database never rejects a wizard submission. */
export function validateAddListing(
  values: AddListingValues,
  categories: readonly string[],
  step?: AddListingStepId,
  options: { hasLogo?: boolean; requireEmail?: boolean } = {},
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
    const email = values.email.trim()
    // Signed-in visitors skip the email field; unsigned must enter a valid address (inline, not only a top alert).
    if (options.requireEmail || email) {
      check('email', !email ? 'Enter your email address.' : !emailPattern.test(email) ? 'Enter a valid email address.' : false)
    }
    const firstName = values.contact_first_name.trim()
    const lastName = values.contact_last_name.trim()
    check('contact_first_name', !firstName ? 'Enter your first name.' : firstName.length < 1 || firstName.length > 100 ? 'Use 1–100 characters for your first name.' : false)
    check('contact_last_name', !lastName ? 'Enter your last name.' : lastName.length < 1 || lastName.length > 100 ? 'Use 1–100 characters for your last name.' : false)
  }
  return errors
}

/** Normalize a pasted email OTP (spaces / dashes) to 6 digits, or null if incomplete. */
export function normalizeEmailOtp(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '')
  return /^\d{6}$/.test(digits) ? digits : null
}

/** The listing payload saved through directory_save_listing (same shape as the console form). */
export function addListingPayload(values: AddListingValues, image = '', screenshot = ''): ListingPayload {
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    website: normalizeWebsite(values.website),
    category: values.category,
    location: values.location.trim(),
    special_offer: values.special_offer.trim(),
    image,
    screenshot,
  }
}

export type AddListingBoostPaymentState = 'unpaid' | 'paid' | 'unknown'

/** One line for the admin review email with the Spotlight plan chosen on the upsell step. */
export function addListingBoostNote(
  boost: AddListingBoost,
  payment: AddListingBoostPaymentState = 'unpaid',
): string {
  if (boost === 'free') return 'Spotlight: Standard listing (no Featured spot).'
  const plan = ADD_LISTING_BOOST_PLANS[boost]
  const status = payment === 'paid' ? 'paid' : 'payment pending'
  return `${plan.label}, ${status} (${plan.price}). Spotlight goes live only on approval.`
}
