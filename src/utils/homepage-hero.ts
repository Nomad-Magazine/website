/**
 * Homepage hero directory logo cloud — pool filtering, paid yearly slots, and rotation picks.
 *
 * Paid slots live in `src/data/homepage-hero-paid.json` (see `src/data/homepage-hero-paid.md`).
 * Active paid listings fill visible sticker slots that can fit their display title;
 * titles wider than every slot are auto-shortened to the widest footprint (prefer a `label`).
 * Organic titles that exceed the widest seat use the same whole-word shorten rules; the full
 * brand name stays on the link `title` / `aria-label`. White/light marks use dark tiles via
 * brand detection (`homepageHeroNeedsDarkLogo`) — they are not dropped from the pool.
 * Organic fill seats the most constrained (wide) slots first so long names are not starved.
 * Live swaps pick a slot roughly uniformly (no back-to-back repeat), then a fitting listing
 * weighted by scarcity / how rarely it has been shown.
 */

import { needsDarkLogoBackground } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import type { HomepageHeroPaidFile, HomepageHeroPaidSlot } from './homepage-hero-paid'
import type { HomepageHeroShortLabelsFile } from './homepage-hero-short-labels'
import paidFile from '../data/homepage-hero-paid.json'
import shortLabelsFile from '../data/homepage-hero-short-labels.json'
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

export const HOMEPAGE_HERO_SWAP_MS = 5500
/** Crossfade duration for one desktop chip swap (keep within 400–600ms). */
export const HOMEPAGE_HERO_SWAP_ANIM_MS = 500
export const HOMEPAGE_HERO_PAID_CHECK_MS = 60_000

/** sticker-3 is `display:none` on desktop (≥1200px). SSR assumes desktop. */
export const HOMEPAGE_HERO_DESKTOP_VISIBLE_INDEXES = [0, 1, 3, 4, 5, 6, 7, 8, 9]
/**
 * Flex collage (≤1199px, including 390): all ten stickers are shown.
 * (`.collage-items .sticker { display:inline-flex !important }` overrides the old sticker-9/10 rule.)
 */
export const HOMEPAGE_HERO_MOBILE_VISIBLE_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/** Module-level: paid title warnings fire once per listing id per process. */
const warnedPaidTitleIds = new Set<string>()

/**
 * Single-token shortenings that are too generic to stand alone as a chip label.
 * Prefer a short paid `label` (or a multi-word prefix) instead.
 */
const HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES = new Set([
  'nomad',
  'digital',
  'remote',
  'the',
  'go',
  'community',
  'coliving',
  'coworking',
  'space',
  'network',
  'find',
  'your',
  'global',
  'world',
  'travel',
  'a',
  'an',
  'and',
  'of',
  'for',
  'to',
  'in',
])

/** Trailing tokens that make a chip label read as unfinished. */
const HOMEPAGE_HERO_DANGLING_END_TOKENS = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'by',
  'for',
  'from',
  'y',
  'de',
  'der',
  'und',
  'and',
  'or',
  'to',
  'with',
  'at',
  'on',
  'be',
  'is',
  'are',
  '-',
  '&',
  '|',
  ':',
])

/** Exact lowercase stubs that are misleading as hero labels (even with 2+ tokens). */
const HOMEPAGE_HERO_GENERIC_STUB_LABELS = new Set([
  'portugal',
  'albufeira',
  'alicante nomad',
  'borderless',
  'pensiunea',
  'deutsches',
  'virtuelle',
  'falmouth',
  'pack your',
  'the better',
  'the broke',
  'the remote',
  'the storage',
  'the louise',
  'the center',
  'the nomad',
  'urgent',
  'urgent driving',
  'creative digital',
  'digital nomad',
  'digital nomads',
  'real work',
  'real work from',
  'how to be',
  'how to be a',
  'nomads in',
  'scaglia y',
  'standup tools by',
  'nomadfest (by',
  'the center for',
  'the louise by',
  'adomu - digital',
  'stape | global',
  'loft 153 -',
  'cabeço alto -',
  'chiang mai',
])

