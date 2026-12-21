export type OwnerNotificationType =
  | 'listing_published'
  | 'listing_edit_approved'
  | 'listing_submitted'
  | 'admin_listing_submitted'
  | 'admin_listing_edit_submitted'
  | 'changes_requested'
  | 'listing_not_approved'
  | 'boost_activated'
  | 'boost_ended'

const REVIEW_QUEUE = '/console/admin/directory/'

export type OwnerNotificationRow = {
  id: string
  user_id: string
  listing_id: string | null
  type: OwnerNotificationType | string
  title: string
  body: string
  link: string
  read_at: string | null
  created_at: string
}

export type OwnerNotificationInput = {
  userId: string
  listingId?: string | null
  type: OwnerNotificationType
  title: string
  body?: string
  link?: string
}

export type SponsorshipNotifyState = {
  status: string
  plan?: string | null
  cancel_at_period_end?: boolean
}

const CONSOLE_HOME = '/console/'
const CONSOLE_BOOST = '/console/boost/'

/** Stripe statuses that mean Boost is/was successfully paid. */
const PAID_STATUSES = new Set(['active', 'trialing'])
/** Statuses that still count as an ongoing Boost for notification transitions (includes past_due). */
const NOTIFICATION_ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due'])
/** Statuses that mean Boost has ended for notification purposes. */
const ENDED_STATUSES = new Set(['canceled', 'unpaid'])

export function listingDisplayTitle(title: string | null | undefined): string {
  const trimmed = title?.trim()
  return trimmed || 'Your listing'
}

export function isPaidSponsorshipStatus(status: string | null | undefined): boolean {
  return PAID_STATUSES.has(String(status || ''))
}

export function isNotificationActiveSponsorshipStatus(status: string | null | undefined): boolean {
  return NOTIFICATION_ACTIVE_STATUSES.has(String(status || ''))
}

export function isEndedSponsorshipStatus(status: string | null | undefined): boolean {
  return ENDED_STATUSES.has(String(status || ''))
}

export function formatOwnerNotification(options: {
  type: OwnerNotificationType
  listingTitle: string
  reviewNotes?: string
  /** When set for boost_activated: true = listing already live in the directory. */
  listingIsLive?: boolean
}): { title: string; body: string; link: string } {
  const name = listingDisplayTitle(options.listingTitle)
  switch (options.type) {
    case 'listing_published':
      return {
        title: `${name} is now live in the Nomad Directory`,
        body: '',
        link: CONSOLE_HOME,
      }
    case 'listing_edit_approved':
      return {
        title: `Your edit to ${name} was approved`,
        body: '',
        link: CONSOLE_HOME,
      }
    case 'listing_submitted':
      return {
        title: `${name} was submitted for review`,
        body: '',
        link: CONSOLE_HOME,
      }
    case 'admin_listing_submitted':
      return {
        title: `${name} submitted a new listing for review`,
        body: '',
        link: REVIEW_QUEUE,
      }
    case 'admin_listing_edit_submitted':
      return {
        title: `${name} sent an edit for review`,
        body: '',
        link: REVIEW_QUEUE,
      }
    case 'changes_requested': {
      const note = options.reviewNotes?.trim() || ''
      return {
        title: note ? `Changes requested on ${name}: ${note}` : `Changes requested on ${name}`,
        body: note,
        link: CONSOLE_HOME,
      }
    }
    case 'listing_not_approved':
      return {
        title: `${name} was not approved`,
        body: options.reviewNotes?.trim() || '',
        link: CONSOLE_HOME,
      }
    case 'boost_activated':
      return {
        title:
          options.listingIsLive === false
            ? `Featured payment received for ${name}, live once your listing is approved`
            : `Featured is active for ${name}`,
        body: '',
        link: CONSOLE_BOOST,
      }
    case 'boost_ended':
      return {
        title: `Featured ended for ${name}`,
        body: '',
        link: CONSOLE_BOOST,
      }
  }
}

export function notificationTone(type: string): 'success' | 'warning' | 'info' | 'neutral' {
  switch (type) {
    case 'listing_published':
    case 'listing_edit_approved':
    case 'boost_activated':
      return 'success'
    case 'changes_requested':
    case 'listing_not_approved':
      return 'warning'
    case 'listing_submitted':
    case 'admin_listing_submitted':
    case 'admin_listing_edit_submitted':
      return 'info'
    case 'boost_ended':
      return 'neutral'
    default:
      return 'info'
  }
}

