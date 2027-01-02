/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings fill visible sticker slots that can fit their display title;
 * titles wider than every slot are auto-shortened to the widest footprint (prefer a `label`).
 * Organic fill seats the most constrained (wide) slots first so long names are not starved.
 * Live swaps pick a slot roughly uniformly (no back-to-back repeat), then a fitting listing
 * weighted by scarcity / how rarely it has been shown.
 */

import { needsDarkLogoBackground } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import paidFile from '../data/homepage-hero-paid.json'
import logoFiles from './directory-logo-files.json'

export const HOMEPAGE_HERO_SLOT_COUNT = 10

/**
 * Original hard-coded chip titles that sized the collage. Each slot’s max text width
 * is derived from the estimated rendered width of that title (plus a small px margin).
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

/** Desktop chip title font size (matches `.sticker-inner [data-hero-chip-title]`). */
export const HOMEPAGE_HERO_DESKTOP_TITLE_FONT_PX = 12
/** Extra text-width cushion beyond the original title’s estimated width (px at desktop size). */
export const HOMEPAGE_HERO_SLOT_WIDTH_MARGIN_PX = 4

/**
 * Approximate advance width in em for chip font-weight 600 (system UI / sans).
 * Uppercase runs wider than lowercase — char-count alone is not enough.
 */
export function homepageHeroCharWidthEm(ch: string): number {
  if (ch === ' ') return 0.28
  if ('ilI.,:;\'|!`'.includes(ch)) return 0.3
  if ('tfjJr[](){}'.includes(ch)) return 0.38
  if ('mwMW@'.includes(ch)) return 0.92
  if (ch >= 'A' && ch <= 'Z') return 0.72
  if (ch >= 'a' && ch <= 'z') return 0.55
  if (ch >= '0' && ch <= '9') return 0.6
  return 0.58
}

/** Estimated rendered title width in em (font-size independent). */
export function estimateHomepageHeroTitleWidthEm(title: string): number {
  let width = 0
  for (const ch of title) width += homepageHeroCharWidthEm(ch)
  return width
}

export function estimateHomepageHeroTitleWidthPx(
  title: string,
  fontSizePx: number = HOMEPAGE_HERO_DESKTOP_TITLE_FONT_PX,
): number {
  return estimateHomepageHeroTitleWidthEm(title) * fontSizePx
}

const SLOT_WIDTH_MARGIN_EM = HOMEPAGE_HERO_SLOT_WIDTH_MARGIN_PX / HOMEPAGE_HERO_DESKTOP_TITLE_FONT_PX

/** Per-slot max title width in em, from the original chip titles. */
export const HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM: number[] = HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES.map(
  (title) => estimateHomepageHeroTitleWidthEm(title) + SLOT_WIDTH_MARGIN_EM,
)

/** Index of the original widest chip (`Remote First Jobs`). */
export const HOMEPAGE_HERO_WIDEST_SLOT_INDEX = HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM.indexOf(
  Math.max(...HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM),
)

export const HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM =
  HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM[HOMEPAGE_HERO_WIDEST_SLOT_INDEX]

/** @deprecated Prefer width checks; kept as a coarse ceiling for docs/tests (~widest original chars). */
export const HOMEPAGE_HERO_MAX_TITLE_LENGTH = Math.max(
  ...HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES.map((title) => title.length),
)

/** Paid display titles should use `label` when wider than the widest original chip. */
export const HOMEPAGE_HERO_MAX_PAID_TITLE_LENGTH = HOMEPAGE_HERO_MAX_TITLE_LENGTH

export const HOMEPAGE_HERO_SWAP_MS = 4200
export const HOMEPAGE_HERO_SWAP_ANIM_MS = 550
export const HOMEPAGE_HERO_PAID_CHECK_MS = 60_000

/** sticker-3 is `display:none` on desktop (≥1200px). SSR assumes desktop. */
export const HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES = [0, 1, 3, 4, 5, 6, 7, 8, 9]
/**
 * Flex collage (≤1199px, including 390): all ten stickers are shown.
 * (`.collage-items .sticker { display:inline-flex !important }` overrides the old sticker-9/10 rule.)
 */