/** Trailing descriptor words that may be dropped when the leading brand token is kept. */
const HOMEPAGE_HERO_DESCRIPTOR_WORDS = new Set([
  'coworking',
  'coliving',
  'co-living',
  'community',
  'gmbh',
  'srl',
  'llc',
  'ltd',
  'inc',
  'hub',
  'camp',
  'house',
  'studio',
  'space',
  'network',
  'cowork',
  'guide',
  'association',
  'agency',
  'consulting',
  'pass',
  'summit',
  'fest',
  'parenting',
  'professionals',
  'concierge',
  'scanner',
  'escape',
  'creator',
  'strategy',
  'assistenz',
  'schweiz',
  'neighbors',
  'essentials',
  'anywhere',
  'payroll',
  'events',
  'club',
  'e.v.',
  'e.v',
])

/** Extra marks that vanish on white chips but are not in nomadDirectoryWhiteLogos yet. */
const HOMEPAGE_HERO_EXTRA_DARK_LOGO_TITLES = new Set(['Planit', "LET'S GO eSIM"])

const localLogoFiles = new Set(logoFiles as string[])
const curatedShortLabels = (shortLabelsFile as HomepageHeroShortLabelsFile).labels || {}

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
  /** Display title on the chip (paid `label`, shortened organic name, or brand title). */
  title: string
  /**
   * Full directory/brand title for `aria-label` / link `title` (never a shortened chip label).
   * Defaults to `title` when omitted in older fixtures.
   */
  brandTitle: string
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
 * Shorten a title to fit a max width in em by keeping leading whole words only.
 * Never cuts mid-word and never appends an ellipsis — returns '' when no word fits.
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
  return out
}

function normalizeHomepageHeroLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ')
}

function homepageHeroLabelTokens(label: string): string[] {
  return normalizeHomepageHeroLabel(label).split(' ').filter(Boolean)
}

function stripHomepageHeroTokenPunctuation(token: string): string {
  return token.replace(/^[(\[]+|[)\],.]+$/g, '')
}

function isHomepageHeroDanglingToken(token: string): boolean {
  const raw = token.trim()
  if (!raw) return true
  if (HOMEPAGE_HERO_DANGLING_END_TOKENS.has(raw)) return true
  const clean = stripHomepageHeroTokenPunctuation(raw).toLowerCase()
  return !clean || HOMEPAGE_HERO_DANGLING_END_TOKENS.has(clean)
}

function isHomepageHeroMeaningfulWord(token: string): boolean {
  if (isHomepageHeroDanglingToken(token)) return false
  const clean = stripHomepageHeroTokenPunctuation(token).toLowerCase()
  if (HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES.has(clean)) return false
  return true
}

