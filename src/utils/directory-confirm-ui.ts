/**
 * Client helpers for the owner "still accurate" confirm success UI.
 * Kept free of Astro so unit tests can cover insert safety.
 */

export const CONFIRM_FLASH_TEXT = 'Thanks — we recorded that your listing is still accurate.'

/** Prefer a dedicated host, then .console-content (slot wrapper), then main. */
export function resolveConfirmFlashHost(doc: ParentNode = document): Element | null {
  return (
    doc.querySelector('[data-confirm-flash-host]') ||
    doc.querySelector('.console-content') ||
    doc.querySelector('#main-content')
  )
}

/**
 * Insert or reuse the thanks notice as a direct child of the flash host.
 * Never uses a nested `.row` nextSibling (that threw insertBefore HierarchyRequestError).
 */
export function showListingConfirmFlash(
  doc: ParentNode = document,
  message: string = CONFIRM_FLASH_TEXT,
): HTMLElement | null {
  const host = resolveConfirmFlashHost(doc)
  if (!host) return null

  let flash = doc.querySelector<HTMLElement>('[data-confirm-flash]')
  if (!flash) {
    const createEl =
      typeof (doc as Document).createElement === 'function'
        ? (doc as Document).createElement.bind(doc)
        : document.createElement.bind(document)
    flash = createEl('p')
    flash.className = 'notice'
    flash.setAttribute('role', 'status')
    flash.setAttribute('data-confirm-flash', '1')
    // insertBefore/appendChild — avoid ParentNode.prepend (conflicts with Body.prepend in check).
    if (host.firstChild) host.insertBefore(flash, host.firstChild)
    else host.appendChild(flash)
  }
  flash.textContent = message
  return flash
}

/** Update the per-listing "Confirmed on …" label after a successful confirm. */
export function showListingConfirmedOnLabel(
  listingId: string,
  iso: string,
  formatLabel: (iso: string) => string,
  doc: ParentNode = document,
): HTMLElement | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(listingId)
      : listingId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const wrap = doc.querySelector<HTMLElement>(`[data-listing-confirm-wrap="${escaped}"]`)
  if (!wrap) return null
  let confirmedEl = wrap.querySelector<HTMLElement>('[data-listing-confirmed-on]')
  if (!confirmedEl) {
    const createEl =
      typeof (doc as Document).createElement === 'function'
        ? (doc as Document).createElement.bind(doc)
        : document.createElement.bind(document)
    confirmedEl = createEl('p')
    confirmedEl.className = 'muted listing-confirmed-on'
    confirmedEl.setAttribute('role', 'status')
    confirmedEl.setAttribute('data-listing-confirmed-on', listingId)
    if (wrap.firstChild) wrap.insertBefore(confirmedEl, wrap.firstChild)
    else wrap.appendChild(confirmedEl)
  }
  confirmedEl.textContent = formatLabel(iso)
  return confirmedEl
}
