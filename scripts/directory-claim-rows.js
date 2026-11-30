/** Build Supabase `directory_legacy_claims` rows from raw SmartSuite records (includes private contact field). */

/**
 * @param {Array<Record<string, unknown>>} records
 * @param {Set<string>} logos filenames like `{id}.webp`
 */
export function buildClaimRows(records, logos) {
  return records.flatMap((record) => {
    const contacts = record.sd6842e687
    const email = (Array.isArray(contacts) ? contacts : [contacts]).find(
      (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
    )
    if (!record.id || !record.title || !email) return []
    return [
      {
        legacy_id: String(record.id),
        contact_email: email.trim().toLowerCase(),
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