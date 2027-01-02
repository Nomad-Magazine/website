import { COUNTRY_TO_CONTINENT } from './directory-routes.mjs'
import { directoryLogoBoxClassFor, directoryLogoImageClassFor } from '../const/nomadDirectoryWhiteLogos'
import type { DirectoryEntry } from './directory'
import { directoryOutboundRel } from './directory-outbound-rel'
import { resolveListingCardScreenshot } from './directory-screenshots'

export const SPOTLIGHT_NEW_DAYS = 30

export type SpotlightListing = {
  id: string
  title: string
  category: string
  description: string
  image: string
  /** Null when no static website shot exists — card renders a branded logo hero fallback. */
  screenshot: string | null
  /** Validated `http://` / `https://` website URL, or empty when missing/invalid. */
  website: string
  addedAt: string
  country: string
  continent: string
  logoBoxClass: string
  logoImageClass: string
  badgeLabel?: string
}

/** Accept only http(s) listing websites; reject javascript:/empty/malformed. */
export function spotlightSafeWebsite(website: string | null | undefined): string | null {
  const raw = String(website ?? '').trim()
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.href
  } catch {
    return null
  }
}

/** In-page hash when the listing card exists; otherwise the directory deep link. */
export function spotlightDirectoryHref(id: string, listingPresentOnPage = false): string {
  return listingPresentOnPage ? `#listing-${id}` : `/nomad_directory/#listing-${id}`
}

export type SpotlightCardLink = {
  href: string
  /** Set only for validated external websites. */
  target: '_blank' | null
  /** Outbound SEO rel via directoryOutboundRel; null for same-site directory fallback. */
  rel: string | null
  external: boolean
}

/**
 * Spotlight card destination: validated website → new tab + directoryOutboundRel;
 * otherwise fall back to the directory listing anchor (same tab).
 */
export function spotlightCardLink(
  listing: Pick<SpotlightListing, 'id' | 'website'>,
  options: {
    sponsoredListing?: boolean
    verifiedListing?: boolean
    directoryHref?: string
  } = {},
): SpotlightCardLink {
  const safe = spotlightSafeWebsite(listing.website)
  const directoryHref = options.directoryHref ?? spotlightDirectoryHref(listing.id)
  if (!safe) {
    return { href: directoryHref, target: null, rel: null, external: false }
  }
  return {
    href: safe,
    target: '_blank',
    rel: directoryOutboundRel(safe, {
      sponsoredListing: options.sponsoredListing,
      verifiedListing: options.verifiedListing,
    }),
    external: true,
  }
}

export type BuildSpotlightListingsOptions = {
  /** Active sponsored / manual-featured listing ids — always included even without a screenshot. */
  sponsoredIds?: ReadonlySet<string>
  /** Optional public badge labels keyed by listing id. */
  badgeLabels?: ReadonlyMap<string, string>
}

export function getRecordAddedAt(record: Record<string, unknown> | undefined): string {
  const nested = record?.first_created as { on?: string } | undefined
  return typeof nested?.on === 'string' ? nested.on : ''
}

function oneLineDescription(raw: string, max = 120): string {
  const text = raw.trim().replace(/\s+/g, ' ')
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function hostnameFromWebsite(website: string): string {
  const raw = String(website || '').trim()
  if (!raw) return ''
  try {
    return new URL(raw).hostname.replace(/^www\./i, '')
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0] || ''
  }
}

export function buildSpotlightListings(
  entries: DirectoryEntry[],
  recordsById: Map<string, Record<string, unknown>>,
  options: BuildSpotlightListingsOptions = {},
): SpotlightListing[] {
  const sponsoredIds = options.sponsoredIds ?? new Set<string>()
  const badgeLabels = options.badgeLabels
  const result: SpotlightListing[] = []
  for (const entry of entries) {
    const isSponsored = sponsoredIds.has(entry.id)
    const screenshot = resolveListingCardScreenshot(entry.id, entry.screenshot)
    const image = String(entry.image || '').trim()
    // Organic cards still require a website shot (owner upload or auto capture) + logo.
    // Sponsored/manual-featured listings must never be silently dropped when the shot is missing.
    if (!isSponsored && (!screenshot || !image)) continue
    const description =
      oneLineDescription(entry.description) ||
      (isSponsored ? oneLineDescription(entry.category || entry.title) : '')
    if (!description) continue
    const country = entry.country || ''
    const badgeLabel = badgeLabels?.get(entry.id)
    result.push({
      id: entry.id,
      title: entry.title,
      category: entry.category,
      description,
      image,
      screenshot,
      website: spotlightSafeWebsite(entry.website) || '',
      addedAt: getRecordAddedAt(recordsById.get(entry.id)),
      country,
      continent: country ? COUNTRY_TO_CONTINENT[country] || '' : '',
      logoBoxClass: directoryLogoBoxClassFor(entry.title),
      logoImageClass: directoryLogoImageClassFor(entry.title),
      ...(badgeLabel ? { badgeLabel } : {}),
    })
  }
  return result
}

