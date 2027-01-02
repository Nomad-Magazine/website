/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings fill visible sticker slots that can fit their display title;
 * if none fit, they take the widest visible slot.
 * If more paid listings are active than visible slots, the mix rotates among paid only in those slots.
 */

import { needsDarkLogoBackground } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import paidFile from '../data/homepage-hero-paid.json'
import logoFiles from './directory-logo-files.json'

export const HOMEPAGE_HERO_SLOT_COUNT = 10

/**
 * Original hard-coded chip titles that sized the collage. Each slot only accepts
 * titles up to `original.length + HOMEPAGE_HERO_SLOT_TITLE_MARGIN` so content-sized
 * chips stay within the original footprint (no layout drift / overlap).
 */
export const HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES = [
  'Zenvify',
  'Mubboo Flights',
  'eSIM Grab',
  'Farhaven',
  'Remote First Jobs',
  'Reemotee',
  'Kilobat',
  'Brijjo',
  'Nomadr',
  'Nomad Fly',
] as const

/** Small character cushion beyond the original title that lived in each slot. */
export const HOMEPAGE_HERO_SLOT_TITLE_MARGIN = 2

export const HOMEPAGE_HERO_SLOT_MAX_TITLE_LENGTHS: number[] = HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES.map(
  (title) => title.length + HOMEPAGE_HERO_SLOT_TITLE_MARGIN,
)

/** Index of the original widest chip (`Remote First Jobs`). */
export const HOMEPAGE_HERO_WIDEST_SLOT_INDEX = HOMEPAGE_HERO_SLOT_MAX_TITLE_LENGTHS.indexOf(
  Math.max(...HOMEPAGE_HERO_SLOT_MAX_TITLE_LENGTHS),
)

/** Global organic pool ceiling = widest slot footprint. */
export const HOMEPAGE_HERO_MAX_TITLE_LENGTH = Math.max(...HOMEPAGE_HERO_SLOT_MAX_TITLE_LENGTHS)

/**
 * Paid display titles should use `label` when the listing name exceeds this
 * (widest slot max). Longer names may still be forced into the widest slot.
 */
export const HOMEPAGE_HERO_MAX_PAID_TITLE_LENGTH = HOMEPAGE_HERO_MAX_TITLE_LENGTH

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

export function homepageHeroSlotMaxTitleLength(slotIndex: number): number {
  return HOMEPAGE_HERO_SLOT_MAX_TITLE_LENGTHS[slotIndex] ?? HOMEPAGE_HERO_MAX_TITLE_LENGTH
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
  return chipFromListing(listing, paid)
}

