/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings are always included in visible sticker slots first.
 * If more paid listings are active than visible slots, the mix rotates among paid only in those slots.
 */

import { needsDarkLogoBackground } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import paidFile from '../data/homepage-hero-paid.json'
import logoFiles from './directory-logo-files.json'

export const HOMEPAGE_HERO_SLOT_COUNT = 10
/** Organic titles that fit content-sized chips under max-width without ellipsis. */
export const HOMEPAGE_HERO_MAX_TITLE_LENGTH = 15
/** Paid yearly spots may use longer names; CSS max-width is sized to fit ~24 chars. */
export const HOMEPAGE_HERO_MAX_PAID_TITLE_LENGTH = 24
export const HOMEPAGE_HERO_SWAP_MS = 4200
export const HOMEPAGE_HERO_SWAP_ANIM_MS = 550
export const HOMEPAGE_HERO_PAID_CHECK_MS = 60_000

/** sticker-3 is `display:none` on desktop (≥1200px). SSR assumes desktop. */
export const HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES = [0, 1, 3, 4, 5, 6, 7, 8, 9]
/** sticker-9/10 are hidden on small mobile. */
export const HOMEPAGE_HERO_MOBILE_VISIBLE_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7]

/** Extra marks that vanish on white chips but are not in nomadDirectoryWhiteLogos yet. */
const HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES = new Set(['Planit', "LET'S GO eSIM"])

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
  if (!listing) return null
  if (paid && listing.title.length > HOMEPAGE_HERO_MAX_PAID_TITLE_LENGTH) return null
  return chipFromListing(listing, paid)
}

/**
 * Organic pool: published directory entries with a real logo and a title that fits without ellipsis.
 * Paid resolution bypasses the organic title-length filter (up to {@link HOMEPAGE_HERO_MAX_PAID_TITLE_LENGTH}).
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

function normalizeVisibleIndexes(visibleIndexes: number[] | undefined, slotCount: number): number[] {
  const source =
    visibleIndexes && visibleIndexes.length > 0 ? visibleIndexes : HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES
  return [...new Set(source.filter((index) => index >= 0 && index < slotCount))].sort((a, b) => a - b)
}

/**
 * Place paid chips only into visible sticker indexes; fill everything else from organic.
 * Does not pack paid into array prefix (that would hide a paid chip in desktop sticker-3).
 */
export function assignHomepageHeroSlots(options: {
  paidChips: HomepageHeroChip[]
  organicChips: HomepageHeroChip[]
  slotCount?: number
  visibleIndexes?: number[]
  random?: () => number
}): HomepageHeroChip[] {
  const slotCount = options.slotCount ?? HOMEPAGE_HERO_SLOT_COUNT
  const random = options.random ?? Math.random
  const visible = normalizeVisibleIndexes(options.visibleIndexes, slotCount)
  const paidIdSet = new Set(options.paidChips.map((chip) => chip.id))
  const paidQueue = shuffleInPlace([...options.paidChips], random)
  const organicQueue = shuffleInPlace(
    options.organicChips.filter((chip) => !paidIdSet.has(chip.id)),
    random,
  )

  const result: Array<HomepageHeroChip | null> = Array.from({ length: slotCount }, () => null)
  let paidCursor = 0
  for (const index of visible) {
    if (paidCursor >= paidQueue.length) break
    result[index] = { ...paidQueue[paidCursor++], paid: true }
  }

  let organicCursor = 0
  for (let index = 0; index < slotCount; index += 1) {
    if (result[index]) continue
    const next = organicQueue[organicCursor++]
    if (next) result[index] = { ...next, paid: false }
  }

  // If organic pool was thin, fill remaining holes with leftover paid only in visible slots,
  // otherwise duplicate nothing — caller should ensure pool size.
  for (let index = 0; index < slotCount; index += 1) {
    if (result[index]) continue
    if (visible.includes(index) && paidCursor < paidQueue.length) {
      result[index] = { ...paidQueue[paidCursor++], paid: true }
      continue
    }
    const fallback = organicQueue[organicCursor++] || paidQueue[paidCursor++]
    if (fallback) {
      result[index] = {
        ...fallback,
        paid: paidIdSet.has(fallback.id) && visible.includes(index),
      }
    }
  }

  return result.map((chip, index) => {
    if (chip) return chip
    // Last-resort placeholder should not happen with a healthy pool.
    return {
      id: `empty-${index}`,
      title: 'Nomad',
      image: '/logo.svg',
      href: '/nomad_directory/',
      paid: false,
      darkLogo: false,
    }
  })
}