function homepageHeroHasBalancedParens(label: string): boolean {
  let depth = 0
  for (const ch of label) {
    if (ch === '(') depth += 1
    if (ch === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0
}

/** True when a shown chip label ends on a stopword/separator or has unmatched "(" . */
export function homepageHeroLabelEndsWithStopwordOrSeparator(label: string): boolean {
  const trimmed = normalizeHomepageHeroLabel(label)
  if (!trimmed) return true
  if (!homepageHeroHasBalancedParens(trimmed)) return true
  if (/[-&|:]$/.test(trimmed) || /\($/.test(trimmed)) return true
  const tokens = homepageHeroLabelTokens(trimmed)
  if (tokens.length === 0) return true
  return isHomepageHeroDanglingToken(tokens[tokens.length - 1])
}

export function isHomepageHeroGenericStubLabel(label: string): boolean {
  const trimmed = normalizeHomepageHeroLabel(label)
  if (!trimmed) return true
  const lower = trimmed.toLowerCase()
  if (HOMEPAGE_HERO_GENERIC_STUB_LABELS.has(lower)) return true
  if (/^the\s+\w+$/i.test(trimmed)) return true
  if (/^digital\s+nomads?$/i.test(trimmed)) return true
  if (/^how\s+to\b/i.test(trimmed)) return true
  if (/^urgent\b/i.test(trimmed)) return true
  const tokens = homepageHeroLabelTokens(trimmed)
  if (tokens.length === 1) {
    const clean = stripHomepageHeroTokenPunctuation(tokens[0]).toLowerCase()
    if (HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES.has(clean)) return true
  }
  return false
}

function countHomepageHeroMeaningfulWords(label: string): number {
  return homepageHeroLabelTokens(label).filter((token) => isHomepageHeroMeaningfulWord(token)).length
}

function isHomepageHeroDescriptorToken(token: string): boolean {
  const clean = stripHomepageHeroTokenPunctuation(token)
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '')
  return HOMEPAGE_HERO_DESCRIPTOR_WORDS.has(clean)
}

function isHomepageHeroBrandLikeToken(token: string): boolean {
  const raw = stripHomepageHeroTokenPunctuation(token)
  if (raw.length < 4) return false
  if (isHomepageHeroGenericStubLabel(raw)) return false
  if (HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES.has(raw.toLowerCase())) return false
  // Brand codes only: digits, internal camelCase, or sustained ALL CAPS — not plain words.
  if (/\d/.test(raw)) return true
  if (/[a-z][A-Z]/.test(raw)) return true
  const letters = raw.replace(/[^A-Za-z]/g, '')
  return letters.length >= 4 && letters === letters.toUpperCase()
}

/** Paid-path helper: leading whole-word prefix and not a generic singleton. */
export function isMeaningfulHomepageHeroTitle(original: string, candidate: string): boolean {
  const source = normalizeHomepageHeroLabel(original)
  const shortened = normalizeHomepageHeroLabel(candidate)
  if (!source || !shortened) return false
  const sourceWords = source.split(' ')
  const shortWords = shortened.split(' ')
  if (shortWords.length === 0 || shortWords.length > sourceWords.length) return false
  for (let i = 0; i < shortWords.length; i += 1) {
    if (shortWords[i] !== sourceWords[i]) return false
  }
  if (shortWords.length === 1 && HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES.has(shortWords[0].toLowerCase())) {
    return false
  }
  return true
}

/** @deprecated Use `isMeaningfulHomepageHeroTitle`. */
export const isMeaningfulHomepageHeroPaidTitle = isMeaningfulHomepageHeroTitle

/**
 * Organic/curated display labels must be recognisable: no dangling ends, no generic stubs,
 * and shortened labels keep ≥2 meaningful words (or a brand-like first token over descriptors).
 * Separator heads (name before ` - ` / ` | ` / ` (` / ` by ` / `:`) may keep a single real name token.
 */
export function isHomepageHeroDisplayLabelSafe(
  label: string,
  options: {
    original?: string
    curated?: boolean
    shortened?: boolean
    separatorHead?: boolean
  } = {},
): boolean {
  const trimmed = normalizeHomepageHeroLabel(label)
  if (!trimmed) return false
  if (homepageHeroLabelEndsWithStopwordOrSeparator(trimmed)) return false
  if (!options.curated && isHomepageHeroGenericStubLabel(trimmed)) return false
  if (options.curated) return true

  const shortened = options.shortened === true ||
    (!!options.original && normalizeHomepageHeroLabel(options.original) !== trimmed)
  if (!shortened) return true

  const meaningful = countHomepageHeroMeaningfulWords(trimmed)
  if (meaningful >= 2) return true

  const shortWords = homepageHeroLabelTokens(trimmed)
  if (shortWords.length !== 1) return false
  if (options.separatorHead) {
    const token = stripHomepageHeroTokenPunctuation(shortWords[0])
    return token.length >= 3 && !HOMEPAGE_HERO_GENERIC_SINGLE_WORD_TITLES.has(token.toLowerCase())
  }
  if (!options.original) return false
  const sourceWords = homepageHeroLabelTokens(options.original)
  if (!isHomepageHeroBrandLikeToken(shortWords[0])) return false
  if (!isMeaningfulHomepageHeroTitle(options.original, trimmed)) return false
  const rest = sourceWords.slice(1)
  return rest.length > 0 && rest.every((token) => isHomepageHeroDescriptorToken(token))
}

/** Take the leading segment before a common title separator, when present. */
export function homepageHeroSeparatorHead(brandTitle: string): string | null {
  const trimmed = normalizeHomepageHeroLabel(brandTitle)
  const match = trimmed.match(/^(.*?)(?:\s+-\s+|\s+\|\s+|\s+\(|\s+by\s+|:)(.*)$/i)
  if (!match) return null
  const head = normalizeHomepageHeroLabel(match[1] || '')
  return head || null
}

export function loadHomepageHeroShortLabel(listingId: string): string | null {
  const id = String(listingId || '').trim()
  if (!id) return null
  const label = curatedShortLabels[id]
  if (!label) return null
  const trimmed = normalizeHomepageHeroLabel(String(label))
  return trimmed || null
}

/**
 * Multi-location brand family key. Distinct curated labels may still share a family;
 * auto-shortened members without a unique display collapse to one seat.
 */
export function homepageHeroBrandFamilyKey(brandTitle: string): string | null {
  const trimmed = normalizeHomepageHeroLabel(brandTitle)
  if (/^unicorn workspaces\b/i.test(trimmed)) return 'unicorn-workspaces'
  if (/^betahaus\b/i.test(trimmed)) return 'betahaus'
  if (/^dehouse\b/i.test(trimmed)) return 'dehouse'
  if (/^thedigitalnomad\b/i.test(trimmed)) return 'thedigitalnomad'
  return null
}

/**
 * Resolve a safe organic chip label for the widest seat.
 * Prefer curated short labels; otherwise separator head / leading words; skip when unclear.
 */
export function fitHomepageHeroOrganicTitle(
  brandTitle: string,
  maxWidthEm: number = HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
  options: { listingId?: string } = {},
): string | null {
  const trimmed = normalizeHomepageHeroLabel(brandTitle)
  if (!trimmed) return null

  const curated = options.listingId ? loadHomepageHeroShortLabel(options.listingId) : null
  if (curated) {
    if (
      estimateHomepageHeroTitleWidthEm(curated) <= maxWidthEm &&
      isHomepageHeroDisplayLabelSafe(curated, { original: trimmed, curated: true })
    ) {
      return curated
    }
    return null
  }

  if (
    estimateHomepageHeroTitleWidthEm(trimmed) <= maxWidthEm &&
    isHomepageHeroDisplayLabelSafe(trimmed, { original: trimmed, shortened: false })
  ) {
    return trimmed
  }

  const candidates: string[] = []
  const separatorHead = homepageHeroSeparatorHead(trimmed)
  if (separatorHead) candidates.push(separatorHead)

  const widthCut = shortenHomepageHeroTitleToWidth(trimmed, maxWidthEm)
  if (widthCut) {
    const tokens = homepageHeroLabelTokens(widthCut)
    for (let i = tokens.length; i >= 1; i -= 1) {
      candidates.push(tokens.slice(0, i).join(' '))
    }
  }

  const seen = new Set<string>()
  for (const candidate of candidates) {
    const label = normalizeHomepageHeroLabel(candidate)
    if (!label || seen.has(label.toLowerCase())) continue
    seen.add(label.toLowerCase())
    if (estimateHomepageHeroTitleWidthEm(label) > maxWidthEm) continue
    const fromSeparator = !!separatorHead && label === separatorHead
    if (
      !isHomepageHeroDisplayLabelSafe(label, {
        original: trimmed,
        shortened: label !== trimmed,
        separatorHead: fromSeparator,
      })
    ) {
      continue
    }
    // Prefer separator / prefix labels that remain a leading slice of the brand title.
    if (label !== trimmed && !isMeaningfulHomepageHeroTitle(trimmed, label) && !fromSeparator) {
      continue
    }
    if (fromSeparator && !trimmed.toLowerCase().startsWith(label.toLowerCase())) continue
    return label
  }
  return null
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
    brandTitle: listing.title,
    image: listing.image,
    href: listing.href,
    paid,
    // Always brand-title darkLogo from the listing — never from displayTitle/label.
    darkLogo: listing.darkLogo,
  }
}

/**
 * Organic pool: published directory entries with a usable logo and a safe display label.
 * Wide titles use curated short labels or conservative whole-word / separator shortening.
 * Multi-location brands without distinct labels keep a single seat; shown labels are unique.
 */
export function buildHomepageHeroPool(
  entries: Array<Pick<DirectoryEntry, 'id' | 'title' | 'image'> | HomepageHeroListing>,
  options: { maxWidthEm?: number } = {},
): HomepageHeroChip[] {
  const maxWidthEm = options.maxWidthEm ?? HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM
  const seenBrandTitles = new Set<string>()
  const seenDisplayLabels = new Set<string>()
  const seenFamilies = new Set<string>()
  const pool: HomepageHeroChip[] = []

  const tryAdd = (entry: (typeof entries)[number], preferCurated: boolean): void => {
    const brandTitle = String(entry.title || '').trim()
    if (!brandTitle) return
    const brandKey = brandTitle.toLowerCase()
    if (seenBrandTitles.has(brandKey)) return
    const listing = toHomepageHeroListing(entry)
    if (!listing) return
    const curated = loadHomepageHeroShortLabel(listing.id)
    if (preferCurated && !curated) return
    if (!preferCurated && curated) return
    const displayTitle = fitHomepageHeroOrganicTitle(brandTitle, maxWidthEm, {
      listingId: listing.id,
    })
    if (!displayTitle) return
    const displayKey = displayTitle.toLowerCase()
    if (seenDisplayLabels.has(displayKey)) return

    const family = homepageHeroBrandFamilyKey(brandTitle)
    if (family) {
      if (curated) {
        if (seenFamilies.has(`${family}::${displayKey}`)) return
        seenFamilies.add(`${family}::${displayKey}`)
      } else {
        if (seenFamilies.has(family) || seenFamilies.has(`${family}::${displayKey}`)) return
        // Block later family members from auto-shortening into a second seat.
        seenFamilies.add(family)
      }
    }

    seenBrandTitles.add(brandKey)
    seenDisplayLabels.add(displayKey)
    pool.push(chipFromListing(listing, false, displayTitle))
  }

  // Curated labels first so multi-location brands keep the intentional short names.
  for (const entry of entries) tryAdd(entry, true)
  for (const entry of entries) tryAdd(entry, false)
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

function warnPaidTitleOnce(listingId: string, message: string) {
  if (warnedPaidTitleIds.has(listingId)) return
  warnedPaidTitleIds.add(listingId)
  console.warn(message)
}

function warnPaidTitleShortened(listingId: string, original: string, shortened: string) {
  warnPaidTitleOnce(
    listingId,
    `[homepage-hero] Paid listing ${listingId} title "${original}" exceeds the target hero chip; using "${shortened}". Prefer a short \`label\` in homepage-hero-paid.json.`,
  )
}

function warnPaidTitleSkipped(listingId: string, original: string) {
  warnPaidTitleOnce(
    listingId,
    `[homepage-hero] Paid listing ${listingId} title "${original}" cannot fit a hero chip without a mid-word cut or generic label; skipping this render. Prefer a short \`label\` in homepage-hero-paid.json.`,
  )
}

/** Test helper — clears the once-per-id paid title warning set. */
export function resetHomepageHeroPaidShortenWarnings() {
  warnedPaidTitleIds.clear()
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

function fallbackChipForSlot(slotIndex: number): HomepageHeroChip {
  const fallbackTitle = HOMEPAGE_HERO_ORIGINAL_SLOT_TITLES[slotIndex] || 'Go'
  return {
    id: `empty-${slotIndex}`,
    title: fallbackTitle,
    brandTitle: fallbackTitle,
    image: '/logo.svg',
    href: '/nomad_directory/',
    paid: false,
    darkLogo: false,
  }
}

function chipBrandTitle(chip: Pick<HomepageHeroChip, 'title' | 'brandTitle'>): string {
  return String(chip.brandTitle || chip.title || '').trim() || chip.title
}

/**
 * Ensure a display title fits a concrete slot.
 * Prefers the full title; only shortens on whole-word boundaries to a meaningful name.
 * Returns null (and warns once) when nothing valid fits — caller should skip this render.
 */
function fitPaidTitleToSlot(
  chip: HomepageHeroChip,
  slotIndex: number,
): HomepageHeroChip | null {
  if (homepageHeroTitleFitsSlot(chip.title, slotIndex)) return { ...chip, paid: true }
  const maxEm = homepageHeroSlotMaxTitleWidthEm(slotIndex)
  const shortened = shortenHomepageHeroTitleToWidth(chip.title, maxEm)
  if (
    !shortened ||
    shortened === chip.title ||
    !isMeaningfulHomepageHeroPaidTitle(chip.title, shortened) ||
    !homepageHeroTitleFitsSlot(shortened, slotIndex)
  ) {
    warnPaidTitleSkipped(chip.id, chip.title)
    return null
  }
  warnPaidTitleShortened(chip.id, chip.title, shortened)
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
    // Keep the full label when it fits the widest seat; otherwise try a meaningful
    // whole-word shorten. Mid-word cuts / generic singles are skipped with a warning.
    if (!homepageHeroTitleFitsWidestSlot(displayTitle)) {
      const shortened = shortenHomepageHeroTitleToWidth(
        displayTitle,
        HOMEPAGE_HERO_WIDEST_SLOT_MAX_WIDTH_EM,
      )
      if (
        shortened &&
        shortened !== displayTitle &&
        isMeaningfulHomepageHeroPaidTitle(displayTitle, shortened) &&
        homepageHeroTitleFitsWidestSlot(shortened)
      ) {
        warnPaidTitleShortened(id, displayTitle, shortened)
        displayTitle = shortened
      } else {
        warnPaidTitleSkipped(id, displayTitle)
        continue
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

  const allSlotIndexes = Array.from({ length: slotCount }, (_, index) => index)

  // Phase 1: reserve seats for titles that only fit one seat overall (absoluteFits===1),
  // widest first. Do not also lock fit-2 seats here — that starves medium names that
  // share those seats. Short names must not consume exclusive wide footprints.
  while (true) {
    const emptySlots: number[] = []
    for (let index = 0; index < slotCount; index += 1) {
      if (!result[index]) emptySlots.push(index)
    }
    if (emptySlots.length === 0) break
    const unused = organicRemaining.filter((chip) => !usedIds.has(chip.id))
    if (unused.length === 0) break

    emptySlots.sort(
      (a, b) => homepageHeroSlotMaxTitleWidthEm(b) - homepageHeroSlotMaxTitleWidthEm(a),
    )
    let placedAny = false
    for (const slotIndex of emptySlots) {
      const exclusive = unused.filter(
        (chip) =>
          homepageHeroTitleFitsSlot(chip.title, slotIndex) &&
          fittingSlotCount(chip.title, allSlotIndexes) === 1,
      )
      if (exclusive.length === 0) continue
      const pick = exclusive[Math.floor(random() * exclusive.length)]
      result[slotIndex] = { ...pick, paid: false }
      usedIds.add(pick.id)
      placedAny = true
      break
    }
    if (!placedAny) break
  }

  // Phase 2: shuffled equal opportunity for everyone else; claim scarcest then
  // narrowest fitting empty seat so leftovers stay as wide as possible.
  const organicOrder = shuffleInPlace(
    organicRemaining.filter((chip) => !usedIds.has(chip.id)),
    random,
  )
  for (const pick of organicOrder) {
    if (usedIds.has(pick.id)) continue
    const emptySlots: number[] = []
    for (let index = 0; index < slotCount; index += 1) {
      if (!result[index]) emptySlots.push(index)
    }
    if (emptySlots.length === 0) break
    const remaining = organicOrder.filter((chip) => !usedIds.has(chip.id))
    const fittingEmpty = emptySlots.filter((slot) => homepageHeroTitleFitsSlot(pick.title, slot))
    if (fittingEmpty.length === 0) continue
    fittingEmpty.sort((a, b) => {
      const fitA = remaining.filter((chip) => homepageHeroTitleFitsSlot(chip.title, a)).length
      const fitB = remaining.filter((chip) => homepageHeroTitleFitsSlot(chip.title, b)).length
      if (fitA !== fitB) return fitA - fitB
      return homepageHeroSlotMaxTitleWidthEm(a) - homepageHeroSlotMaxTitleWidthEm(b)
    })
    result[fittingEmpty[0]] = { ...pick, paid: false }
    usedIds.add(pick.id)
  }

  return result.map((chip, index) => chip ?? fallbackChipForSlot(index))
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
 * Choose one organic chip to replace for the gentle in-page rotation.
 * Active paid chips are pinned — never swapped out. Only organic seats rotate.
 * Slot first (roughly uniform; avoid repeating `lastSlotIndex`), then the
 * least-shown listing that fits that slot (mild bias to seats hosting neediest listings).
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

  // Paid seats stay put for the whole active window — rotation is organic-only.
  const swappableIndexes: number[] = []
  options.chips.forEach((chip, index) => {
    if (!visible.has(index)) return
    if (chip.paid || activePaidIds.has(chip.id)) return
    swappableIndexes.push(index)
  })

  const organicPool = buildHomepageHeroPool(options.entries, {
    maxWidthEm: options.maxWidthEm,
  }).filter((chip) => !shownIds.has(chip.id) && !activePaidIds.has(chip.id))

  if (swappableIndexes.length === 0) return null

  let slotPool = swappableIndexes.filter((index) => index !== options.lastSlotIndex)
  if (slotPool.length === 0) slotPool = swappableIndexes
  // Prefer slots that still have at least one unused fitting listing.
  const slotsWithCandidates = slotPool.filter((slot) =>
    organicPool.some((chip) => homepageHeroTitleFitsSlot(chip.title, slot)),
  )
  const slotChoices = slotsWithCandidates.length > 0 ? slotsWithCandidates : slotPool
  if (slotChoices.length === 0) return null

  // Mild seat bias toward hosts of globally least-shown listings, then pick the
  // least-shown fitting listing for that seat (even length exposure without
  // collapsing onto a single wide slot).
  const placeable = organicPool.filter((chip) =>
    slotChoices.some((slot) => homepageHeroTitleFitsSlot(chip.title, slot)),
  )
  if (placeable.length === 0) return null
  const globalMin = Math.min(...placeable.map((chip) => appearanceCounts[chip.id] || 0))
  const neediest = placeable.filter((chip) => (appearanceCounts[chip.id] || 0) === globalMin)
  const slotWeights = slotChoices.map((slot) =>
    neediest.some((chip) => homepageHeroTitleFitsSlot(chip.title, slot)) ? 3 : 1,
  )
  const slotIndex = slotChoices[pickWeightedIndex(slotWeights, random)]

  const candidates = organicPool.filter((chip) => homepageHeroTitleFitsSlot(chip.title, slotIndex))
  if (candidates.length === 0) return null
  const minShown = Math.min(...candidates.map((chip) => appearanceCounts[chip.id] || 0))
  const leastShown = candidates.filter((chip) => (appearanceCounts[chip.id] || 0) === minShown)
  const nextListing = leastShown[Math.floor(random() * leastShown.length)]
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
      const brandTitle = chipBrandTitle(paid)
      const darkLogo = darkLogoForId(entriesById, paid.id, brandTitle)
      // Never restore a full paid title into a seat that cannot hold it — keep the
      // server/DOM slot-fitted title when it is still a meaningful prefix, else fit/skip.
      if (homepageHeroTitleFitsSlot(paid.title, index)) {
        return { ...paid, brandTitle, paid: true, darkLogo }
      }
      if (
        chip.id === paid.id &&
        homepageHeroTitleFitsSlot(chip.title, index) &&
        isMeaningfulHomepageHeroTitle(paid.title, chip.title)
      ) {
        return { ...paid, title: chip.title, brandTitle, paid: true, darkLogo }
      }
      const fitted = fitPaidTitleToSlot({ ...paid, brandTitle, darkLogo }, index)
      if (fitted) return fitted
      shownIds.delete(chip.id)
      return takeOrganicForSlot(index) || fallbackChipForSlot(index)
    }
    if (chip.paid) {
      shownIds.delete(chip.id)
      return takeOrganicForSlot(index) || fallbackChipForSlot(index)
    }
    if (!homepageHeroTitleFitsSlot(chip.title, index)) {
      shownIds.delete(chip.id)
      return takeOrganicForSlot(index) || fallbackChipForSlot(index)
    }
    const brandTitle = chipBrandTitle(chip)
    return {
      ...chip,
      brandTitle,
      paid: false,
      darkLogo: darkLogoForId(entriesById, chip.id, brandTitle),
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
    const hiddenPaid = next[index]
    // Only move into a visible organic seat that can actually hold this title.
    const fittingTarget = next.findIndex(
      (chip, i) =>
        visibleSet.has(i) && !chip.paid && homepageHeroTitleFitsSlot(hiddenPaid.title, i),
    )
    if (fittingTarget >= 0) {
      next[index] = next[fittingTarget]
      next[fittingTarget] = hiddenPaid
      continue
    }
    const organicVisible = next
      .map((chip, i) => ({ chip, index: i }))
      .filter(({ chip, index: slot }) => visibleSet.has(slot) && !chip.paid)
      .sort(
        (a, b) =>
          homepageHeroSlotMaxTitleWidthEm(b.index) - homepageHeroSlotMaxTitleWidthEm(a.index),
      )
    let moved = false
    for (const { index: target } of organicVisible) {
      const fitted = fitPaidTitleToSlot(hiddenPaid, target)
      if (!fitted) continue
      next[index] = next[target]
      next[target] = fitted
      moved = true
      break
    }
    if (moved) continue
    shownIds.delete(hiddenPaid.id)
    next[index] = takeOrganicForSlot(index) || fallbackChipForSlot(index)
  }

  const missingPaid = activePaid
    .filter((paid) => !next.some((chip) => chip.id === paid.id && chip.paid))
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
      const brandTitle = chipBrandTitle(paid)
      placed = {
        ...paid,
        brandTitle,
        paid: true,
        darkLogo: darkLogoForId(entriesById, paid.id, brandTitle),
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
        const brandTitle = chipBrandTitle(paid)
        const fitted = fitPaidTitleToSlot(
          {
            ...paid,
            brandTitle,
            darkLogo: darkLogoForId(entriesById, paid.id, brandTitle),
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