export const HOMEPAGE_HERO_MOBILE_VISIBLE_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/** Module-level: auto-shorten warnings fire once per listing id per process. */
const warnedPaidTitleShortenIds = new Set<string>()

/** Extra marks that vanish on white chips but are not in nomadDirectoryWhiteLogos yet. */
const HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES = new Set(['Planit', "LET'S GO eSIM"])

const localLogoFiles = new Set(logoFiles as string[])

export type { HomepageHeroPaidSlot }

/**
 * Slim listing shape sent to the browser for rotation.
 * `title` is always the directory/brand title; `darkLogo` is computed from that brand
 * (never from a paid display label).
 */
export type HomepageHeroListing = {
  id: string
  title: string
  image: string
  href: string
  darkLogo: boolean
}

export type HomepageHeroChip = {
  id: string
  /** Display title on the chip (paid `label` or brand title). */
  title: string
  image: string
  href: string
  paid: boolean
  /** From brand listing title / id — never from a paid display label. */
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

/** Dark-tile check for the brand/listing title (not a paid display label). */
export function homepageHeroNeedsDarkLogo(brandTitle: string): boolean {
  return needsDarkLogoBackground(brandTitle) || HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES.has(brandTitle)
}

export function homepageHeroSlotMaxTitleWidthEm(slotIndex: number): number {
  return HOMEPAGE_HERO_SLOT_MAX_TITLE_WIDTH_EM[slotIndex] ?? HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM
}

export function homepageHeroTitleFitsSlot(title: string, slotIndex: number): boolean {
  return estimateHomepageHeroTitleWidthEm(title) <= homepageHeroSlotMaxTitleWidthEm(slotIndex)
}

export function homepageHeroTitleFitsWidestSlot(title: string): boolean {
  return estimateHomepageHeroTitleWidthEm(title) <= HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM
}

/**
 * Shorten a title to fit a max width in em by keeping leading words (then a prefix).
 * Does not append an ellipsis — the chip shows only what fits.
 */
export function shortenHomepageHeroTitleToWidth(title: string, maxWidthEm: number): string {
  const trimmed = title.trim().replace(/\s+/g, ' ')
  if (!trimmed) return trimmed
  if (estimateHomepageHeroTitleWidthEm(trimmed) <= maxWidthEm) return trimmed

  const words = trimmed.split(' ')
  let out = ''
  for (const word of words) {
    const candidate = out ? `${out} ${word}` : word
    if (estimateHomepageHeroTitleWidthEm(candidate) <= maxWidthEm) out = candidate
    else break
  }
  if (out) return out

  let prefix = ''
  for (const ch of words[0] || trimmed) {
    const candidate = prefix + ch
    if (estimateHomepageHeroTitleWidthEm(candidate) <= maxWidthEm) prefix = candidate
    else break
  }
  return prefix || trimmed.slice(0, 1)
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
  const darkLogo =
    'darkLogo' in entry && typeof entry.darkLogo === 'boolean'
      ? entry.darkLogo
      : homepageHeroNeedsDarkLogo(title)
  return { id, title, image, href, darkLogo }
}

function chipFromListing(
  listing: HomepageHeroListing,
  paid: boolean,
  displayTitle: string = listing.title,
): HomepageHeroChip {
  return {
    id: listing.id,
    title: displayTitle,
    image: listing.image,
    href: listing.href,
    paid,
    // Always brand-title darkLogo from the listing — never from displayTitle/label.
    darkLogo: listing.darkLogo,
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
 * Organic pool: published directory entries with a real logo whose title fits the widest slot.
 */
export function buildHomepageHeroPool(
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>,
  options: { maxWidthEm?: number } = {},
): HomepageHeroChip[] {
  const maxWidthEm = options.maxWidthEm ?? HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM
  const seenTitles = new Set<string>()
  const pool: HomepageHeroChip[] = []
  for (const entry of entries) {
    const title = String(entry.title || '').trim()
    if (!title || estimateHomepageHeroTitleWidthEm(title) > maxWidthEm) continue
    const key = title.toLowerCase()
    if (seenTitles.has(key)) continue
    const chip = chipFromEntry(entry, false)
    if (!chip) continue
    seenTitles.add(key)
    pool.push(chip)
  }
  return pool
}

/** Slim client payload listings: logo-available entries only (brand title + darkLogo). */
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

function widestVisibleIndex(visible: number[]): number {
  let best = visible[0] ?? HOMEPAGE_HERO_WIDEST_SLOT_INDEX
  for (const index of visible) {
    if (homepageHeroSlotMaxTitleWidthEm(index) > homepageHeroSlotMaxTitleWidthEm(best)) best = index
  }
  return best
}

function darkLogoForId(
  entriesById: Map<string, Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>,
  id: string,
  fallbackTitle: string,
): boolean {
  const entry = entriesById.get(id)
  if (entry && 'darkLogo' in entry && typeof entry.darkLogo === 'boolean') return entry.darkLogo
  const brand = entry ? String(entry.title || '').trim() : fallbackTitle
  return homepageHeroNeedsDarkLogo(brand)
}

function warnPaidTitleShortened(listingId: string, original: string, shortened: string) {
  if (warnedPaidTitleShortenIds.has(listingId)) return
  warnedPaidTitleShortenIds.add(listingId)
  console.warn(
    `[homepage-hero] Paid listing ${listingId} title "${original}" exceeds the widest hero chip; using "${shortened}". Prefer a short \`label\` in homepage-hero-paid.json.`,
  )
}

/** Test helper — clears the once-per-id auto-shorten warning set. */
export function resetHomepageHeroPaidShortenWarnings() {
  warnedPaidTitleShortenIds.clear()
}

function fittingSlotCount(title: string, slots: number[]): number {
  return slots.reduce((count, slot) => count + (homepageHeroTitleFitsSlot(title, slot) ? 1 : 0), 0)
}

function pickWeightedIndex(weights: number[], random: () => number): number {
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (total <= 0 || weights.length === 0) return Math.floor(random() * Math.max(weights.length, 1))
  let cursor = random() * total
  for (let i = 0; i < weights.length; i += 1) {
    cursor -= weights[i]
    if (cursor <= 0) return i
  }
  return weights.length - 1
}

/** Ensure a display title fits a concrete slot — shorten (with one-shot warn) or return null. */
function fitPaidTitleToSlot(
  chip: HomepageHeroChip,
  slotIndex: number,
): HomepageHeroChip | null {
  if (homepageHeroTitleFitsSlot(chip.title, slotIndex)) return { ...chip, paid: true }
  const maxEm = homepageHeroSlotMaxTitleWidthEm(slotIndex)
  const shortened = shortenHomepageHeroTitleToWidth(chip.title, maxEm)
  if (!shortened || !homepageHeroTitleFitsSlot(shortened, slotIndex)) return null
  if (shortened !== chip.title) warnPaidTitleShortened(chip.id, chip.title, shortened)
  return { ...chip, title: shortened, paid: true }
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
    let displayTitle = label || listing.title
    if (!homepageHeroTitleFitsWidestSlot(displayTitle)) {
      const shortened = shortenHomepageHeroTitleToWidth(displayTitle, HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM)
      if (shortened !== displayTitle) {
        warnPaidTitleShortened(id, displayTitle, shortened)
        displayTitle = shortened
      }
    }
    seen.add(id)
    out.push(chipFromListing(listing, true, displayTitle))
  }
  return out
}

/**
 * Place paid chips into visible sticker indexes that fit their display title.
 * Organic: fill scarcest/widest empty slots first with listings that need them
 * (so short names do not randomly consume wide footprints).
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
  // Longest paid first so they claim the scarce wide seats before shorter paid.
  const paidQueue = [...options.paidChips].sort((a, b) => {
    const dw = estimateHomepageHeroTitleWidthEm(b.title) - estimateHomepageHeroTitleWidthEm(a.title)
    if (dw !== 0) return dw
    return random() - 0.5
  })
  const organicRemaining = options.organicChips.filter((chip) => !paidIdSet.has(chip.id))

  const result: Array<HomepageHeroChip | null> = Array.from({ length: slotCount }, () => null)
  const usedIds = new Set<string>()

  for (const paid of paidQueue) {
    const emptyFitting = visible.filter(
      (index) => !result[index] && homepageHeroTitleFitsSlot(paid.title, index),
    )
    let slotIndex: number | null = null
    let placed: HomepageHeroChip | null = null
    if (emptyFitting.length > 0) {
      // Bias toward wider seats so long paid titles keep scarce footprints.
      const weights = emptyFitting.map(
        (slot) => homepageHeroSlotMaxTitleWidthEm(slot) * homepageHeroSlotMaxTitleWidthEm(slot),
      )
      slotIndex = emptyFitting[pickWeightedIndex(weights, random)]
      placed = { ...paid, paid: true }
    } else {
      const emptyVisible = visible
        .filter((index) => !result[index])
        .sort((a, b) => homepageHeroSlotMaxTitleWidthEm(b) - homepageHeroSlotMaxTitleWidthEm(a))
      for (const candidateSlot of emptyVisible) {
        const fitted = fitPaidTitleToSlot(paid, candidateSlot)
        if (fitted) {
          slotIndex = candidateSlot
          placed = fitted
          break
        }
      }
      if (slotIndex === null) {
        // Evict an organic from the widest visible seat if shortening fits there.
        const widest = widestVisibleIndex(visible)
        if (result[widest] && !result[widest]?.paid) {
          const fitted = fitPaidTitleToSlot(paid, widest)
          if (fitted) {
            slotIndex = widest
            placed = fitted
          }
        }
      }
    }
    if (slotIndex === null || !placed) continue
    result[slotIndex] = placed
    usedIds.add(paid.id)
  }

  // Organic fill: widest empty seats first, reserved for listings that need them.
  // Absolute slot-fit scarcity (across all seats) so short titles cannot steal the
  // last wide seat when long titles still remain — remaining-empty counts alone
  // falsely tie shorts and longs once only the wide seat is left.
  const allSlotIndexes = Array.from({ length: slotCount }, (_, index) => index)
  while (true) {
    const emptySlots: number[] = []
    for (let index = 0; index < slotCount; index += 1) {
      if (!result[index]) emptySlots.push(index)
    }
    if (emptySlots.length === 0) break

    const unused = organicRemaining.filter((chip) => !usedIds.has(chip.id))
    if (unused.length === 0) break

    emptySlots.sort((a, b) => {
      const widthA = homepageHeroSlotMaxTitleWidthEm(a)
      const widthB = homepageHeroSlotMaxTitleWidthEm(b)
      if (widthA !== widthB) return widthB - widthA // widest first
      const fitA = unused.filter((chip) => homepageHeroTitleFitsSlot(chip.title, a)).length
      const fitB = unused.filter((chip) => homepageHeroTitleFitsSlot(chip.title, b)).length
      return fitA - fitB
    })

    let placedAny = false
    for (const slotIndex of emptySlots) {
      const candidates = unused.filter((chip) => homepageHeroTitleFitsSlot(chip.title, slotIndex))
      if (candidates.length === 0) continue
      const fitCounts = candidates.map((chip) => fittingSlotCount(chip.title, allSlotIndexes))
      const minFits = Math.min(...fitCounts)
      const needy = candidates.filter((_, i) => fitCounts[i] === minFits)
      const pick = needy[Math.floor(random() * needy.length)]
      result[slotIndex] = { ...pick, paid: false }
      usedIds.add(pick.id)
      placedAny = true
      break
    }
    if (!placedAny) break
  }

  return result.map((chip, index) => {
    if (chip) return chip
    // Fallback must fit the slot footprint (short titles only).
    const fallbackTitle = HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES[index] || 'Go'
    return {
      id: `empty-${index}`,
      title: fallbackTitle,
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
  maxWidthEm?: number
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
    maxWidthEm: options.maxWidthEm,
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
 * Slot first (roughly uniform; avoid repeating `lastSlotIndex`), then a listing that
 * fits that slot, weighted by fitting-slot scarcity and how rarely it has appeared.
 */
export function pickHomepageHeroSwap(options: {
  chips: HomepageHeroChip[]
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxWidthEm?: number
  visibleIndexes?: number[]
  /** Avoid swapping the same sticker twice in a row when alternatives exist. */
  lastSlotIndex?: number
  /** Lifetime (or session) appearance counts — rarer listings get higher weight. */
  appearanceCounts?: Record<string, number>
}): { slotIndex: number; next: HomepageHeroChip } | null {
  const random = options.random ?? Math.random
  const now = options.now ?? new Date()
  const paidSlots = options.paidSlots ?? loadHomepageHeroPaidSlots()
  const entriesById = new Map(options.entries.map((entry) => [String(entry.id), entry]))
  const activePaid = resolvePaidChips(entriesById, paidSlots, now)
  const activePaidIds = new Set(activePaid.map((chip) => chip.id))
  const shownIds = new Set(options.chips.map((chip) => chip.id))
  const visible = new Set(normalizeVisibleIndexes(options.visibleIndexes, options.chips.length))
  const appearanceCounts = options.appearanceCounts || {}

  const swappableIndexes: number[] = []
  options.chips.forEach((chip, index) => {
    if (!visible.has(index)) return
    if (chip.paid && activePaidIds.has(chip.id)) return
    swappableIndexes.push(index)
  })

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxWidthEm: options.maxWidthEm,
  }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id))

  if (swappableIndexes.length === 0) {
    const visiblePaidIndexes = options.chips
      .map((chip, index) => ({ chip, index }))
      .filter(({ chip, index }) => visible.has(index) && chip.paid && activePaidIds.has(chip.id))
      .map(({ index }) => index)
    const unpaidFromView = activePaid.filter((chip) => !shownIds.has(chip.id))
    if (unpaidFromView.length === 0 || visiblePaidIndexes.length === 0) return null
    let slotPool = visiblePaidIndexes.filter((index) => index !== options.lastSlotIndex)
    if (slotPool.length === 0) slotPool = visiblePaidIndexes
    const slotIndex = slotPool[Math.floor(random() * slotPool.length)]
    const fittingPaid = unpaidFromView.filter((chip) => homepageHeroTitleFitsSlot(chip.title, slotIndex))
    const paidCandidates = fittingPaid.length > 0 ? fittingPaid : []
    if (paidCandidates.length === 0) {
      // Shorten a paid title to the chosen slot rather than forcing a too-wide title elsewhere.
      for (const paid of shuffleInPlace([...unpaidFromView], random)) {
        const fitted = fitPaidTitleToSlot(paid, slotIndex)
        if (fitted) return { slotIndex, next: fitted }
      }
      return null
    }
    const next = paidCandidates[Math.floor(random() * paidCandidates.length)]
    return { slotIndex, next: { ...next, paid: true } }
  }

  let slotPool = swappableIndexes.filter((index) => index !== options.lastSlotIndex)
  if (slotPool.length === 0) slotPool = swappableIndexes
  // Prefer slots that still have at least one unused fitting listing.
  const slotsWithCandidates = slotPool.filter((slot) =>
    organicPool.some((chip) => homepageHeroTitleFitsSlot(chip.title, slot)),
  )
  const slotChoices = slotsWithCandidates.length > 0 ? slotsWithCandidates : slotPool
  const slotIndex = slotChoices[Math.floor(random() * slotChoices.length)]

  const candidates = organicPool.filter((chip) => homepageHeroTitleFitsSlot(chip.title, slotIndex))
  if (candidates.length === 0) return null

  const weights = candidates.map((chip) => {
    const scarcity = 1 / Math.max(fittingSlotCount(chip.title, swappableIndexes), 1)
    const rarity = 1 / (1 + (appearanceCounts[chip.id] || 0))
    return scarcity * rarity
  })
  const nextListing = candidates[pickWeightedIndex(weights, random)]
  return { slotIndex, next: { ...nextListing, paid: false } }
}

