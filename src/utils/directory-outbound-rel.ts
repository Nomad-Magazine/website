/**
 * Outbound link rel for Nomad Directory listing/update Visit links.
 * Affiliate/paid URLs and active sponsored listings → sponsored; everyone else → ugc.
 * Pure functions — safe for bun tests without Cloudflare bindings.
 */

export const DIRECTORY_OUTBOUND_SPONSORED = 'sponsored noopener noreferrer'
export const DIRECTORY_OUTBOUND_UGC = 'ugc noopener noreferrer'

/** Explicit partner affiliate hosts / URL shapes we maintain. Easy to extend. */
const PARTNER_AFFILIATE_HOSTS = new Set([
  'go.nordvpn.net',
  'go.saily.site',
  'go.nordpass.io',
  'soventure.pxf.io',
  'nomadcruise.com',
  'www.nomadcruise.com',
])

/** Hosts that are affiliate only when aff=nomadmagazine is present. */
const PARTNER_AFF_PARAM_HOSTS = new Set(['thestape.com', 'www.thestape.com', 'kleos.io', 'www.kleos.io'])

/** Common affiliate-network tracking host suffixes / exact hosts. */
const AFFILIATE_NETWORK_HOST_SUFFIXES = ['.pxf.io', '.sjv.io', '.ojrq.net', '.7eer.net']
const AFFILIATE_NETWORK_HOSTS = new Set(['awin1.com', 'www.awin1.com', 'shareasale.com', 'www.shareasale.com'])

/** Query params that indicate an affiliate tracking link (conservative). */
const AFFILIATE_QUERY_PARAMS = new Set(['aff', 'aff_id', 'affiliate', 'affiliate_id'])

/** Params that must NOT alone mark a link as affiliate. */
const NON_AFFILIATE_ONLY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'coupon_code',
])

export type DirectoryOutboundRelOptions = {
  /** True when the listing has an active paid sponsorship / Boost / Featured. */
  sponsoredListing?: boolean
  /** True when the listing has an active Verified 2027 placement. */
  verifiedListing?: boolean
}

function hostnameOf(url: URL): string {
  return url.hostname.toLowerCase()
}

function pathLooksLikeAffC(pathname: string): boolean {
  // go.nordvpn.net-style Impact/CJ paths: /aff_c or /aff_c?...
  return /(^|\/)aff_c(\/|$)/i.test(pathname)
}

function hasAffiliateQueryParam(url: URL): boolean {
  for (const key of url.searchParams.keys()) {
    if (AFFILIATE_QUERY_PARAMS.has(key.toLowerCase())) return true
  }
  return false
}

function isAffiliateNetworkHost(host: string): boolean {
  if (AFFILIATE_NETWORK_HOSTS.has(host)) return true
  return AFFILIATE_NETWORK_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix))
}

function isExplicitPartnerAffiliate(url: URL): boolean {
  const host = hostnameOf(url)
  if (PARTNER_AFFILIATE_HOSTS.has(host)) return true
  if (PARTNER_AFF_PARAM_HOSTS.has(host)) {
    const aff = (url.searchParams.get('aff') || '').trim().toLowerCase()
    return aff === 'nomadmagazine'
  }
  return false
}

/**
 * Conservative affiliate URL detection for directory outbound links.
 * Plain utm_* / coupon_code links stay ugc. Invalid/empty URLs → not affiliate.
 */
export function isDirectoryAffiliateUrl(url: string | null | undefined): boolean {
  if (url == null) return false
  const raw = String(url).trim()
  if (!raw) return false

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }

  if (isExplicitPartnerAffiliate(parsed)) return true

  const host = hostnameOf(parsed)
  if (isAffiliateNetworkHost(host)) return true
  if (pathLooksLikeAffC(parsed.pathname)) return true
  if (hasAffiliateQueryParam(parsed)) return true

  // Explicitly ignore utm_*/coupon_code-only links (documentation / future-proofing).
  void NON_AFFILIATE_ONLY_PARAMS
  return false
}

/**
 * rel attribute for directory Visit / update outbound anchors.
 * Sponsored / Verified listing or affiliate URL → sponsored; otherwise ugc.
 */
export function directoryOutboundRel(
  url: string | null | undefined,
  options: DirectoryOutboundRelOptions = {},
): string {
  if (options.sponsoredListing || options.verifiedListing) return DIRECTORY_OUTBOUND_SPONSORED
  if (isDirectoryAffiliateUrl(url)) return DIRECTORY_OUTBOUND_SPONSORED
  return DIRECTORY_OUTBOUND_UGC
}
