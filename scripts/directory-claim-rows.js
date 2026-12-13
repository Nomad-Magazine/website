/** Build Supabase `directory_legacy_claims` rows from raw SmartSuite records (includes private contact field). */

/**
 * @param {Record<string, unknown>} record
 * @returns {string | undefined}
 */
function contactEmail(record) {
  const contacts = record.sd6842e687
  const email = (Array.isArray(contacts) ? contacts : [contacts]).find(
    (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  )
  return email?.trim().toLowerCase()
}

/**
 * @param {Record<string, unknown>} record
 * @returns {'unpublished' | 'no_valid_email' | 'claimable'}
 */
export function claimRowStatus(record) {
  // Unpublished listings are not offered as legacy claims.
  if (!record.sf4ad525dd) return 'unpublished'
  if (!record.id || !record.title || !contactEmail(record)) return 'no_valid_email'
  return 'claimable'
}

/**
 * @param {Array<Record<string, unknown>>} records
 * @returns {{ total: number, skippedUnpublished: number, skippedNoValidEmail: number, claimable: number }}
 */
export function countClaimRowStatuses(records) {
  let skippedUnpublished = 0
  let skippedNoValidEmail = 0
  let claimable = 0
  for (const record of records) {
    const status = claimRowStatus(record)
    if (status === 'unpublished') skippedUnpublished += 1
    else if (status === 'no_valid_email') skippedNoValidEmail += 1
    else claimable += 1
  }
  return { total: records.length, skippedUnpublished, skippedNoValidEmail, claimable }
}

/**
 * @param {Array<Record<string, unknown>>} records
 * @param {Set<string>} logos filenames like `{id}.webp`
 */
export function buildClaimRows(records, logos) {
  return records.flatMap((record) => {
    if (claimRowStatus(record) !== 'claimable') return []
    const email = contactEmail(record)
    return [
      {
        legacy_id: String(record.id),
        contact_email: email,
        published: !!record.sf4ad525dd,
        payload: {
          title: record.title,
          description: record.scea90e502 || '',
          website: record.link || record.sb788c266b?.[0] || '',
          category: record.sb685ab800?.label || 'Other',
          location: record.sed1a49986 || '',
          special_offer: record.s5576966ee || '',
          image: logos.has(`${record.id}.webp`) ? `/images/directory-logos/${record.id}.webp` : '',
        },
      },
    ]
  })
}

/**
 * Drop claim rows whose SmartSuite id is already owned in directory_managed_listings
 * (owner_id + legacy_id). Prevents re-offering submissions pushed from the add wizard.
 *
 * @param {Array<{ legacy_id: string }>} rows
 * @param {Iterable<string>} ownedLegacyIds
 */
export function excludeOwnedLegacyClaimRows(rows, ownedLegacyIds) {
  const owned = new Set([...ownedLegacyIds].map(String))
  return rows.filter((row) => !owned.has(String(row.legacy_id)))
}
