/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings are always included (placed first). Organic chips fill the rest.
 * If more paid listings are active than chip slots, the mix rotates among paid only.
 */

import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import paidFile from '../data/homepage-hero-paid.json'

export const HOMEPAGE_HERO_SLOT_COUNT = 10
/** Keep chip text on one line without blowing past the collage sticker max-width. */
export const HOMEPAGE_HERO_MAX_TITLE_LENGTH = 22
export const HOMEPAGE_HERO_SWAP_MS = 4200

export type { HomepageHeroPaidSlot }

export type HomepageHeroChip = {
  id: string
  title: string
  image: string
  href: string
  paid: boolean
}

export type HomepageHeroSelectResult = {
  chips: HomepageHeroChip[]
  /** Ids that must stay in the mix while their paid window is active. */
  paidIds: string[]
}

function utcDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Inclusive start/end on UTC calendar dates (`YYYY-MM-DD`). */
export function isHomepageHeroPaidActive(slot: HomepageHeroPaidSlot, now: Date = new Date()): boolean {
  const listingId = String(slot.listingId || '').trim()
  const start = String(slot.start || '').trim()
  const end = String(slot.end || '').trim()
  if (!listingId || !start || !end) return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return false
  if (start > end) return false
  const today = utcDateOnly(now)
  return today >= start && today <= end
}

export function loadHomepageHeroPaidSlots(
  source: HomepageHeroPaidFile | HomepageHeroPaidSlot[] = paidFile as HomepageHeroPaidFile,
): HomepageHeroPaidSlot[] {
  if (Array.isArray(source)) return source
  return Array.isArray(source.slots) ? source.slots : []
}

export function homepageHeroListingHref(id: string): string {
  return `/nomad_directory/#listing-${id}`
}

function chipFromEntry(entry: DirectoryEntry, paid: boolean): HomepageHeroChip | null {
  const id = String(entry.id || '').trim()
  const title = String(entry.title || '').trim()
  const image = String(entry.image || '').trim()
  if (!id || !title || !image) return null
  return {
    id,
    title,
    image,
    href: homepageHeroListingHref(id),
    paid,
  }
}

/**
 * Organic pool: published directory entries (caller supplies those) with a real logo.
 * Dedupes by title; skips empty images and overly long titles (layout stability).
 * Paid resolution bypasses the title-length filter so sold spots still show.
 */
export function buildHomepageHeroPool(
  entries: DirectoryEntry[],
  options: { maxTitleLength?: number } = {},
): HomepageHeroChip[] {
  const maxTitleLength = options.maxTitleLength ?? HOMEPAGE_HERO_MAX_TITLE_LENGTH
  const seenTitles = new Set<string>()
  const pool: HomepageHeroChip[] = []
  for (const entry of entries) {
    const title = String(entry.title || '').trim()
    if (!title || title.length > maxTitleLength) continue
    const key = title.toLowerCase()
    if (seenTitles.has(key)) continue
    const chip = chipFromEntry(entry, false)
    if (!chip) continue
    seenTitles.add(key)
    pool.push(chip)
  }
  return pool
}

function shuffleInPlace<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function resolvePaidChips(
  entriesById: Map<string, DirectoryEntry>,
  paidSlots: HomepageHeroPaidSlot[],
  now: Date,
): HomepageHeroChip[] {
  const out: HomepageHeroChip[] = []
  const seen = new Set<string>()
  for (const slot of paidSlots) {
    if (!isHomepageHeroPaidActive(slot, now)) continue
    const id = String(slot.listingId || '').trim()
    if (!id || seen.has(id)) continue
    const entry = entriesById.get(id)
    if (!entry) continue
    const chip = chipFromEntry(entry, true)
    if (!chip) continue
    seen.add(id)
    out.push(chip)
  }
  return out
}

/**
 * Build the initial chip set for one page view.
 * Paid active listings are placed first (always included). Remaining slots are a random organic mix.
 * When paid count ≥ slotCount, only paid listings are used (random subset / order).
 */
