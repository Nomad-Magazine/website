import type { AddListingBoost } from './directory-add-listing'
import type { ListingPayload } from './directory-workspace'

/** Logo must be a Supabase Storage path owned by the submitter (new public wizard submissions). */
export function requireSubmittedLogo(image: string): string | null {
  const value = image.trim()
  if (!value.startsWith('storage://') || value.length <= 'storage://'.length) {
    return 'Upload a logo before submitting.'
  }
  return null
}

export function isValidBoostPlan(value: string): value is AddListingBoost {
  return value === 'free' || value === 'monthly' || value === 'yearly'
}

export function normalizeBoostPlan(value: string | null | undefined): AddListingBoost {
  const plan = String(value || 'free').trim().toLowerCase()
  return isValidBoostPlan(plan) ? plan : 'free'
}

/**
 * Mirrors directory_save_listing boost_plan handling:
 * - insert: empty/null → 'free'
 * - update: empty/null → keep existing
 */
export function resolveBoostPlanForSave(
  incoming: string | null | undefined,
  existing: string | null | undefined,
  mode: 'insert' | 'update',
): AddListingBoost {
  const plan = nullif(String(incoming ?? '').trim().toLowerCase())
  if (plan && !isValidBoostPlan(plan)) throw new Error('Invalid boost plan.')
  if (mode === 'insert') return (plan as AddListingBoost) || 'free'
  return (plan as AddListingBoost) || normalizeBoostPlan(existing)
}

function nullif(value: string): string | null {
  return value === '' ? null : value
}

export function boostPlanAdminLabel(plan: string): string {
  const normalized = normalizeBoostPlan(plan)
  if (normalized === 'free') return 'Free'
  if (normalized === 'monthly') return 'Monthly Spotlight (€19 / month)'
  return 'Annual Spotlight (€190 / year)'
}

/** Notes stored on the SmartSuite record for staff context (create only). */
export function buildSmartSuiteSubmissionNotes(options: {
  boostPlan: AddListingBoost
  newsletterOptIn: boolean
  source?: string
}): string {
  const source = options.source || 'nomad-directory-add'
  const boost = boostPlanAdminLabel(options.boostPlan)
  const newsletter = options.newsletterOptIn ? 'yes' : 'no'
  return `Submitted via ${source}. Spotlight plan: ${boost}. Newsletter opt-in: ${newsletter}.`
}

export type SmartSuiteListingFields = {
  title: string
  description: string
  website: string
  categoryValue: string
  location: string
  specialOffer: string
  contactName: string
  email: string
  notes: string
  published: boolean
}

/** Map a managed-listing draft (+ contact/boost metadata) into SmartSuite field values. */
export function mapListingToSmartSuiteFields(options: {
  draft: ListingPayload
  categoryValue: string
  contactFirstName: string
  contactLastName: string
  email: string
  boostPlan: AddListingBoost
  newsletterOptIn: boolean
  published: boolean
  source?: string
}): SmartSuiteListingFields {
  const contactName = `${options.contactFirstName.trim()} ${options.contactLastName.trim()}`.trim()
  return {
    title: options.draft.title.trim(),
    description: options.draft.description.trim(),
    website: options.draft.website.trim(),
    categoryValue: options.categoryValue,
    location: options.draft.location.trim(),
    specialOffer: options.draft.special_offer.trim(),
    contactName,
    email: options.email.trim().toLowerCase(),
    notes: buildSmartSuiteSubmissionNotes({
      boostPlan: options.boostPlan,
      newsletterOptIn: options.newsletterOptIn,
      source: options.source,
    }),
    published: options.published,
  }
}

/**
 * Fields for updateListingById on admin approve.
 * Intentionally omits notes (s099981076) so staff/submission notes are never clobbered.
 */
export function buildSmartSuiteApproveUpdate(fields: SmartSuiteListingFields) {
  return {
    title: fields.title,
    description: fields.description,
    website: fields.website,
    specialOffer: fields.specialOffer,
    location: fields.location,
    categoryValue: fields.categoryValue,
    contactName: fields.contactName,
    // Respect owner_hidden: Approve must not force-publish a listing the owner hid.
    published: Boolean(fields.published),
  }
}
