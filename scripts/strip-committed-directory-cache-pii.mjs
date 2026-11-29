#!/usr/bin/env node
// Remove private listing contact fields from committed nomad_cache_table_*.json files.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import {
  PRIVATE_CONTACT_FIELDS,
  assertNoPrivateContactInRecords,
  stripPrivateContactFields,
} from './smartsuite-cache-fields.js'

const utilsDir = path.resolve('src/utils')
const files = readdirSync(utilsDir).filter((name) => name.startsWith('nomad_cache_table_') && name.endsWith('.json'))

let totalCleaned = 0
for (const file of files) {
  const filePath = path.join(utilsDir, file)
  const cache = JSON.parse(readFileSync(filePath, 'utf8'))
  let cleaned = 0
  cache.records = cache.records.map((record) => {
    const hadPrivate = PRIVATE_CONTACT_FIELDS.some((field) => {
      const value = record[field]
      if (value === undefined || value === null || value === '') return false
      if (Array.isArray(value)) return value.length > 0
      return true
    })
    if (hadPrivate) cleaned++
    return stripPrivateContactFields(record)
  })
  assertNoPrivateContactInRecords(cache.records)
  writeFileSync(filePath, JSON.stringify(cache, null, 0), 'utf8')
  console.log(`${file}: stripped private contact fields from ${cleaned}/${cache.records.length} records`)
  totalCleaned += cleaned
}

console.log(`Done. ${totalCleaned} records cleaned across ${files.length} cache file(s).`)