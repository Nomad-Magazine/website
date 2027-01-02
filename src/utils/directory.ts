import { readPublicDirectory, directoryImageUrl } from './directory-public'
import type { ListingPayload } from './directory-workspace'
import { excludeHiddenDirectoryRecords } from './directory-listing-visibility'
import { fetchReportRecords } from './smartsuite'
import { directoryLogoUrlOverrides } from '../const/nomadDirectoryWhiteLogos'
import { extractCountry } from './directory-routes.mjs'
import { directoryEntryPublishAt } from './directory-verified-offer'

import logoFiles from './directory-logo-files.json'

export { directoryEntryPublishAt } from './directory-verified-offer'

const localLogos = new Set(logoFiles)

/** Public ids (legacy_id or managed uuid) for owner-hidden listings. Empty on RPC failure. */
export async function getOwnerHiddenListingIds(): Promise<Set<string>> {
  try {
    const rows = await readPublicDirectory<{ listing_id: string }>('directory_owner_hidden_listing_ids')
    return new Set(rows.map((row) => String(row.listing_id || '')).filter(Boolean))
  } catch (error) {
    console.error('[DIRECTORY] owner-hidden ids unavailable', error)
    return new Set()
  }
}

export interface DirectoryEntry {
  id: string
  title: string
  category: string
  description: string
  offer: string
  website: string
  image: string
  /** Owner-uploaded website screenshot URL when present (resolved public URL). */
  screenshot?: string
  location: string
  country: string
  /** First-added / first-published ISO time for default sort (not edit-approval time). */
  publishedAt?: string | null
}

function websiteUrl(value: string): string {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

export async function getPublishedDirectoryRecords() {
  const [{ records }, published, hiddenIds] = await Promise.all([
    fetchReportRecords('6857167d82358a0f5e038c3f'),
    readPublicDirectory<{
      id: string
      payload: ListingPayload
      published_at?: string | null
      created_at?: string | null
      first_published_at?: string | null
    }>('directory_public_listings'),
    getOwnerHiddenListingIds(),
  ])
  const merged: Array<Record<string, any>> = records.map((record) => ({
    ...record,
    image: directoryLogoUrlOverrides[record.title] || (localLogos.has(`${record.id}.webp`) ? `/images/directory-logos/${record.id}.webp` : ''),
  }))
  for (const row of published) {
    const { id, payload } = row
    const index = merged.findIndex((item) => item.id === id)
    const existing = index >= 0 ? merged[index] : null
    const record = {
      ...(existing || {}),
      id,
      title: payload.title,
      sf4ad525dd: true,
      scea90e502: payload.description,
      sb685ab800: { label: payload.category },
      link: payload.website,
      s5576966ee: payload.special_offer,
      sed1a49986: payload.location,
      // Owners who never uploaded a logo keep the listing's existing logo instead of a letter.
      image:
        directoryImageUrl(payload.image || '') ||
        directoryLogoUrlOverrides[payload.title] ||
        (localLogos.has(`${id}.webp`) ? `/images/directory-logos/${id}.webp` : ''),
      // Only owner uploads in our own storage are shown; anything else falls back to auto capture / logo.
      screenshot: String(payload.screenshot || '').trim().startsWith('storage://')
        ? directoryImageUrl(String(payload.screenshot).trim())
        : '',
      managedImage: true,
      // Keep published_at on the record for other uses, but sort uses first_published_at / first_created / created_at.
      published_at: row.published_at ?? null,
      created_at: row.created_at ?? existing?.created_at ?? null,
      first_published_at: row.first_published_at ?? existing?.first_published_at ?? null,
    }
    if (index >= 0) merged[index] = record
    else merged.unshift(record)
  }
  // Homepage, directory, and category pages are SSR (prerender=false); this drops hidden rows immediately.
  return excludeHiddenDirectoryRecords(merged, hiddenIds)
}

export async function getDirectoryEntries(includeManaged = false): Promise<DirectoryEntry[]> {
  if (includeManaged) return getDirectoryEntriesFromRecords(await getPublishedDirectoryRecords())
  const [{ records }, hiddenIds] = await Promise.all([
    fetchReportRecords('6857167d82358a0f5e038c3f'),
    getOwnerHiddenListingIds(),
  ])
  return getDirectoryEntriesFromRecords(excludeHiddenDirectoryRecords(records, hiddenIds))
}
export function getDirectoryEntriesFromRecords(records: any[]): DirectoryEntry[] {
  return records
    .filter((record) => record.sf4ad525dd && record.title)
    .map((record) => {
      const localLogo = `/images/directory-logos/${record.id}.webp`
      const location = String(record.sed1a49986 || '')
      const ownerScreenshot = String(record.screenshot || '').trim()
      return {
        id: String(record.id),
        title: String(record.title),
        category: String(record.sb685ab800?.label || 'Other'),
        description: String(record.scea90e502 || ''),
        offer: String(record.s5576966ee || ''),
        website: websiteUrl(record.link || record.sb788c266b?.[0] || ''),
        image: record.managedImage ? record.image : directoryLogoUrlOverrides[record.title] || (localLogos.has(`${record.id}.webp`) ? localLogo : ''),
        ...(ownerScreenshot ? { screenshot: ownerScreenshot } : {}),
        location,
        country: extractCountry(location),
        publishedAt: directoryEntryPublishAt(record),
      }
    })
}

export function getDirectoryCategories(entries: DirectoryEntry[]) {
  const counts = new Map<string, number>()
  for (const entry of entries) counts.set(entry.category, (counts.get(entry.category) || 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])
}

export function directoryCategoryUrl(category: string): string {
  const slug = category
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `/nomad_directory/${slug}/`
}
