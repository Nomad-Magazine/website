/**
 * GA4 events for the Verified 2027 post-confirm upsell funnel. No PII.
 */

export type DirectoryVerifiedEvent =
  | 'directory_verified_upsell_view'
  | 'directory_verified_upsell_click'
  | 'directory_verified_upsell_dismiss'
  | 'directory_verified_paid'

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void

function fire(event: DirectoryVerifiedEvent, params: { listing_id?: string } = {}): void {
  try {
    const gtag = typeof window !== 'undefined' ? (window as unknown as { gtag?: Gtag }).gtag : undefined
    if (typeof gtag !== 'function') return
    const listingId = String(params.listing_id || '').trim()
    gtag('event', event, {
      ...(listingId ? { listing_id: listingId } : {}),
    })
  } catch {
    /* Tracking must never block checkout. */
  }
}

export function trackDirectoryVerifiedUpsellView(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_view', params)
}

export function trackDirectoryVerifiedUpsellClick(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_click', params)
}

export function trackDirectoryVerifiedUpsellDismiss(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_upsell_dismiss', params)
}

export function trackDirectoryVerifiedPaid(params: { listing_id: string } = { listing_id: '' }): void {
  fire('directory_verified_paid', params)
}

/** sessionStorage key for paid-event dedupe (session_id preferred). */
export function directoryVerifiedPaidStorageKey(options: {
  sessionId?: string | null
  listingId?: string | null
}): string | null {
  const sessionId = String(options.sessionId || '').trim()
  const listingId = String(options.listingId || '').trim()
  if (sessionId) return `directory_verified_paid:${sessionId}`
  if (listingId) return `directory_verified_paid:listing:${listingId}`
  return null
}

/**
 * Only fire paid analytics when Stripe return was server-confirmed
 * and this session/listing has not already been tracked in sessionStorage.
 */
export function shouldTrackDirectoryVerifiedPaid(options: {
  serverConfirmed: boolean
  listingId?: string | null
  sessionId?: string | null
  alreadyTracked?: boolean
}): { track: boolean; storageKey: string | null } {
  const storageKey = directoryVerifiedPaidStorageKey({
    sessionId: options.sessionId,
    listingId: options.listingId,
  })
  if (!options.serverConfirmed) return { track: false, storageKey }
  if (!String(options.listingId || '').trim()) return { track: false, storageKey }
  if (!storageKey) return { track: false, storageKey: null }
  if (options.alreadyTracked) return { track: false, storageKey }
  return { track: true, storageKey }
}

/** Fire paid event once per Checkout session when server confirmed payment. */
export function trackDirectoryVerifiedPaidOnce(options: {
  serverConfirmed: boolean
  listingId: string
  sessionId?: string | null
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
}): boolean {
  let alreadyTracked = false
  const keyPreview = directoryVerifiedPaidStorageKey({
    sessionId: options.sessionId,
    listingId: options.listingId,
  })
  try {
    if (keyPreview && options.storage) {
      alreadyTracked = options.storage.getItem(keyPreview) === '1'
    }
  } catch {
    alreadyTracked = false
  }

  const decision = shouldTrackDirectoryVerifiedPaid({
    serverConfirmed: options.serverConfirmed,
    listingId: options.listingId,
    sessionId: options.sessionId,
    alreadyTracked,
  })
  if (!decision.track || !decision.storageKey) return false

  try {
    options.storage?.setItem(decision.storageKey, '1')
  } catch {
    /* private mode — still fire once this page load */
  }
  trackDirectoryVerifiedPaid({ listing_id: options.listingId })
  return true
}
