/** Fetch a logo image from a public URL with SSRF guards. Used by /api/directory-logo-from-url/. */

export const LOGO_FROM_URL_MAX_BYTES = 10 * 1024 * 1024
export const LOGO_FROM_URL_MAX_REDIRECTS = 3
export const LOGO_FROM_URL_TIMEOUT_MS = 8_000
export const LOGO_FROM_URL_HTML_MAX_BYTES = 512 * 1024

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/jpg'])

export type LogoFromUrlResult = {
  bytes: Uint8Array
  contentType: 'image/png' | 'image/jpeg' | 'image/webp'
  finalUrl: string
}

export type LogoFromUrlResolve = (hostname: string) => Promise<string[]>

export class LogoFromUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LogoFromUrlError'
  }
}

function friendly(message: string): never {
  throw new LogoFromUrlError(message)
}

function normalizeContentType(value: string | null): string {
  return (value || '').split(';')[0].trim().toLowerCase()
}

function isImageContentType(value: string): value is 'image/png' | 'image/jpeg' | 'image/webp' {
  if (value === 'image/jpg') return true
  return IMAGE_TYPES.has(value)
}

function toCanonicalImageType(value: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (value === 'image/jpg' || value === 'image/jpeg') return 'image/jpeg'
  if (value === 'image/png') return 'image/png'
  return 'image/webp'
}

function guessTypeFromUrl(url: string): string | null {
  const path = url.split('?')[0].toLowerCase()
  if (path.endsWith('.png')) return 'image/png'
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
  if (path.endsWith('.webp')) return 'image/webp'
  return null
}

/** True for loopback, private, link-local, and other non-public addresses. */
export function isBlockedIpAddress(ip: string): boolean {
  const value = ip.trim().toLowerCase()
  if (!value) return true

  if (value.includes(':')) {
    // IPv6 (and IPv4-mapped IPv6)
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isBlockedIpAddress(mapped[1])
    if (value === '::1' || value === '::') return true
    if (value.startsWith('fc') || value.startsWith('fd')) return true // ULA fc00::/7
    if (value.startsWith('fe80')) return true // link-local
    if (value.startsWith('ff')) return true // multicast
    return false
  }

  const parts = value.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a >= 224) return true // multicast / reserved
  return false
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.intranet')) return true
  if (host === 'metadata.google.internal' || host === 'metadata') return true
  if (host === '0' || host === '0.0.0.0') return true
  return false
}

async function defaultResolve(hostname: string): Promise<string[]> {
  // DNS-over-HTTPS so this works in Cloudflare Workers (no Node dns) and in tests.
  const query = async (type: 'A' | 'AAAA') => {
    const endpoint = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(LOGO_FROM_URL_TIMEOUT_MS),
    })
    if (!response.ok) return [] as string[]
    const data = (await response.json()) as { Answer?: Array<{ type: number; data: string }> }
    const want = type === 'A' ? 1 : 28
    return (data.Answer || []).filter((row) => row.type === want && row.data).map((row) => row.data.replace(/\.$/, ''))
  }
  const [v4, v6] = await Promise.all([query('A'), query('AAAA')])
  return [...v4, ...v6]
}

export async function assertPublicHttpUrl(
  rawUrl: string,
  options: { resolve?: LogoFromUrlResolve } = {},
): Promise<URL> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    friendly('Paste a full http or https link to your logo.')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    friendly('Use a public http or https link.')
  }
  if (parsed.username || parsed.password) {
    friendly('That link isn’t allowed. Paste a direct public image URL.')
  }
  if (isBlockedHostname(parsed.hostname)) {
    friendly('That link isn’t allowed. Paste a direct public image URL.')
  }

  const host = parsed.hostname
  // Literal IP in the URL — check without DNS.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    if (isBlockedIpAddress(host.replace(/^\[|\]$/g, ''))) {
      friendly('That link isn’t allowed. Paste a direct public image URL.')
    }
    return parsed
  }

  const resolve = options.resolve || defaultResolve
  let addresses: string[]
  try {
    addresses = await resolve(host)
  } catch {
    friendly('We couldn’t reach that link. Check the URL and try again.')
  }
  if (!addresses.length) {
    friendly('We couldn’t reach that link. Check the URL and try again.')
  }
  if (addresses.some(isBlockedIpAddress)) {
    friendly('That link isn’t allowed. Paste a direct public image URL.')
  }
  return parsed
}

