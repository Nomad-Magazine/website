/** Contact fields collected on add/edit listing that stay off public pages. */
export type AdminListingContact = {
  firstName: string
  lastName: string
  email: string
  newsletterOptIn: boolean
}

export function contactDisplayName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim()
}

export function adminListingContactFromRow(
  item: {
    owner_id?: string | null
    contact_first_name?: string | null
    contact_last_name?: string | null
    newsletter_opt_in?: boolean | null
  },
  emailsByOwnerId: Map<string, string>,
): AdminListingContact {
  const ownerId = String(item.owner_id || '')
  return {
    firstName: String(item.contact_first_name || '').trim(),
    lastName: String(item.contact_last_name || '').trim(),
    email: emailsByOwnerId.get(ownerId) || '',
    newsletterOptIn: Boolean(item.newsletter_opt_in),
  }
}
