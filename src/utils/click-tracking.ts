/**
 * Site-wide click tracking for Google Analytics (GA4).
 *
 * One delegated listener records a `site_click` event for every click on a link, button or menu item.
 * Nothing personal is sent: labels are short, emails are masked, and destinations and page paths never
 * include a query string or hash (auth links carry tokens there). Nothing here changes what the page does.
 */

export const CLICK_EVENT = 'site_click'
export const MAX_LABEL_LENGTH = 60

export type ClickType = 'button' | 'anchor' | 'internal_link' | 'external_link' | 'email_link' | 'phone_link'

export interface ClickEventParams {
  click_label: string
  click_placement: string
  click_page: string
  click_destination: string
  click_type: ClickType
}

const EMAIL_PATTERN = /[^\s@<>()"'|]+@[^\s@<>()"'|]+\.[^\s@<>()"'|]+/g

/** Visible text or aria-label, trimmed, emails masked, shortened. */
export function cleanLabel(raw: string | null | undefined): string {
  const text = (raw ?? '').replace(EMAIL_PATTERN, '[email]').replace(/\s+/g, ' ').trim()
  return text.length > MAX_LABEL_LENGTH ? `${text.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}…` : text
}

/** Where a link goes, without query string or hash. mailto:/tel: never include the address or number. */
export function describeDestination(href: string | null | undefined, pageUrl: string): { destination: string; type: ClickType } {
  if (!href) return { destination: '', type: 'button' }
  let url: URL
  let page: URL
  try {
    url = new URL(href, pageUrl)
    page = new URL(pageUrl)
  } catch {
    return { destination: '', type: 'button' }
  }
  if (url.protocol === 'mailto:') return { destination: 'mailto:', type: 'email_link' }
  if (url.protocol === 'tel:') return { destination: 'tel:', type: 'phone_link' }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { destination: '', type: 'button' }
  if (url.origin !== page.origin) return { destination: `${url.origin}${url.pathname}`, type: 'external_link' }
  if (url.pathname === page.pathname && url.hash) return { destination: url.pathname, type: 'anchor' }
  return { destination: url.pathname, type: 'internal_link' }
}

const CLICKABLE = 'a[href], button, [role="button"], [role="menuitem"], [role="tab"], summary, input[type="submit"], input[type="button"]'

/** First match wins. A data-track-placement attribute on any ancestor overrides these. */
const PLACEMENTS: Array<[string, string]> = [
  ['[data-track-placement]', ''],
  ['#mobile-menu-overlay', 'mobile menu'],
  ['#magazine-dropdown, #more-dropdown', 'header dropdown'],
  ['header nav', 'header menu'],
  ['header', 'header'],
  ['footer', 'footer'],
  ['#announcement-ticker', 'announcement bar'],
  ['#subscription-popup', 'subscription popup'],
  ['aside', 'sidebar'],
  ['main', 'page content'],
]

export function placementOf(el: Element): string {
  for (const [selector, name] of PLACEMENTS) {
    const match = el.closest(selector)
    if (!match) continue
    return name || cleanLabel(match.getAttribute('data-track-placement')) || 'other'
  }
  return 'other'
}

function labelOf(el: Element): string {
  const explicit = el.getAttribute('data-track-label') || el.getAttribute('aria-label')
  if (explicit?.trim()) return cleanLabel(explicit)
  // Prefer the primary label span so sibling counters (e.g. "Platform" + "14") are not concatenated.
  const primary = el.querySelector(':scope > span:not(.cat-count):not([aria-hidden="true"])')
  const raw = el instanceof HTMLInputElement ? el.value : (primary?.textContent ?? el.textContent)
  const text = cleanLabel(raw)
  if (text) return text
  const alt = el.querySelector('img[alt]')?.getAttribute('alt')
  return cleanLabel(alt || el.getAttribute('title')) || 'unlabeled'
}

/** Builds the event parameters for a click target, or null when the click was not on a link/button/menu item. */
export function describeClick(target: EventTarget | null, pageUrl: string): ClickEventParams | null {
  if (!(target instanceof Element)) return null
  const el = target.closest(CLICKABLE)
  if (!el || el.closest('[data-track-ignore]')) return null
  const { destination, type } = describeDestination(el.getAttribute('href'), pageUrl)
  return {
    click_label: labelOf(el),
    click_placement: placementOf(el),
    click_page: new URL(pageUrl).pathname,
    click_destination: destination,
    click_type: type,
  }
}

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

export function initClickTracking(): void {
  const send = (event: MouseEvent) => {
    try {
      const gtag = (window as unknown as { gtag?: Gtag }).gtag
      if (typeof gtag !== 'function') return
      const params = describeClick(event.target, window.location.href)
      if (params) gtag('event', CLICK_EVENT, { ...params })
    } catch {
      // Tracking must never get in the way of the page.
    }
  }
  // Capture + passive: runs even if another handler stops propagation, and can never block or delay navigation.
  document.addEventListener('click', send, { capture: true, passive: true })
  document.addEventListener('auxclick', event => { if (event.button === 1) send(event) }, { capture: true, passive: true })
}