/**
 * Build the initial chip set for one page view.
 * Active paid listings fill visible sticker slots first (never desktop-hidden sticker-3 by default).
 */
export function selectHomepageHeroChips(options: {
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  slotCount?: number
  now?: Date
  random?: () => number
  maxTitleLength?: number
  visibleIndexes?: number[]
}): HomepageHeroSelectResult {
  const slotCount = options.slotCount ?? HOMEPAGE_HERO_SLOT_COUNT
  const now = options.now ?? new Date()
  const random = options.random ?? Math.random
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const visible = normalizeVisibleIndexes(options.visibleIndexes, slotCount)
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  let paidChips = resolvePaidChips(entriesById, paidSlots, now)
  const paidIdSet = new Set(paidChips.map((chip) => chip.id))

  // Paid-only mode when enough paid to fill every visible sticker.
  if (paidChips.length >= visible.length) {
    paidChips = shuffleInPlace([...paidChips], random).slice(0, visible.length)
  }

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxTitleLength: options.maxTitleLength,
  }).filter((chip) => !paidIdSet.has(chip.id))

  const chips = assignHomepageHeroSlots({
    paidChips,
    organicChips: organicPool,
    slotCount,
    visibleIndexes: visible,
    random,
  })

  return {
    chips,
    paidIds: chips.filter((chip) => chip.paid).map((chip) => chip.id),
  }
}

/**
 * Choose one chip to replace for the gentle in-page rotation.
 * Never swaps away an active paid chip; never targets a hidden sticker.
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
  const visible = new Set(normalizeVisibleIndexes(options.visibleIndexes, options.chips.length))

  const swappableIndexes: number[] = []
  options.chips.forEach((chip, index) => {
    if (!visible.has(index)) return
    if (chip.paid && activePaidIds.has(chip.id)) return
    swappableIndexes.push(index)
  })

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxTitleLength: options.maxTitleLength,
  }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id))

  if (swappableIndexes.length === 0) {
    const visiblePaidIndexes = options.chips
      .map((chip, index) => ({ chip, index }))
      .filter(({ chip, index }) => visible.has(index) && chip.paid && activePaidIds.has(chip.id))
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
 * Apply paid window changes without packing paid into hidden stickers:
 * - expired paid chips become organic
 * - newly active paid take visible organic slots
 * - any paid sitting in a hidden slot is swapped into a visible organic slot
 */
export function reconcileHomepageHeroChips(options: {
  chips: HomepageHeroChip[]
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxTitleLength?: number
  slotCount?: number
  visibleIndexes?: number[]
}): HomepageHeroChip[] {
  const slotCount = options.slotCount ?? HOMEPAGE_HERO_SLOT_COUNT
  const now = options.now ?? new Date()
  const random = options.random ?? Math.random
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const visible = normalizeVisibleIndexes(options.visibleIndexes, slotCount)
  const visibleSet = new Set(visible)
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

  // Move paid chips out of hidden stickers into visible organic slots.
  for (let index = 0; index < next.length; index += 1) {
    if (visibleSet.has(index)) continue
    if (!next[index]?.paid || !activePaidIds.has(next[index].id)) continue
    const organicVisible = next.findIndex((chip, i) => visibleSet.has(i) && !chip.paid)
    if (organicVisible < 0) {
      // No visible organic seat — demote to organic placeholder rather than keep paid hidden.
      const replacement = organicPool[organicCursor++]
      if (replacement) next[index] = { ...replacement, paid: false }
      else next[index] = { ...next[index], paid: false }
      continue
    }
    const hiddenPaid = next[index]
    next[index] = next[organicVisible]
    next[organicVisible] = hiddenPaid
  }

  const missingPaid = activePaid.filter((paid) => !next.some((chip) => chip.id === paid.id))
  for (const paid of missingPaid) {
    const organicSlot = next.findIndex((chip, index) => visibleSet.has(index) && !chip.paid)
    if (organicSlot < 0) break
    next[organicSlot] = { ...paid, paid: true }
  }

  return next.slice(0, slotCount)
}
