import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  REQUIRED_FIELDS,
  assertNoPrivateContactInRecords,
  shouldKeepRecord as shouldKeepDistributionRecord,
  stripUnusedFields,
} from './smartsuite-cache-fields.js'

const DISTRIBUTION_REPORT_ID = '68614a111208586bd05d3c3a'

const cachePath = path.resolve(process.cwd(), 'src/utils/nomad_cache_table_68614a111208586bd05d3c3a.json')
const cache = JSON.parse(readFileSync(cachePath, 'utf-8'))

console.log(`Original: ${cache.records.length} records`)

const filteredRecords = cache.records.filter((record) => shouldKeepDistributionRecord(record, DISTRIBUTION_REPORT_ID))
console.log(`After filter: ${filteredRecords.length} records`)

const distCount = filteredRecords.filter(r => r.s43a4b2808).length
const colivingCount = filteredRecords.filter(r => r.sb685ab800?.label?.toLowerCase() === 'coliving').length
console.log(`  → ${distCount} with distribution flag`)
console.log(`  → ${colivingCount} coliving`)

const strippedRecords = filteredRecords.map(stripUnusedFields)
assertNoPrivateContactInRecords(strippedRecords)

const output = { records: strippedRecords }
writeFileSync(cachePath, JSON.stringify(output, null, 0), 'utf-8')

const sizeMB = (JSON.stringify(output).length / 1024 / 1024).toFixed(2)
console.log(`\nNew cache size: ${sizeMB} MB`)
console.log(`Kept ${REQUIRED_FIELDS.length} fields per record`)
