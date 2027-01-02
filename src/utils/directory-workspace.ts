import type { SupabaseClient } from '@supabase/supabase-js'
import { isWebpLogoBytes, LISTING_LOGO_INPUT_MAX_BYTES, LISTING_LOGO_UPLOAD_MAX_BYTES, sniffListingLogoKind } from './directory-listing-logo'
import {
  isWebpScreenshotBytes,
  LISTING_SCREENSHOT_INPUT_MAX_BYTES,
  LISTING_SCREENSHOT_UPLOAD_MAX_BYTES,
  sniffListingScreenshotKind,
} from './directory-listing-screenshot'

export type ListingPayload = {
  title: string
  description: string
  website: string
  category: string
  location: string
  special_offer: string
  image: string
  /** Optional owner-uploaded website screenshot (`storage://…/*.webp`); empty = use auto capture. */
  screenshot: string
}
export type WorkspaceListing = {
  id: string
  owner_id: string
  legacy_id: string | null
  draft: ListingPayload
  published: ListingPayload | null
  status: string
  review_notes: string
  version: number
  updated_at: string
  created_at?: string
  owner_hidden?: boolean | null
  last_confirmed_at?: string | null
  contact_first_name?: string | null
  contact_last_name?: string | null
  newsletter_opt_in?: boolean | null
  boost_plan?: string | null
  awaiting_publish_fee?: boolean | null
  publish_tier?: string | null
}
export type WorkspacePost = {
  id: string
  listing_id: string
  kind: 'update' | 'affiliate' | 'partnership'
  draft: Record<string, string>
  published: Record<string, string> | null
  status: string
  review_notes: string
  version: number
  updated_at: string
  created_at?: string
  published_at?: string | null
}
export type ListingStatusChip = { label: string; tone: 'live' | 'pending' | 'draft' | 'changes' | 'hidden' }
/** Owner-facing status for a listing: never show the raw database status. */
export function listingStatusChip(
  listing: Pick<WorkspaceListing, 'status' | 'published' | 'review_notes' | 'owner_hidden' | 'awaiting_publish_fee'>,
): ListingStatusChip {
  if (listing.owner_hidden && listing.published) {
    return { label: 'Hidden', tone: 'hidden' }
  }
  if (listing.awaiting_publish_fee && listing.status === 'draft' && !listing.published) {
    return { label: 'Awaiting payment', tone: 'draft' }
  }
  if (listing.status === 'rejected' || (listing.status === 'pending' && listing.review_notes?.trim())) {
    return { label: 'Changes requested', tone: 'changes' }
  }
  if (listing.status === 'pending' && listing.published) return { label: 'Live · Update in review', tone: 'pending' }
  if (listing.status === 'pending') return { label: 'In review', tone: 'pending' }
  if (listing.published && listing.status === 'approved') return { label: 'Live', tone: 'live' }
  if (listing.published) return { label: 'Live · Unsubmitted changes', tone: 'draft' }
  return { label: 'Draft', tone: 'draft' }
}
export const emptyListing: ListingPayload = {
  title: '',
  description: '',
  website: '',
  category: '',
  location: '',
  special_offer: '',
  image: '',
  screenshot: '',
}
export const textField = (form: FormData, key: string) => String(form.get(key) || '').trim()
export function workspaceError(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message)
  return 'Could not save your changes. Please try again.'
}
export async function loadWorkspace(client: SupabaseClient, review = false) {
  const {
    data: { user },
    error,
  } = await client.auth.getUser()
  if (error || !user) throw new Error('Sign in to manage your directory entries.')
  let listingQuery = client.from('directory_managed_listings').select('*').order('created_at', { ascending: false })
  let postQuery = client.from('directory_owner_posts').select('*').order('updated_at', { ascending: false })
  if (!review) {
    listingQuery = listingQuery.eq('owner_id', user.id)
    postQuery = postQuery.eq('owner_id', user.id)
  }
  const [listings, posts] = await Promise.all([listingQuery, postQuery])
  if (listings.error || posts.error) throw new Error('Could not load directory management. Please try again shortly.')
  return { listings: listings.data as WorkspaceListing[], posts: posts.data as WorkspacePost[] }
}
export async function uploadListingLogo(client: SupabaseClient, ownerId: string, value: FormDataEntryValue | null): Promise<string | null> {
  if (!(value instanceof File) || !value.size) return null
  if (value.size > LISTING_LOGO_INPUT_MAX_BYTES) throw new Error('That image is too large. Use one under 10 MB.')
  const bytes = new Uint8Array(await value.arrayBuffer())
  // Trust magic bytes only. Client converts PNG/JPG/SVG → WebP before submit.
  if (sniffListingLogoKind(bytes) !== 'webp' || !isWebpLogoBytes(bytes)) {
    throw new Error('Use a PNG, JPG, WebP or SVG image.')
  }
  if (bytes.byteLength > LISTING_LOGO_UPLOAD_MAX_BYTES) throw new Error('Logo must be under 2 MB.')
  const path = `${ownerId}/${crypto.randomUUID()}.webp`
  const { error } = await client.storage.from('directory-owner-logos').upload(path, bytes, { contentType: 'image/webp', upsert: false })
  if (error) throw new Error('Logo upload failed. Please try again.')
  return `storage://${path}`
}

/** Same bucket/path rules as logos; client converts PNG/JPG/WebP → card-aspect WebP first. */
export async function uploadListingScreenshot(
  client: SupabaseClient,
  ownerId: string,
  value: FormDataEntryValue | null,
): Promise<string | null> {
  if (!(value instanceof File) || !value.size) return null
  if (value.size > LISTING_SCREENSHOT_INPUT_MAX_BYTES) throw new Error('That image is too large. Use one under 10 MB.')
  const bytes = new Uint8Array(await value.arrayBuffer())
  if (sniffListingScreenshotKind(bytes) !== 'webp' || !isWebpScreenshotBytes(bytes)) {
    throw new Error('Use a PNG, JPG or WebP image.')
  }
  if (bytes.byteLength > LISTING_SCREENSHOT_UPLOAD_MAX_BYTES) throw new Error('Screenshot must be under 2 MB.')
  const path = `${ownerId}/${crypto.randomUUID()}.webp`
  const { error } = await client.storage.from('directory-owner-logos').upload(path, bytes, { contentType: 'image/webp', upsert: false })
  if (error) throw new Error('Screenshot upload failed. Please try again.')
  return `storage://${path}`
}
