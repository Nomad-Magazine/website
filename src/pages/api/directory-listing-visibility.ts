import type { APIRoute } from 'astro'
import { getSecret } from 'astro:env/server'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { notifyAdminListingVisibility } from '~/utils/directory-console-notify'
import {
  assertListingVisibilityAction,
  listingTitleForVisibility,
  parseVisibilityAction,
  type VisibilityListing,
} from '~/utils/directory-listing-visibility'
import { isSponsorshipActive, type DirectorySponsorship } from '~/utils/directory-sponsorship'
import { cancelBoostSubscriptionAtPeriodEnd } from '~/utils/directory-sponsorship-cancel'
import { setListingPublishedById } from '~/utils/smartsuite-directory'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  let body: { listing_id?: unknown; action?: unknown; version?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const action = parseVisibilityAction(body.action)
  const version = typeof body.version === 'number' && Number.isInteger(body.version) ? body.version : null
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId) || !action || version === null) {
    return json({ error: 'Invalid visibility request.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to manage your listing.' }, 401)

  const { data: listingRow, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, legacy_id, draft, published, status, version, owner_hidden')
    .eq('id', listingId)
    .maybeSingle()

  if (listingError) {
    console.error('[DIRECTORY] visibility load failed', listingId, listingError)
    return json({ error: 'Could not load listing.' }, 503)
  }

  const listing = listingRow as VisibilityListing | null
  const gate = assertListingVisibilityAction(listing, user.id, action)
  if (!gate.ok) return json({ error: gate.error }, gate.status)
  if (gate.listing.version !== version) {
    return json({ error: 'Listing changed in another tab. Reload and try again.' }, 409)
  }

  const hide = action === 'hide'
  const { error: rpcError } = await supabase.rpc('directory_set_listing_hidden', {
    p_id: listingId,
    p_hidden: hide,
    p_version: version,
  })
  if (rpcError) {
    console.error('[DIRECTORY] visibility RPC failed', listingId, action, rpcError)
    return json({ error: rpcError.message || 'Could not update listing visibility.' }, 400)
  }

  let smartSuiteOk = true
  if (gate.listing.legacy_id) {
    const sync = await setListingPublishedById(gate.listing.legacy_id, !hide)
    if (!sync.ok) {
      smartSuiteOk = false
      console.error('[DIRECTORY] SmartSuite visibility sync failed', listingId, gate.listing.legacy_id, sync.error)
    }
  }

  let boostNotice: string | undefined
  if (hide) {
    const { data: sponsorship } = await supabase
      .from('directory_sponsorships')
      .select('status, current_period_end, stripe_subscription_id')
      .eq('listing_id', listingId)
      .maybeSingle()

    const stripeKey = getSecret('STRIPE_SECRET_KEY')
    const cancel = await cancelBoostSubscriptionAtPeriodEnd({
      sponsorship: sponsorship as Pick<DirectorySponsorship, 'status' | 'current_period_end' | 'stripe_subscription_id'> | null,
      stripeSecretKey: stripeKey && !/_PLACEHOLDER$/i.test(stripeKey) ? stripeKey : undefined,
      listingId,
    })
    boostNotice = cancel.notice
    if (cancel.canceled || (sponsorship && isSponsorshipActive(sponsorship as DirectorySponsorship))) {
      boostNotice =
        boostNotice ||
        'Your Boost sponsorship will end at the current billing period. You can Boost again after you show the listing.'
    }
  }

  const title = listingTitleForVisibility(gate.listing)
  void notifyAdminListingVisibility({
    title,
    action,
    origin: url.origin,
    ownerEmail: user.email || undefined,
    note: boostNotice,
  })

  return json({
    ok: true,
    action,
    owner_hidden: hide,
    smartsuite_synced: smartSuiteOk,
    boost_notice: boostNotice || null,
  })
}