/** Host label for branded hero fallbacks when no website screenshot exists. */
export function spotlightFallbackHost(listing: Pick<SpotlightListing, 'website' | 'title'>): string {
  return hostnameFromWebsite(listing.website) || listing.title
}

export function isSpotlightListingNew(addedAt: string, nowMs = Date.now()): boolean {
  if (!addedAt) return false
  const created = Date.parse(addedAt)
  if (Number.isNaN(created)) return false
  return nowMs - created <= SPOTLIGHT_NEW_DAYS * 24 * 60 * 60 * 1000
}

export type SpotlightPageType = 'all' | 'category' | 'country' | 'continent'

/** Home embedded strip: more than 4 cards, ~4 visible with horizontal scroll. */
export const SPOTLIGHT_SCROLL_STRIP_MAX = 10
export const SPOTLIGHT_SCROLL_HEAD_SIZE = 4
/** Max SPONSORED cards in a spotlight row (matches product “Only 4 Sponsored spots”). */
export const SPOTLIGHT_MAX_SPONSORED = 4

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function selectSpotlightListings(
  listings: SpotlightListing[],
  pageType: SpotlightPageType,
  filterValue: string,
  sponsoredIds: ReadonlySet<string> = new Set(),
  max = 4,
  maxSponsored = SPOTLIGHT_MAX_SPONSORED,
): SpotlightListing[] {
  const pool =
    pageType === 'all'
      ? listings
      : listings.filter((item) => {
          if (!sponsoredIds.has(item.id)) return true
          if (pageType === 'category') return item.category === filterValue
          if (pageType === 'country') return item.country === filterValue
          if (pageType === 'continent') return item.continent === filterValue
          return true
        })

  const sponsored = pool.filter((item) => sponsoredIds.has(item.id))
  let preferredSponsored = sponsored
  if (pageType === 'category') preferredSponsored = sponsored.filter((item) => item.category === filterValue)
  else if (pageType === 'country') preferredSponsored = sponsored.filter((item) => item.country === filterValue)
  else if (pageType === 'continent') preferredSponsored = sponsored.filter((item) => item.continent === filterValue)

  const sponsorPool =
    pageType === 'all' ? (preferredSponsored.length ? preferredSponsored : sponsored) : preferredSponsored
  const pickedSponsored = shuffle(sponsorPool).slice(0, maxSponsored)

  const used = new Set(pickedSponsored.map((item) => item.id))

  let preferred: SpotlightListing[] = pool.filter((item) => !used.has(item.id))
  if (pageType === 'category') preferred = preferred.filter((item) => item.category === filterValue)
  else if (pageType === 'country') preferred = preferred.filter((item) => item.country === filterValue)
  else if (pageType === 'continent') preferred = preferred.filter((item) => item.continent === filterValue)

  const freePicked = shuffle(preferred).slice(0, max - pickedSponsored.length)
  for (const item of freePicked) used.add(item.id)

  if (pickedSponsored.length + freePicked.length >= max) {
    return [...pickedSponsored, ...freePicked].slice(0, max)
  }

  const fill = shuffle(pool.filter((item) => !used.has(item.id)))
  return [...pickedSponsored, ...freePicked, ...fill].slice(0, max)
}

function filteredPool(
  listings: SpotlightListing[],
  pageType: SpotlightPageType,
  filterValue: string,
  sponsoredIds: ReadonlySet<string>,
) {
  return pageType === 'all'
    ? listings
    : listings.filter((item) => {
        if (!sponsoredIds.has(item.id)) return true
        if (pageType === 'category') return item.category === filterValue
        if (pageType === 'country') return item.country === filterValue
        if (pageType === 'continent') return item.continent === filterValue
        return true
      })
}

