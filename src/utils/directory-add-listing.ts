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
    blurb: 'Ideal for a launch, a new cohort or peak season. Cancel anytime.',
  },
  yearly: {
    label: 'Annual Spotlight',
    price: '€90 / year',
    priceMain: '€7.50',
    period: '/ month',
    billedAs: '€90 billed yearly',
    savingsBadge: 'Save 2 months',
    blurb: 'Keep your spot all year and save €18.',
  },
  free: {
    label: 'Standard listing',
    price: '€0',
    priceMain: '€0',
    period: '',
    blurb: 'Directory card, no Spotlight spot',
    recommended: true,
  },
}

/** Compact checkout heading (add-listing Promote + console). */
export const ADD_LISTING_BOOST_HEADING = 'Skip the scroll: take one of 4 Spotlight spots'

/**
 * Promote subline. Listing count kept for analytics contexts; copy stays outcome-focused.
 * Public card still shows the SPONSORED disclosure label.
 */
export function addListingBoostSubline(_listingCount?: number): string {
  return 'Paid Spotlight cards come first on the homepage directory, main directory, and your category pages.'
}

/** Fallback when a live count is unavailable. */
export const ADD_LISTING_BOOST_SUBLINE = addListingBoostSubline(260)

/** Compact benefit bullets for the Promote / console checkout selector. */
export const ADD_LISTING_BOOST_BENEFITS = [
  'At the front, not in the list — paid Spotlight cards show before every other card in the Spotlight strip on the homepage and directory',
  'Where your customers look — also first on your category, country and continent pages',
  'A direct route to your site — logo, website preview and short description, one click to your website',
  'First in the directory — Spotlight projects appear first in regular listings under the default sort',
] as const

/** Honest scarcity line — matches SPOTLIGHT_MAX_SPONSORED in directory-spotlight. */
export const ADD_LISTING_BOOST_SCARCITY = 'Only 4 Spotlight spots'

export const ADD_LISTING_BOOST_PAY_COPY =
  "You'll pay securely with Stripe after confirming your email. Spotlight starts on approval. Full refund if we don't approve a new listing. Cancel anytime via Manage billing in the console."

/** Short transparency note / fine print for sales + console surfaces. */
export const ADD_LISTING_BOOST_SPONSORED_LABEL_NOTE =
  "Spotlight cards are labelled Sponsored. We can't promise a specific number of visits or sales. Cancel anytime via Manage billing in the console."

/** Pending listing paid from console or add-flow: Spotlight is gated on approval. */
export const ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE =
  "Your Spotlight starts when the listing is approved. Full refund if it isn't."

/** Owner console eligibility one-liner (approved live or any pending review). */
export const CONSOLE_BOOST_ELIGIBILITY_NOTE =
  'Spotlight is for approved listings, or listings pending review.'

export const ADD_LISTING_BOOST_SOLD_OUT_COPY =
  'All 4 Spotlight spots are taken. Continue with a standard listing.'

/** Console Promote sold-out banner — waitlist join + spot-open email are real. */
export const CONSOLE_BOOST_SOLD_OUT_COPY =
  "All 4 Spotlight spots are taken. Join the waitlist below and we'll email you when one opens."

/** Public /feature-your-business/ sold-out banner (no add-form “Submit free now”). */
export const FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY =
  'All 4 Spotlight spots are taken. A waitlist is open.'

export const ADD_LISTING_BOOST_WAITLIST_OPT_IN_LABEL = 'Email me when a Spotlight spot opens'

/** Sales page (/feature-your-business/) value-first copy. */
export const FEATURE_SPOTLIGHT_HEADLINE = 'Skip the scroll. Take one of 4 spots at the front.'
export const FEATURE_SPOTLIGHT_INTRO =
  'Spotlight puts your project in one of 4 reserved spots at the front of the Nomad Magazine homepage directory section, the main Nomad Directory, and your category and country pages.'
export const FEATURE_SPOTLIGHT_BENEFITS = [
  {
    title: 'At the front, not in the list',
    body: 'Paid Spotlight cards show before every other card in the Spotlight strip on the homepage and directory.',
  },
  {
    title: 'Where your customers look',
    body: 'Also first on your category, country and continent pages.',
  },
  {
    title: 'A direct route to your site',
    body: 'Logo, website preview and short description, one click to your website.',
  },
  {
    title: 'First in the directory',
    body: 'Spotlight projects appear first in regular listings under the default sort.',
  },
  {
    title: 'Only 4 spots total',
    body: "You won't be buried in an endless ad feed. When all 4 are taken, new spots wait for the next opening.",
  },
] as const
export const FEATURE_SPOTLIGHT_OBJECTION_Q = 'My listing is already in the directory. Why pay for Spotlight?'
export const FEATURE_SPOTLIGHT_OBJECTION_A =
  "A regular listing helps nomads who search for your category or already know your name. Spotlight puts your logo, preview and link in front of readers who aren't searching yet, right on the homepage and before they scroll past the first row."
export const FEATURE_SPOTLIGHT_WHO_FOR =
  'Built for indie makers, coliving and coworking hosts, and tools and services for digital nomads.'
export const FEATURE_SPOTLIGHT_CTA_PRIMARY = 'Claim a Spotlight spot →'
export const FEATURE_SPOTLIGHT_CTA_SECONDARY = 'Already listed? Upgrade to Spotlight →'
export const FEATURE_SPOTLIGHT_FAQ = [
  {
    q: 'Is Spotlight the same as the €19 publish fee?',
    a: 'No. The €19 publish fee is a one-time Listing fee. Spotlight is a separate, optional upgrade (€9/month or €90/year) labelled Sponsored.',
  },
  {
    q: "Monthly or Annual — what's different?",
    a: 'Placements are identical. Monthly is ideal for a launch, new cohort or peak season. Annual is €7.50/mo (€90 billed yearly) and saves €18 — keep your spot all year.',
  },
  {
    q: 'When does Spotlight start, and can I cancel?',
    a: "It starts on approval. Full refund if a new listing isn't approved. Cancel anytime via Manage billing in the console.",
  },
] as const

/** End-of-carousel CTA card body on DirectorySpotlightRow. */
export const SPOTLIGHT_WANT_TO_BE_HERE_BODY =
  'Put your logo and project at the front of the Spotlight on our homepage and directory.'

/** Console CTA when the owner has no listing yet. */
export const CONSOLE_BOOST_ADD_LISTING_HREF = '/nomad-directory-add/?plan=monthly'

/** Admin / review note when a free submit happens while Spotlight spots are full. */
export function addListingBoostWaitlistNote(preferredPlan: 'monthly' | 'yearly'): string {
  const plan = ADD_LISTING_BOOST_PLANS[preferredPlan]
  return `Spotlight waitlist: owner wants ${plan.label} (${plan.price}) when a Spotlight spot opens.`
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
