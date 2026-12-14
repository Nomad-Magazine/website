import { isSponsorshipActive } from './directory-sponsorship'

export type OwnerNotificationType =
  | 'listing_published'
  | 'listing_edit_approved'
  | 'changes_requested'
  | 'listing_not_approved'
  | 'boost_activated'
  | 'boost_ended'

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

const CONSOLE_HOME = '/console/'
const CONSOLE_BOOST = '/console/boost/'

export function listingDisplayTitle(title: string | null | undefined): string {
  const trimmed = title?.trim()
  return trimmed || 'Your listing'
}

export function formatOwnerNotification(options: {
  type: OwnerNotificationType
  listingTitle: string
  reviewNotes?: string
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
        title: `Boost is active for ${name}`,
        body: '',
        link: CONSOLE_BOOST,
      }
    case 'boost_ended':
      return {
        title: `Boost ended for ${name}`,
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
    case 'boost_ended':
      return 'neutral'
    default:
      return 'info'
  }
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
}): Promise<string | null> {
  const formatted = formatOwnerNotification({
    type: options.type,
    listingTitle: options.listingTitle,
    reviewNotes: options.reviewNotes,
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

export async function listingTitleForId(listingId: string): Promise<string> {
  try {
    const client = await getServiceClient()
    const { data, error } = await client
      .from('directory_managed_listings')
      .select('draft, published')
      .eq('id', listingId)
      .maybeSingle()
    if (error || !data) return 'Your listing'
    const published = data.published as { title?: string } | null
    const draft = data.draft as { title?: string } | null
    return listingDisplayTitle(published?.title || draft?.title)
  } catch {
    return 'Your listing'
  }
}

export function sponsorshipBecameActive(
  previous: { status: string; current_period_end: string } | null | undefined,
  next: { status: string; current_period_end: string },
  nowMs = Date.now(),
): boolean {
  const wasActive = previous ? isSponsorshipActive(previous, nowMs) : false
  const isActive = isSponsorshipActive(next, nowMs)
  return !wasActive && isActive
}

export function sponsorshipBecameInactive(
  previous: { status: string; current_period_end: string } | null | undefined,
  next: { status: string; current_period_end: string },
  nowMs = Date.now(),
): boolean {
  const wasActive = previous ? isSponsorshipActive(previous, nowMs) : false
  const isActive = isSponsorshipActive(next, nowMs)
  return wasActive && !isActive
}