function pickSponsoredForPage(
  pool: SpotlightListing[],
  pageType: SpotlightPageType,
  filterValue: string,
  sponsoredIds: ReadonlySet<string>,
  maxSponsored: number,
) {
  const sponsored = pool.filter((item) => sponsoredIds.has(item.id))
  let preferredSponsored = sponsored
  if (pageType === 'category') preferredSponsored = sponsored.filter((item) => item.category === filterValue)
  else if (pageType === 'country') preferredSponsored = sponsored.filter((item) => item.country === filterValue)
  else if (pageType === 'continent') preferredSponsored = sponsored.filter((item) => item.continent === filterValue)

  const sponsorPool =
    pageType === 'all' ? (preferredSponsored.length ? preferredSponsored : sponsored) : preferredSponsored
  return shuffle(sponsorPool).slice(0, maxSponsored)
}

function applyPageFilter(pool: SpotlightListing[], pageType: SpotlightPageType, filterValue: string) {
  if (pageType === 'category') return pool.filter((item) => item.category === filterValue)
  if (pageType === 'country') return pool.filter((item) => item.country === filterValue)
  if (pageType === 'continent') return pool.filter((item) => item.continent === filterValue)
  return pool
}

function isFeaturedOnly(item: SpotlightListing, sponsoredIds: ReadonlySet<string>, nowMs: number): boolean {
  return !sponsoredIds.has(item.id) && !isSpotlightListingNew(item.addedAt, nowMs)
}

function orderScrollStripHead(
  pool: SpotlightListing[],
  sponsoredIds: ReadonlySet<string>,
  maxSponsored: number,
  pageType: SpotlightPageType,
  filterValue: string,
  headSize: number,
  nowMs: number,
): SpotlightListing[] {
  const pickedSponsored = pickSponsoredForPage(pool, pageType, filterValue, sponsoredIds, maxSponsored)
  const used = new Set(pickedSponsored.map((item) => item.id))
  const remaining = headSize - pickedSponsored.length

  const candidates = applyPageFilter(
    pool.filter((item) => !used.has(item.id) && !sponsoredIds.has(item.id)),
    pageType,
    filterValue,
  )

  const newItems = shuffle(candidates.filter((item) => isSpotlightListingNew(item.addedAt, nowMs)))
  const featuredItems = shuffle(candidates.filter((item) => isFeaturedOnly(item, sponsoredIds, nowMs)))

  const newCount =
    pickedSponsored.length === 0
      ? Math.min(2, remaining)
      : Math.min(2, Math.max(0, remaining - 1))

  const pickedNew = newItems.slice(0, newCount)
  for (const item of pickedNew) used.add(item.id)

  const featuredSlots = remaining - pickedNew.length
  const pickedFeatured = featuredItems.filter((item) => !used.has(item.id)).slice(0, featuredSlots)
  for (const item of pickedFeatured) used.add(item.id)

  const head = [...pickedSponsored, ...pickedNew, ...pickedFeatured]
  if (head.length >= headSize) return head.slice(0, headSize)

  const fill = shuffle(
    applyPageFilter(
      pool.filter((item) => !used.has(item.id)),
      pageType,
      filterValue,
    ),
  )
  for (const item of fill) {
    if (head.length >= headSize) break
    head.push(item)
    used.add(item.id)
  }
  return head
}

/** Scrollable home strip: ordered head (sponsored → new → featured) then more cards up to `scrollMax`. */
export function selectSpotlightScrollListings(
  listings: SpotlightListing[],
  pageType: SpotlightPageType,
  filterValue: string,
  sponsoredIds: ReadonlySet<string> = new Set(),
  scrollMax: number = SPOTLIGHT_SCROLL_STRIP_MAX,
  maxSponsored = SPOTLIGHT_MAX_SPONSORED,
  nowMs = Date.now(),
): SpotlightListing[] {
  const pool = filteredPool(listings, pageType, filterValue, sponsoredIds)
  if (pool.length < SPOTLIGHT_SCROLL_HEAD_SIZE) return []

  const head = orderScrollStripHead(
    pool,
    sponsoredIds,
    maxSponsored,
    pageType,
    filterValue,
    SPOTLIGHT_SCROLL_HEAD_SIZE,
    nowMs,
  )
  const used = new Set(head.map((item) => item.id))
  const tail = shuffle(applyPageFilter(pool.filter((item) => !used.has(item.id)), pageType, filterValue))
  const cap = Math.min(scrollMax, pool.length)
  return [...head, ...tail].slice(0, cap)
}