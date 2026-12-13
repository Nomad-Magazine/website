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

export function boostPlanAdminLabel(plan: string): string {
  const normalized = normalizeBoostPlan(plan)
  if (normalized === 'free') return 'Free'
  if (normalized === 'monthly') return 'Boost monthly (€19 / month)'
  return 'Boost yearly (€190 / year)'
}

/** Notes stored on the SmartSuite record for staff context. */
export function buildSmartSuiteSubmissionNotes(options: {
  boostPlan: AddListingBoost
  newsletterOptIn: boolean
  source?: string
}): string {
  const source = options.source || 'nomad-directory-add'
  const boost = boostPlanAdminLabel(options.boostPlan)
  const newsletter = options.newsletterOptIn ? 'yes' : 'no'
  return `Submitted via ${source}. Boost plan: ${boost}. Newsletter opt-in: ${newsletter}.`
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

/** Raw SmartSuite create/update body keys used by the company table. */
export function smartSuiteRecordPayload(fields: SmartSuiteListingFields): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: fields.title,
    scea90e502: fields.description,
    sb788c266b: fields.website ? [fields.website] : [],
    s5576966ee: fields.specialOffer,
    sed1a49986: fields.location,
    s16e7a9d78: fields.contactName,
    sd6842e687: fields.email ? [fields.email] : [],
    sf4ad525dd: fields.published,
    s76871758e: 'x6Plx',
    s90e9b59f5: 'jq7Dr',
    s099981076: fields.notes,
  }
  if (fields.categoryValue) payload.sb685ab800 = fields.categoryValue
  return payload
}
