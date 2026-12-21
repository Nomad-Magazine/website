/**
 * Client helpers for the post-confirm Verified 2027 upsell card host.
 */

export function resolveVerifiedUpsellHost(
  listingId: string,
  doc: ParentNode = document,
): Element | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(listingId)
      : listingId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return (
    doc.querySelector(`[data-verified-upsell-host="${escaped}"]`) ||
    doc.querySelector(`[data-listing-confirm-wrap="${escaped}"]`) ||
    doc.querySelector('[data-confirm-flash-host]')
  )
}

/** Reveal the SSR upsell card after a successful free confirm. */
export function showVerifiedUpsellAfterConfirm(
  listingId: string,
  doc: ParentNode = document,
): HTMLElement | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(listingId)
      : listingId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const card = doc.querySelector<HTMLElement>(`[data-verified-upsell="${escaped}"]`)
  if (!card) return null
  card.hidden = false
  card.removeAttribute('hidden')
  card.setAttribute('data-verified-upsell-visible', '1')
  return card
}