function extractOgImageUrl(html: string, pageUrl: string): string | null {
  const patterns = [
    /property=["']og:image(?::url)?["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*property=["']og:image(?::url)?["']/i,
    /name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*name=["']twitter:image(?::src)?["']/i,
  ]
  for (const pattern of patterns) {
    const match = html.match(pattern)
    const raw = match?.[1]?.replace(/&amp;/g, '&').trim()
    if (!raw) continue
    try {
      return new URL(raw, pageUrl).href
    } catch {
      continue
    }
  }
  return null
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** Read an image body; reject if it exceeds maxBytes. */
async function readLimitedBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const lengthHeader = response.headers.get('content-length')
  if (lengthHeader && Number(lengthHeader) > maxBytes) {
    friendly('That image is too large. Use one under 10 MB.')
  }
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    if (buffer.byteLength > maxBytes) friendly('That image is too large. Use one under 10 MB.')
    return buffer
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      try {
        await reader.cancel()
      } catch {
        /* ignore */
      }
      friendly('That image is too large. Use one under 10 MB.')
    }
    chunks.push(value)
  }
  return concatChunks(chunks, total)
}

/**
 * Read at most maxBytes from a response (e.g. HTML), then stop.
 * Oversized bodies are truncated — never reported as “image too large”.
 */
async function readBodyPrefix(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    return buffer.byteLength > maxBytes ? buffer.subarray(0, maxBytes) : buffer
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (total < maxBytes) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    const room = maxBytes - total
    if (value.byteLength <= room) {
      chunks.push(value)
      total += value.byteLength
    } else {
      chunks.push(value.subarray(0, room))
      total += room
      break
    }
  }
  try {
    await reader.cancel()
  } catch {
    /* ignore */
  }
  return concatChunks(chunks, total)
}

type FetchLogoOptions = {
  fetch?: typeof fetch
  resolve?: LogoFromUrlResolve
  depth?: number
  allowHtml?: boolean
}

async function fetchOnce(
  target: URL,
  options: FetchLogoOptions,
): Promise<{ response: Response; url: URL }> {
  await assertPublicHttpUrl(target.href, { resolve: options.resolve })
  const fetchImpl = options.fetch || fetch
  let response: Response
  try {
    response = await fetchImpl(target.href, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8,text/html;q=0.5,*/*;q=0.1',
        'User-Agent': 'NomadMagazineLogoBot/1.0 (+https://nomad-magazine.com/)',
      },
      signal: AbortSignal.timeout(LOGO_FROM_URL_TIMEOUT_MS),
    })
  } catch {
    friendly('We couldn’t reach that link. Check the URL and try again.')
  }

  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get('location')
    if (!location) friendly('We couldn’t reach that link. Check the URL and try again.')
    const depth = options.depth ?? 0
    if (depth >= LOGO_FROM_URL_MAX_REDIRECTS) {
      friendly('That link redirected too many times. Paste a direct image URL.')
    }
    let next: URL
    try {
      next = new URL(location, target)
    } catch {
      friendly('We couldn’t reach that link. Check the URL and try again.')
    }
    return fetchOnce(next, { ...options, depth: depth + 1 })
  }

  if (!response.ok) {
    friendly('We couldn’t reach that link. Check the URL and try again.')
  }

  return { response, url: target }
}

/**
 * Download a logo image from a public URL.
 * If the URL returns HTML, tries og:image / twitter:image once (same SSRF rules).
 */
export async function fetchLogoBytesFromUrl(
  rawUrl: string,
  options: FetchLogoOptions = {},
): Promise<LogoFromUrlResult> {
  const allowHtml = options.allowHtml !== false
  const start = await assertPublicHttpUrl(rawUrl, { resolve: options.resolve })
  const { response, url } = await fetchOnce(start, { ...options, depth: 0 })
  const contentType = normalizeContentType(response.headers.get('content-type'))

  if (isImageContentType(contentType) || (!contentType && guessTypeFromUrl(url.href))) {
    const bytes = await readLimitedBody(response, LOGO_FROM_URL_MAX_BYTES)
    if (!bytes.byteLength) friendly('That link doesn’t look like an image. Paste a direct PNG, JPG or WebP link.')
    const type = isImageContentType(contentType)
      ? toCanonicalImageType(contentType)
      : toCanonicalImageType(guessTypeFromUrl(url.href) || 'image/webp')
    return { bytes, contentType: type, finalUrl: url.href }
  }

  if (allowHtml && (contentType.startsWith('text/html') || contentType === 'application/xhtml+xml')) {
    // Large sites often exceed the HTML cap; read a prefix and still use og/twitter preview tags in it.
    const htmlBytes = await readBodyPrefix(response, LOGO_FROM_URL_HTML_MAX_BYTES)
    const html = new TextDecoder('utf-8', { fatal: false }).decode(htmlBytes)
    const og = extractOgImageUrl(html, url.href)
    if (!og) {
      friendly('We couldn’t use that page. Paste a direct link to a PNG, JPG or WebP file.')
    }
    // One hop to the preview image — do not follow further HTML pages.
    return fetchLogoBytesFromUrl(og, { ...options, allowHtml: false, depth: 0 })
  }

  friendly('That link doesn’t look like an image. Paste a direct PNG, JPG or WebP link.')
}