export function selectHomepageHeroChips(options: {
  entries: DirectoryEntry[]
  paidSlots?: HomepageHeroPaidSlot[]
  slotCount?: number
  now?: Date
  random?: () => number
  maxTitleLength?: number
}): HomepageHeroSelectResult {
  const slotCount = options.slotCount ?? HOMEPAGE_HERO_SLOT_COUNT
  const now = options.now ?? new Date()
  const random = options.random ?? Math.random
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  const paidChips = resolvePaidChips(entriesById, paidSlots, now)
  const paidIds = paidChips.map((chip) => chip.id)
  const paidIdSet = new Set(paidIds)

  if (paidChips.length >= slotCount) {
    const picked = shuffleInPlace([...paidChips], random).slice(0, slotCount)
    return { chips: picked, paidIds: picked.map((chip) => chip.id) }
  }

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxTitleLength: options.maxTitleLength,
  }).filter((chip) => !paidIdSet.has(chip.id))

  const organicNeeded = Math.max(0, slotCount - paidChips.length)
  const organic = shuffleInPlace([...organicPool], random).slice(0, organicNeeded)
  const chips = [...paidChips, ...organic]

  // If the pool is thinner than slotCount, still return what we have (SSR keeps layout slots filled when possible).
  return { chips, paidIds }
}

/**
 * Choose one chip to replace for the gentle in-page rotation.
 * Never swaps away an active paid chip when organic fillers exist.
 * When the mix is paid-only (more paid than slots), rotates among unpaid-from-view paid candidates.
 */
export function pickHomepageHeroSwap(options: {
  chips: HomepageHeroChip[]
  entries: DirectoryEntry[]
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxTitleLength?: number
}): { slotIndex: number; next: HomepageHeroChip } | null {
  const random = options.random ?? Math.random
  const now = options.now ?? new Date()
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  const activePaid = resolvePaidChips(entriesById, paidSlots, now)
  const activePaidIds = new Set(activePaid.map((chip) => chip.id))
  const shownIds = new Set(options.chips.map((chip) => chip.id))

  // Drop expired paid from consideration for “must keep”; allow those slots to be filled organically.
  const keepPaidIndexes: number[] = []
  const swappableIndexes: number[] = []
  options.chips.forEach((chip, index) => {
    if (chip.paid && activePaidIds.has(chip.id)) keepPaidIndexes.push(index)
    else swappableIndexes.push(index)
  })

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxTitleLength: options.maxTitleLength,
  }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id))

  // Paid-only overflow: swap a shown paid chip with an active paid not currently shown.
  if (swappableIndexes.length === 0) {
    const unpaidFromView = activePaid.filter((chip) => !shownIds.has(chip.id))
    if (unpaidFromView.length === 0 || options.chips.length === 0) return null
    const slotIndex = Math.floor(random() * options.chips.length)
    const next = unpaidFromView[Math.floor(random() * unpaidFromView.length)]
    return { slotIndex, next: { ...next, paid: true } }
  }

  if (organicPool.length === 0) return null
  const slotIndex = swappableIndexes[Math.floor(random() * swappableIndexes.length)]
  const next = organicPool[Math.floor(random() * organicPool.length)]
  return { slotIndex, next: { ...next, paid: false } }
}

/** Re-apply paid flags / drop expired paid after a client-side date check. */
export function refreshHomepageHeroPaidState(
  chips: HomepageHeroChip[],
  entries: DirectoryEntry[],
  paidSlots: HomepageHeroPaidSlot[],
  now: Date = new Date(),
): HomepageHeroChip[] {
  const entriesById = new Map(entries.map((entry) => [String(entry.id), entry]))
  const activePaid = resolvePaidChips(entriesById, paidSlots, now)
  const activePaidIds = new Set(activePaid.map((chip) => chip.id))
  return chips.map((chip) => ({
    ...chip,
    paid: activePaidIds.has(chip.id),
  }))
}
