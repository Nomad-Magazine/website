// Shared field list and filters for SmartSuite directory/distribution cache sync.

/** Private listing contact fields — never committed to public cache JSON. */
export const PRIVATE_CONTACT_FIELDS = [
  'sd6842e687', // contact email
  's16e7a9d78', // contact name
  'sfca9050a8', // alternate contact name
]

export const REQUIRED_FIELDS = [
  'id', 'title', 'link', 'image', 'images', 'sf4ad525dd', 'sb685ab800',
  'scea90e502', 'description_markdown', 's5576966ee', 'sb788c266b',
  'sed1a49986', 's2d652f699', 's43a4b2808', 's9744d6c51', 's9c0ff01ed',
  's4ad525dd', 'sc584fdf36', 'first_created', 'last_updated',
  'sd07d77f5e', 'styrldtq', 's5716bab58',
]

const LISTING_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function shouldKeepRecord(record, reportId) {
  if (reportId === '6857167d82358a0f5e038c3f') {
    return record.sf4ad525dd === true
  }

  if (reportId === '68614a111208586bd05d3c3a') {
    const hasTitle = !!record.title
    const hasDistributionFlag = record.s43a4b2808 === true
    const isColiving = record.sb685ab800?.label?.toLowerCase() === 'coliving'

    return hasTitle && (hasDistributionFlag || isColiving)
  }

  return true
}

export function stripPrivateContactFields(record) {
  const stripped = { ...record }
  for (const field of PRIVATE_CONTACT_FIELDS) {
    delete stripped[field]
  }
  return stripped
}

export function stripUnusedFields(record) {
  const stripped = {}
  for (const field of REQUIRED_FIELDS) {
    if (field in record) {
      stripped[field] = record[field]
    }
  }
  return stripPrivateContactFields(stripped)
}

/** Fail fast if a sync would write listing contact email/PII into committed cache. */
export function assertNoPrivateContactInRecords(records) {
  for (const record of records) {
    for (const field of PRIVATE_CONTACT_FIELDS) {
      if (!(field in record)) continue
      const value = record[field]
      if (value === undefined || value === null || value === '') continue

      if (field === 'sd6842e687') {
        const emails = Array.isArray(value) ? value : [value]
        if (emails.some((entry) => typeof entry === 'string' && LISTING_EMAIL_RE.test(entry.trim()))) {
          throw new Error(
            `Cache guardrail: record ${record.id || '(unknown)'} still contains private contact email field.`,
          )
        }
      } else if (typeof value === 'string' && value.trim()) {
        throw new Error(
          `Cache guardrail: record ${record.id || '(unknown)'} still contains private contact field ${field}.`,
        )
      }
    }
  }
}