// Import trusted SmartSuite directory contact mapping into private Supabase. Dry-run by default.
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { buildClaimRows } from './directory-claim-rows.js'
import { fetchHydratedRecordsMap } from './smartsuite-hydrated-fetch.js'

const input = process.argv.find((arg) => arg.startsWith('--input='))?.slice(8)
const fetchFromApi = process.argv.includes('--fetch')
const apply = process.argv.includes('--apply')

if (!input && !fetchFromApi) {
  throw new Error(
    'Usage: node scripts/import-directory-claims.mjs (--fetch | --input=/private/export.json) [--apply]',
  )
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithRetry(fn, retries = 3, delay = 500) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn()
    } catch (e) {
      if (i === retries - 1) throw e
      if (e.status === 429) {
        const retryAfter = e.headers?.get?.('retry-after')
        await sleep(retryAfter ? Number.parseInt(retryAfter, 10) * 1000 : delay * (i + 1) * 2)
      } else {
        await sleep(delay * (i + 1))
      }
    }
  }
}

async function loadRecords() {
  if (input) {
    const source = JSON.parse(await readFile(input, 'utf8'))
    return source.records || source
  }

  const apiKey = process.env.SMART_SUITE_APIKEY
  const accountId = process.env.SMART_SUITE_ACCOUNT_ID
  const tableId = process.env.SMART_SUITE_TABLE_ID_COMPANY
  if (!apiKey) throw new Error('Set SMART_SUITE_APIKEY in the environment.')
  if (!accountId) throw new Error('Set SMART_SUITE_ACCOUNT_ID in the environment.')
  if (!tableId) throw new Error('Set SMART_SUITE_TABLE_ID_COMPANY in the environment.')

  const hydrated = await fetchHydratedRecordsMap({
    accountId,
    apiKey,
    tableId,
    fetchWithRetry,
  })
  return [...hydrated.values()]
}

const logos = new Set(JSON.parse(await readFile('src/utils/directory-logo-files.json', 'utf8')))
const records = await loadRecords()
const rows = buildClaimRows(records, logos)
const skipped = records.length - rows.length

console.log(`Total records: ${records.length}`)
console.log(`Claimable: ${rows.length}`)
console.log(`Skipped without a valid contact: ${skipped}`)
console.log('Contact values are not logged.')

if (apply) {
  if (!process.env.SUPABASE_URL) {
    throw new Error('Missing secret or environment variable: SUPABASE_URL')
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Missing secret or environment variable: SUPABASE_SERVICE_ROLE_KEY')
  }

  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })

  const legacyIds = rows.map((row) => row.legacy_id)
  let alreadyExisting = 0
  if (legacyIds.length) {
    const { data: existing, error: selectError } = await client
      .from('directory_legacy_claims')
      .select('legacy_id')
      .in('legacy_id', legacyIds)
    if (selectError) throw new Error(`Claim import preflight failed: ${selectError.message}`)
    const known = new Set((existing ?? []).map((row) => row.legacy_id))
    alreadyExisting = rows.filter((row) => known.has(row.legacy_id)).length
  }

  const wouldInsert = rows.length - alreadyExisting
  console.log(`New mappings to insert: ${wouldInsert}`)
  console.log(`Already mapped (preserved): ${alreadyExisting}`)

  // Never overwrite a previously trusted contact with a later, potentially changed export.
  const { error } = await client
    .from('directory_legacy_claims')
    .upsert(rows, { onConflict: 'legacy_id', ignoreDuplicates: true })
  if (error) throw new Error(`Claim import failed: ${error.message}`)
  console.log('Trusted claim mapping imported; existing mappings preserved.')
} else {
  console.log('Dry run only. Re-run with --apply to upsert into directory_legacy_claims.')
}