/**
 * Organic pool: published directory entries with a real logo and a title that can fit
 * at least one original slot footprint.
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

function normalizeVisibleIndexes(visibleIndexes: number[] | undefined, slotCount: number): number[] {
  const source =
    visibleIndexes && visibleIndexes.length > 0 ? visibleIndexes : HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES
  return [...new Set(source.filter((index) => index >= 0 && index < slotCount))].sort((a, b) => a - b)
}

function titleFitsSlot(title: string, slotIndex: number): boolean {
  return title.length <= homepageHeroSlotMaxTitleLength(slotIndex)
}

function widestVisibleIndex(visible: number[]): number {
  let best = visible[0] ?? HOMEPAGE_HERO_WIDEST_SLOT_INDEX
  for (const index of visible) {
    if (homepageHeroSlotMaxTitleLength(index) > homepageHeroSlotMaxTitleLength(best)) best = index
  }
  return best
}

function takeOrganicForSlot(
  queue: HomepageHeroChip[],
  slotIndex: number,
  usedIds: Set<string>,
): HomepageHeroChip | null {
  const max = homepageHeroSlotMaxTitleLength(slotIndex)
  const foundIndex = queue.findIndex((chip) => !usedIds.has(chip.id) && chip.title.length <= max)
  if (foundIndex < 0) return null
  const [chip] = queue.splice(foundIndex, 1)
  return chip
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
    const listing = toHomepageHeroListing(entry)
    if (!listing) continue
    const label = String(slot.label || '').trim()
    const displayTitle = label || listing.title
    const brandTitle = listing.title
    seen.add(id)
    out.push({
      ...listing,
      title: displayTitle,
      paid: true,
      darkLogo: homepageHeroNeedsDarkLogo(brandTitle) || homepageHeroNeedsDarkLogo(displayTitle),
    })
  }
  return out
}

/**
 * Place paid chips only into visible sticker indexes that fit their display title.
 * Titles that fit no slot still take the widest visible slot (see paid.md).
 * Organic chips are chosen per-slot against that slot's original footprint.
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
  const usedIds = new Set<string>()

  for (const paid of paidQueue) {
    const emptyFitting = visible.filter((index) => !result[index] && titleFitsSlot(paid.title, index))
    let slotIndex: number | null = null
    if (emptyFitting.length > 0) {
      slotIndex = emptyFitting[Math.floor(random() * emptyFitting.length)]
    } else {
      // No empty fitting seat — claim widest visible (evict organic later if needed).
      const widest = widestVisibleIndex(visible)
      if (!result[widest] || !result[widest]?.paid) {
        slotIndex = widest
      } else {
        const emptyVisible = visible.filter((index) => !result[index])
        if (emptyVisible.length === 0) continue
        emptyVisible.sort(
          (a, b) => homepageHeroSlotMaxTitleLength(b) - homepageHeroSlotMaxTitleLength(a),
        )
        slotIndex = emptyVisible[0]
      }
    }
    if (slotIndex === null) continue
    result[slotIndex] = { ...paid, paid: true }
    usedIds.add(paid.id)
  }

  for (let index = 0; index < slotCount; index += 1) {
    if (result[index]) continue
    const next = takeOrganicForSlot(organicQueue, index, usedIds)
    if (next) {
      result[index] = { ...next, paid: false }
      usedIds.add(next.id)
    }
  }

  return result.map((chip, index) => {
    if (chip) return chip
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
 * Active paid listings fill visible sticker slots that fit (never desktop-hidden sticker-3 by default).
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
 * Never swaps away an active paid chip; never targets a hidden sticker;
 * next title must fit the target slot's original footprint.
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
    const fitting = unpaidFromView.filter((chip) => titleFitsSlot(chip.title, slotIndex))
    const candidates = fitting.length > 0 ? fitting : unpaidFromView
    const next = candidates[Math.floor(random() * candidates.length)]
    return { slotIndex, next: { ...next, paid: true } }
  }

  shuffleInPlace(swappableIndexes, random)
  for (const slotIndex of swappableIndexes) {
    const fitting = organicPool.filter((chip) => titleFitsSlot(chip.title, slotIndex))
    if (fitting.length === 0) continue
    const next = fitting[Math.floor(random() * fitting.length)]
    return { slotIndex, next: chipFromListing(next, false) }
  }
  return null
}

/**
 * Apply paid window changes without packing paid into hidden stickers:
 * - expired paid chips become organic (slot-fitting)
 * - newly active paid take visible organic slots that fit (else widest)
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

  const nextOrganic = (slotIndex: number): HomepageHeroChip | null => {
    const max = homepageHeroSlotMaxTitleLength(slotIndex)
    while (organicCursor < organicPool.length) {
      const candidate = organicPool[organicCursor++]
      if (candidate.title.length <= max) return { ...candidate, paid: false }
    }
    return null
  }

  let next: HomepageHeroChip[] = options.chips.slice(0, slotCount).map((chip, index) => {
    if (activePaidIds.has(chip.id)) {
      const paid = activePaid.find((row) => row.id === chip.id) || chip
      return { ...paid, paid: true, darkLogo: homepageHeroNeedsDarkLogo(paid.title) }
    }
    if (chip.paid) {
      const replacement = nextOrganic(index)
      if (replacement) {
        shownIds.delete(chip.id)
        shownIds.add(replacement.id)
        return replacement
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
    const index = next.length
    const filler = nextOrganic(index)
    if (!filler) break
    next.push(filler)
  }

  // Move paid chips out of hidden stickers into visible organic slots.
  for (let index = 0; index < next.length; index += 1) {
    if (visibleSet.has(index)) continue
    if (!next[index]?.paid || !activePaidIds.has(next[index].id)) continue
    const organicVisible = next.findIndex(
      (chip, i) => visibleSet.has(i) && !chip.paid && titleFitsSlot(next[index].title, i),
    )
    const fallbackVisible = next.findIndex((chip, i) => visibleSet.has(i) && !chip.paid)
    const target = organicVisible >= 0 ? organicVisible : fallbackVisible
    if (target < 0) {
      const replacement = nextOrganic(index)
      if (replacement) next[index] = replacement
      else next[index] = { ...next[index], paid: false }
      continue
    }
    const hiddenPaid = next[index]
    next[index] = next[target]
    next[target] = hiddenPaid
  }

  const missingPaid = activePaid.filter((paid) => !next.some((chip) => chip.id === paid.id))
  for (const paid of missingPaid) {
    const fitting = next
      .map((chip, index) => ({ chip, index }))
      .filter(({ chip, index }) => visibleSet.has(index) && !chip.paid && titleFitsSlot(paid.title, index))
    let organicSlot = fitting.length > 0 ? fitting[Math.floor(random() * fitting.length)].index : -1
    if (organicSlot < 0) {
      const widest = widestVisibleIndex(visible)
      if (visibleSet.has(widest) && !next[widest]?.paid) organicSlot = widest
      else {
        organicSlot = next.findIndex((chip, index) => visibleSet.has(index) && !chip.paid)
      }
    }
    if (organicSlot < 0) break
    next[organicSlot] = { ...paid, paid: true }
  }

  return next.slice(0, slotCount)
}