/**
 * Apply paid window changes without packing paid into hidden stickers.
 * Dark-logo tiles always follow the brand listing title from `entries`, never a paid label.
 */
export function reconcileHomepageHeroChips(options: {
  chips: HomepageHeroChip[]
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>
  paidSlots?: HomepageHeroPaidSlot[]
  now?: Date
  random?: () => number
  maxWidthEm?: number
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
      maxWidthEm: options.maxWidthEm,
    }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id)),
    random,
  )

  const takeOrganicForSlot = (slotIndex: number): HomepageHeroChip | null => {
    const found = organicPool.findIndex(
      (chip) => !shownIds.has(chip.id) && homepageHeroTitleFitsSlot(chip.title, slotIndex),
    )
    if (found < 0) return null
    const [chip] = organicPool.splice(found, 1)
    shownIds.add(chip.id)
    return { ...chip, paid: false }
  }

  let next: HomepageHeroChip[] = options.chips.slice(0, slotCount).map((chip, index) => {
    if (activePaidIds.has(chip.id)) {
      const paid = activePaid.find((row) => row.id === chip.id) || chip
      return {
        ...paid,
        paid: true,
        darkLogo: darkLogoForId(entriesById, paid.id, paid.title),
      }
    }
    if (chip.paid) {
      const replacement = takeOrganicForSlot(index)
      if (replacement) {
        shownIds.delete(chip.id)
        return replacement
      }
      return {
        ...chip,
        paid: false,
        darkLogo: darkLogoForId(entriesById, chip.id, chip.title),
      }
    }
    return {
      ...chip,
      paid: false,
      darkLogo: darkLogoForId(entriesById, chip.id, chip.title),
    }
  })

  while (next.length < slotCount) {
    const index = next.length
    const filler = takeOrganicForSlot(index)
    if (!filler) break
    next.push(filler)
  }

  for (let index = 0; index < next.length; index += 1) {
    if (visibleSet.has(index)) continue
    if (!next[index]?.paid || !activePaidIds.has(next[index].id)) continue
    const organicVisible = next.findIndex(
      (chip, i) => visibleSet.has(i) && !chip.paid && homepageHeroTitleFitsSlot(next[index].title, i),
    )
    const fallbackVisible = next.findIndex((chip, i) => visibleSet.has(i) && !chip.paid)
    const target = organicVisible >= 0 ? organicVisible : fallbackVisible
    if (target < 0) {
      const replacement = takeOrganicForSlot(index)
      if (replacement) next[index] = replacement
      else next[index] = { ...next[index], paid: false }
      continue
    }
    const hiddenPaid = next[index]
    next[index] = next[target]
    next[target] = hiddenPaid
  }

  const missingPaid = activePaid
    .filter((paid) => !next.some((chip) => chip.id === paid.id))
    .sort(
      (a, b) => estimateHomepageHeroTitleWidthEm(b.title) - estimateHomepageHeroTitleWidthEm(a.title),
    )
  for (const paid of missingPaid) {
    const fitting = next
      .map((chip, index) => ({ chip, index }))
      .filter(
        ({ chip, index }) =>
          visibleSet.has(index) && !chip.paid && homepageHeroTitleFitsSlot(paid.title, index),
      )
    let organicSlot = fitting.length > 0 ? fitting[Math.floor(random() * fitting.length)].index : -1
    let placed: HomepageHeroChip | null = null
    if (organicSlot >= 0) {
      placed = {
        ...paid,
        paid: true,
        darkLogo: darkLogoForId(entriesById, paid.id, paid.title),
      }
    } else {
      const organicVisible = next
        .map((chip, index) => ({ chip, index }))
        .filter(({ chip, index }) => visibleSet.has(index) && !chip.paid)
        .sort(
          (a, b) =>
            homepageHeroSlotMaxTitleWidthEm(b.index) - homepageHeroSlotMaxTitleWidthEm(a.index),
        )
      for (const { index } of organicVisible) {
        const fitted = fitPaidTitleToSlot(
          {
            ...paid,
            darkLogo: darkLogoForId(entriesById, paid.id, paid.title),
          },
          index,
        )
        if (fitted) {
          organicSlot = index
          placed = fitted
          break
        }
      }
    }
    if (organicSlot < 0 || !placed) continue
    next[organicSlot] = placed
  }

  return next.slice(0, slotCount)
}
