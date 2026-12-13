import { directoryImageUrl } from './directory-public'
import { serviceClient } from './directory-vote-cast'
import type { ListingPayload } from './directory-workspace'
import {
  createListing,
  DIRECTORY_CATEGORIES,
  updateListingById,
} from './smartsuite-directory'
import {
  mapListingToSmartSuiteFields,
  normalizeBoostPlan,
  type SmartSuiteListingFields,
} from './directory-smartsuite-sync'

async function logoFileFromImage(image: string): Promise<File | null> {
  const value = image.trim()
  if (!value) return null
  try {
    const url = value.startsWith('storage://') ? directoryImageUrl(value) : value
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) return null
    const absolute = url.startsWith('/') ? `https://nomad-magazine.com${url}` : url
    const response = await fetch(absolute)
    if (!response.ok) return null
    const blob = await response.blob()
    if (!blob.size) return null
    return new File([blob], 'logo.webp', { type: blob.type || 'image/webp' })
  } catch (error) {
    console.error('[DIRECTORY] Could not load logo for SmartSuite sync', error)
    return null
  }
}

function fieldsFromListing(options: {
  draft: ListingPayload
  contactFirstName: string
  contactLastName: string
  email: string
  boostPlan: string | null | undefined
  newsletterOptIn: boolean
  published: boolean
}): SmartSuiteListingFields {
  const categoryValue = DIRECTORY_CATEGORIES.find((category) => category.label === options.draft.category)?.value || ''
  return mapListingToSmartSuiteFields({
    draft: options.draft,
    categoryValue,
    contactFirstName: options.contactFirstName,
    contactLastName: options.contactLastName,
    email: options.email,
    boostPlan: normalizeBoostPlan(options.boostPlan),
    newsletterOptIn: options.newsletterOptIn,
    published: options.published,
    source: 'console-admin-approve',
  })
}

async function attachLegacyIdAsService(listingId: string, legacyId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('directory_managed_listings')
    .update({ legacy_id: legacyId, updated_at: new Date().toISOString() })
    .eq('id', listingId)
    .is('legacy_id', null)
  if (error) throw error
}

/**
 * On admin Approve: publish the existing SmartSuite row, or create one when legacy_id is missing.
 * Always non-throwing at the call site — log and continue so review still succeeds.
 */
export async function syncApprovedListingToSmartSuite(options: {
  listingId: string
  legacyId: string | null
  draft: ListingPayload
  contactFirstName: string
  contactLastName: string
  email: string
  boostPlan?: string | null
  newsletterOptIn?: boolean
}): Promise<{ ok: boolean; legacyId?: string; error?: string }> {
  try {
    const fields = fieldsFromListing({
      draft: options.draft,
      contactFirstName: options.contactFirstName,
      contactLastName: options.contactLastName,
      email: options.email,
      boostPlan: options.boostPlan,
      newsletterOptIn: Boolean(options.newsletterOptIn),
      published: true,
    })
    const logo = await logoFileFromImage(options.draft.image)

    if (options.legacyId) {
      const updated = await updateListingById(
        options.legacyId,
        {
          title: fields.title,
          description: fields.description,
          website: fields.website,
          specialOffer: fields.specialOffer,
          location: fields.location,
          categoryValue: fields.categoryValue,
          contactName: fields.contactName,
          notes: fields.notes,
          published: true,
        },
        { logo },
      )
      if (!updated.ok) {
        console.error('[DIRECTORY] SmartSuite publish update failed', options.listingId, options.legacyId, updated.error)
        return { ok: false, error: updated.error }
      }
      return { ok: true, legacyId: options.legacyId }
    }

    const created = await createListing(
      {
        title: fields.title,
        description: fields.description,
        website: fields.website,
        specialOffer: fields.specialOffer,
        categoryValue: fields.categoryValue,
        contactName: fields.contactName,
        email: fields.email,
        location: fields.location,
        notes: fields.notes,
        published: true,
      },
      { logo },
    )
    if (!created.ok || !created.listing?.id) {
      console.error('[DIRECTORY] SmartSuite publish create failed', options.listingId, created.error)
      return { ok: false, error: created.error || 'create_failed' }
    }
    await attachLegacyIdAsService(options.listingId, created.listing.id)
    return { ok: true, legacyId: created.listing.id }
  } catch (error) {
    console.error('[DIRECTORY] SmartSuite publish threw', options.listingId, error)
    return { ok: false, error: error instanceof Error ? error.message : 'unknown' }
  }
}
