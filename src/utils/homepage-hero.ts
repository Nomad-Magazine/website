/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings are always included (placed first). Organic chips fill the rest.
 * If more paid listings are active than chip slots, the mix rotates among paid only.
 */

import { needsDarkLogoBackground } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import paidFile from '../data/homepage-hero-paid.json'
import logoFiles from './directory-logo-files.json'

export const HOMEPAGE_HERO_SLOT_COUNT = 10
/** Titles longer than this overflow mobile chips even with ellipsis; keep organic pool snug. */
export const HOMEPAGE_HERO_MAX_TITLE_LENGTH = 16
export const HOMEPAGE_HERO_SWAP_MS = 4200
export const HOMEPAGE_HERO_SWAP_ANIM_MS = 550

/** Extra marks that vanish on white chips but are not in nomadDirectoryWhiteLogos yet. */
const HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES = new Set(['Planit'])

const localLogoFiles = new Set(logoFiles as string[])

export type { HomepageHeroPaidSlot }

/** Slim listing shape sent to the browser for rotation (id/title/image/link only). */
export type HomepageHeroListing = {
  id: string
  title: string
  image: string
  href: string
}

export type HomepageHeroChip = HomepageHeroListing & {
  paid: boolean
  darkLogo: boolean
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

export function homepageHeroNeedsDarkLogo(title: string): boolean {
  return needsDarkLogoBackground(title) || HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES.has(title)
}

/** Local `/images/directory-logos/<file>` must exist in the build-time manifest; remote/override paths are kept. */
export function homepageHeroLogoAvailable(image: string): boolean {
  const trimmed = String(image || '').trim()
  if (!trimmed) return false
  if (/^https?:\/\//i.test(trimmed)) return true
  const prefix = '/images/directory-logos/'
  if (trimmed.startsWith(prefix)) {
    return localLogoFiles.has(trimmed.slice(prefix.length))
  }
  // Non-directory overrides (e.g. Madeira Remote) are trusted when present on the entry.
  return trimmed.startsWith('/')
}

export function toHomepageHeroListing(
  entry: Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing,
): HomepageHeroListing | null {
  const id = String(entry.id || '').trim()
  const title = String(entry.title || '').trim()
  const image = String(entry.image || '').trim()
  if (!id || !title || !homepageHeroLogoAvailable(image)) return null
  const href =
    'href' in entry && typeof entry.href === 'string' && entry.href
      ? entry.href
      : homepageHeroListingHref(id)
  return { id, title, image, href }
}

function chipFromListing(listing: HomepageHeroListing, paid: boolean): HomepageHeroChip {
  return {
    ...listing,
    paid,
    darkLogo: homepageHeroNeedsDarkLogo(listing.title),
  }
}

function chipFromEntry(
  entry: Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing,
  paid: boolean,
): HomepageHeroChip | null {
  const listing = toHomepageHeroListing(entry)
  return listing ? chipFromListing(listing, paid) : null
}

/**
 * Organic pool: published directory entries (caller supplies those) with a real on-disk/remote logo.
 * Dedupes by title; skips empty/missing images and overly long titles (layout stability).
 * Paid resolution bypasses the title-length filter so sold spots still show.
 */
export function buildHomepageHeroPool(
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>,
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

/** Slim client payload listings: logo-available entries only (id/title/image/link). */
export function buildHomepageHeroClientListings(
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'>>,
): HomepageHeroListing[] {
  const out: HomepageHeroListing[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const listing = toHomepageHeroListing(entry)
    if (!listing || seen.has(listing.id)) continue
    seen.add(listing.id)
    out.push(listing)
  }
  return out
}

/** Escape `<` so JSON embedded in a `<script>` tag cannot close it (same idea as serializeJsonLd). */
export function serializeHomepageHeroClientData(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

function shuffleInPlace<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function resolvePaidChips(
  entriesById: Map<string, Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>,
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
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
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

  return { chips, paidIds }
}

/**
 * Choose one chip to replace for the gentle in-page rotation.
 * Never swaps away an active paid chip when organic fillers exist.
 * When the mix is paid-only (more paid than slots), rotates among unpaid-from-view paid candidates.
 * `visibleIndexes` limits swaps to on-screen stickers (e.g. skip desktop-hidden sticker-3).
 */
export function pickHomepageHeroSwap(options: {
  chips: HomepageHeroChip[]
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxTitleLength?: number
  visibleIndexes?: number[]
}): { slotIndex: number; next: HomepageHeroChip } | null {
  const random = options.random ?? Math.random
  const now = options.now ?? new Date()
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  const activePaid = resolvePaidChips(entriesById, paidSlots, now)
  const activePaidIds = new Set(activePaid.map((chip) => chip.id))
  const shownIds = new Set(options.chips.map((chip) => chip.id))
  const visible =
    options.visibleIndexes && options.visibleIndexes.length > 0
      ? new Set(options.visibleIndexes)
      : null

  const swappableIndexes: number[] = []
  options.chips.forEach((chip, index) => {
    if (visible && !visible.has(index)) return
    if (chip.paid && activePaidIds.has(chip.id)) return
    swappableIndexes.push(index)
  })

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxTitleLength: options.maxTitleLength,
  }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id))

  if (swappableIndexes.length === 0) {
    const visiblePaidIndexes = options.chips
      .map((chip, index) => ({ chip, index }))
      .filter(({ chip, index }) => (!visible || visible.has(index)) && chip.paid && activePaidIds.has(chip.id))
      .map(({ index }) => index)
    const unpaidFromView = activePaid.filter((chip) => !shownIds.has(chip.id))
    if (unpaidFromView.length === 0 || visiblePaidIndexes.length === 0) return null
    const slotIndex = visiblePaidIndexes[Math.floor(random() * visiblePaidIndexes.length)]
    const next = unpaidFromView[Math.floor(random() * unpaidFromView.length)]
    return { slotIndex, next: chipFromListing(next, true) }
  }

  if (organicPool.length === 0) return null
  const slotIndex = swappableIndexes[Math.floor(random() * swappableIndexes.length)]
  const next = organicPool[Math.floor(random() * organicPool.length)]
  return { slotIndex, next: chipFromListing(next, false) }
}

/**
 * Apply paid window changes without a full reshuffle:
 * - expired paid chips are replaced with unused organic listings
 * - newly active paid chips take the first organic slots
 * - paid chips stay first in the returned array
 */
export function reconcileHomepageHeroChips(options: {
  chips: HomepageHeroChip[]
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxTitleLength?: number
  slotCount?: number
}): HomepageHeroChip[] {
  const slotCount = options.slotCount ?? HOMEPAGE_HERO_SLOT_COUNT
  const now = options.now ?? new Date()
  const random = options.random ?? Math.random
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  const activePaid = resolvePaidChips(entriesById, paidSlots, now)
  const activePaidIds = new Set(activePaid.map((chip) => chip.id))

  const shownIds = new Set(options.chips.slice(0, slotCount).map((chip) => chip.id))
  const organicPool = shuffleInPlace(
    buildHomepageHeroPool(options.entries, {
      maxTitleLength: options.maxTitleLength,
    }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id)),
    random,
  )
  let organicCursor = 0

  let next: HomepageHeroChip[] = options.chips.slice(0, slotCount).map((chip) => {
    if (activePaidIds.has(chip.id)) {
      const paid = activePaid.find((row) => row.id === chip.id) || chip
      return { ...paid, paid: true, darkLogo: homepageHeroNeedsDarkLogo(paid.title) }
    }
    // Expired paid (or any non-active paid flag) → replace with unused organic when possible.
    if (chip.paid) {
      const replacement = organicPool[organicCursor++]
      if (replacement) {
        shownIds.delete(chip.id)
        shownIds.add(replacement.id)
        return { ...replacement, paid: false }
      }
      return { ...chip, paid: false, darkLogo: homepageHeroNeedsDarkLogo(chip.title) }
    }
    return {
      ...chip,
      paid: false,
      darkLogo: homepageHeroNeedsDarkLogo(chip.title),
    }
  })

  while (next.length < slotCount) {
    const filler = buildHomepageHeroPool(options.entries, {
      maxTitleLength: options.maxTitleLength,
    }).find((chip) => !next.some((row) => row.id === chip.id) && !activePaidIds.has(chip.id))
    if (!filler) break
    next.push({ ...filler, paid: false })
  }

  const missingPaid = activePaid.filter((paid) => !next.some((chip) => chip.id === paid.id))
  for (const paid of missingPaid) {
    const organicSlot = next.findIndex((chip) => !chip.paid)
    if (organicSlot < 0) break
    next[organicSlot] = { ...paid, paid: true }
  }

  const paid = next.filter((chip) => chip.paid)
  const organic = next.filter((chip) => !chip.paid)
  return [...paid, ...organic].slice(0, slotCount)
}