/** Return an http(s) href, or null when the value must stay plain text. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.href
  } catch {
    return null
  }
}

export function isReviewQueueLinkField(key: string): boolean {
  return key === 'website' || key === 'url' || key === 'program_url'
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const diffSec = Math.round((nowMs - then) / 1000)
  if (diffSec < 45) return 'just now'
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.round(diffHr / 24)
  if (diffDay < 30) return `${diffDay}d ago`
  const diffMonth = Math.round(diffDay / 30)
  if (diffMonth < 12) return `${diffMonth}mo ago`
  const diffYear = Math.round(diffDay / 365)
  return `${diffYear}y ago`
}

async function getServiceClient() {
  const { serviceClient } = await import('./directory-vote-cast')
  return serviceClient()
}

export async function createOwnerNotification(input: OwnerNotificationInput): Promise<string | null> {
  try {
    const row = {
      user_id: input.userId,
      listing_id: input.listingId ?? null,
      type: input.type,
      title: input.title.trim() || 'Notification',
      body: input.body?.trim() ?? '',
      link: input.link?.trim() || CONSOLE_HOME,
    }
    const client = await getServiceClient()
    const { data, error } = await client
      .from('directory_owner_notifications')
      .insert(row)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[directory-notifications] insert failed', { code: error.code, message: error.message })
      return null
    }
    return data?.id ?? null
  } catch (err) {
    console.error('[directory-notifications] insert error', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return null
  }
}

export async function notifyOwnerInApp(options: {
  userId: string
  listingId?: string | null
  type: OwnerNotificationType
  listingTitle: string
  reviewNotes?: string
  listingIsLive?: boolean
}): Promise<string | null> {
  const formatted = formatOwnerNotification({
    type: options.type,
    listingTitle: options.listingTitle,
    reviewNotes: options.reviewNotes,
    listingIsLive: options.listingIsLive,
  })
  return createOwnerNotification({
    userId: options.userId,
    listingId: options.listingId,
    type: options.type,
    title: formatted.title,
    body: formatted.body,
    link: formatted.link,
  })
}

async function listDirectoryAdminIds(): Promise<string[]> {
  try {
    const client = await getServiceClient()
    const { data, error } = await client.from('directory_admins').select('user_id')
    if (error) {
      console.error('[directory-notifications] admin list failed', { code: error.code, message: error.message })
      return []
    }
    return (data ?? [])
      .map((row) => String((row as { user_id?: string }).user_id || '').trim())
      .filter(Boolean)
  } catch (err) {
    console.error('[directory-notifications] admin list error', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return []
  }
}

/** In-app bell rows for every directory admin. Does not email. */
export async function notifyAdminsListingSubmittedInApp(options: {
  listingId?: string | null
  listingTitle: string
  isNewListing: boolean
}): Promise<number> {
  const type: OwnerNotificationType = options.isNewListing
    ? 'admin_listing_submitted'
    : 'admin_listing_edit_submitted'
  const formatted = formatOwnerNotification({
    type,
    listingTitle: options.listingTitle,
  })
  const adminIds = await listDirectoryAdminIds()
  let created = 0
  for (const userId of adminIds) {
    const id = await createOwnerNotification({
      userId,
      listingId: options.listingId,
      type,
      title: formatted.title,
      body: formatted.body,
      link: formatted.link,
    })
    if (id) created += 1
  }
  return created
}

export async function listingNotifyContext(listingId: string): Promise<{ title: string; isLive: boolean }> {
  try {
    const client = await getServiceClient()
    const { data, error } = await client
      .from('directory_managed_listings')
      .select('draft, published, status')
      .eq('id', listingId)
      .maybeSingle()
    if (error || !data) return { title: 'Your listing', isLive: false }
    const published = data.published as { title?: string } | null
    const draft = data.draft as { title?: string } | null
    const isLive = published != null
    return {
      title: listingDisplayTitle(published?.title || draft?.title),
      isLive,
    }
  } catch {
    return { title: 'Your listing', isLive: false }
  }
}

export async function listingTitleForId(listingId: string): Promise<string> {
  const { title } = await listingNotifyContext(listingId)
  return title
}

/**
 * True when sponsorship newly enters a paid Stripe status (active/trialing).
 * past_due counts as already active so recovery does not re-fire activation.
 * Pass previous=null only when there is genuinely no prior row (not on lookup failure).
 */
export function sponsorshipBecameActive(
  previous: SponsorshipNotifyState | null | undefined,
  next: SponsorshipNotifyState,
): boolean {
  const wasActive = previous ? isNotificationActiveSponsorshipStatus(previous.status) : false
  const isPaid = isPaidSponsorshipStatus(next.status)
  return !wasActive && isPaid
}

/**
 * True when Boost should notify as ended.
 * Requires a prior paid/notification-active status (active, trialing, or past_due) and a next
 * status of canceled or unpaid. Incomplete checkout expiry and past_due payment retries do not end.
 */
export function sponsorshipBecameInactive(
  previous: SponsorshipNotifyState | null | undefined,
  next: SponsorshipNotifyState,
): boolean {
  if (!previous) return false
  if (!isNotificationActiveSponsorshipStatus(previous.status)) return false
  return isEndedSponsorshipStatus(next.status)
}

/** True when a paid sponsorship changed plan without leaving paid status. */
export function sponsorshipPlanChanged(
  previous: SponsorshipNotifyState | null | undefined,
  next: SponsorshipNotifyState,
): boolean {
  if (!previous) return false
  if (!isPaidSponsorshipStatus(previous.status) || !isPaidSponsorshipStatus(next.status)) return false
  const prevPlan = previous.plan ?? null
  const nextPlan = next.plan ?? null
  return Boolean(prevPlan && nextPlan && prevPlan !== nextPlan)
}
