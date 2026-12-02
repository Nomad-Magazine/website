// Import trusted SmartSuite directory contact mapping into private Supabase. Dry-run by default.
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { buildClaimRows, countClaimRowStatuses } from './directory-claim-rows.js'
import { fetchHydratedRecordsMap, fetchSingleHydratedRecord } from './smartsuite-hydrated-fetch.js'

const input = process.argv.find((arg) => arg.startsWith('--input='))?.slice(8)
const fetchFromApi = process.argv.includes('--fetch')
const apply = process.argv.includes('--apply')
const recordId = parseRecordId()

if (!input && !fetchFromApi) {
  throw new Error(
    'Usage: node scripts/import-directory-claims.mjs (--fetch | --input=/private/export.json) [--record <id>] [--apply]',
  )
}

function parseRecordId() {
  const equals = process.argv.find((arg) => arg.startsWith('--record='))
  if (equals) {
    const value = equals.slice('--record='.length)
    if (!value) throw new Error('--record requires a SmartSuite record id')
    return value
  }
  const index = process.argv.indexOf('--record')
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error('--record requires a SmartSuite record id')
  return value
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

function requireSmartSuiteEnv() {
  const apiKey = process.env.SMART_SUITE_APIKEY
  const accountId = process.env.SMART_SUITE_ACCOUNT_ID
  const tableId = process.env.SMART_SUITE_TABLE_ID_COMPANY
  if (!apiKey) throw new Error('Set SMART_SUITE_APIKEY in the environment.')
  if (!accountId) throw new Error('Set SMART_SUITE_ACCOUNT_ID in the environment.')
  if (!tableId) throw new Error('Set SMART_SUITE_TABLE_ID_COMPANY in the environment.')
  return { apiKey, accountId, tableId }
}

function requireSupabaseClient() {
  if (!process.env.SUPABASE_URL) {
    throw new Error('Missing secret or environment variable: SUPABASE_URL')
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Missing secret or environment variable: SUPABASE_SERVICE_ROLE_KEY')
  }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
}

async function loadRecords() {
  if (input) {
    const source = JSON.parse(await readFile(input, 'utf8'))
    const records = source.records || source
    if (!recordId) return records
    return records.filter((record) => String(record.id) === String(recordId))
  }

  const { apiKey, accountId, tableId } = requireSmartSuiteEnv()
  if (recordId) {
    const record = await fetchSingleHydratedRecord({
      accountId,
      apiKey,
      tableId,
      recordId,
      fetchWithRetry,
    })
    return record ? [record] : []
  }

  const hydrated = await fetchHydratedRecordsMap({
    accountId,
    apiKey,
    tableId,
    fetchWithRetry,
  })
  return [...hydrated.values()]
}

async function countExistingMappings(client, legacyIds) {
  if (!legacyIds.length) return 0
  // Chunk the lookup so a full import doesn't exceed URL length limits.
  const known = new Set()
  for (let i = 0; i < legacyIds.length; i += 200) {
    const { data: existing, error: selectError } = await client
      .from('directory_legacy_claims')
      .select('legacy_id')
      .in('legacy_id', legacyIds.slice(i, i + 200))
    if (selectError) throw new Error(`Claim import preflight failed: ${selectError.message}`)
    for (const row of existing ?? []) known.add(row.legacy_id)
  }
  return legacyIds.filter((id) => known.has(id)).length
}

function logCounts({ total, skippedUnpublished, skippedNoValidEmail, claimable, alreadyExisting, wouldInsert }) {
  console.log(`Total records: ${total}`)
  console.log(`Skipped unpublished: ${skippedUnpublished}`)
  console.log(`Skipped without a valid contact: ${skippedNoValidEmail}`)
  console.log(`Claimable: ${claimable}`)
  console.log(`Already existing in directory_legacy_claims: ${alreadyExisting}`)
  console.log(`Would newly insert: ${wouldInsert}`)
  console.log('Contact values are not logged.')
}

const logos = new Set(JSON.parse(await readFile('src/utils/directory-logo-files.json', 'utf8')))
const records = await loadRecords()
const rows = buildClaimRows(records, logos)
const counts = countClaimRowStatuses(records)
if (counts.claimable !== rows.length) {
  throw new Error('Claim row count does not match status summary')
}

const client = requireSupabaseClient()
const alreadyExisting = await countExistingMappings(
  client,
  rows.map((row) => row.legacy_id),
)
const wouldInsert = rows.length - alreadyExisting
logCounts({ ...counts, alreadyExisting, wouldInsert })

if (apply) {
  // Never overwrite a previously trusted contact with a later, potentially changed export.
  const { error } = await client
    .from('directory_legacy_claims')
    .upsert(rows, { onConflict: 'legacy_id', ignoreDuplicates: true })
  if (error) throw new Error(`Claim import failed: ${error.message}`)
  console.log('Trusted claim mapping imported; existing mappings preserved.')
} else {
  console.log('Dry run only. Re-run with --apply to upsert into directory_legacy_claims.')
}
