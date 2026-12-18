import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  assertListingConfirmAction,
  isListingConfirmId,
  type ConfirmableListing,
} from '~/utils/directory-listing-confirm'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  let body: { listing_id?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  if (!isListingConfirmId(listingId)) return json({ error: 'Invalid confirm request.' }, 400)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to confirm your listing.' }, 401)

  const { data: listingRow, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, legacy_id, published, last_confirmed_at, updated_at, created_at')
    .eq('id', listingId)
    .maybeSingle()

  if (listingError) {
    console.error('[DIRECTORY] confirm load failed', listingId, listingError)
    return json({ error: 'Could not load listing.' }, 503)
  }

  const gate = assertListingConfirmAction(listingRow as ConfirmableListing | null, user.id)
  if (!gate.ok) return json({ error: gate.error }, gate.status)

  const { data: confirmedAt, error: rpcError } = await supabase.rpc('directory_confirm_listing', {
    p_id: listingId,
  })
  if (rpcError) {
    console.error('[DIRECTORY] confirm RPC failed', listingId, rpcError)
    return json({ error: rpcError.message || 'Could not confirm listing.' }, 400)
  }

  return json({
    ok: true,
    listing_id: listingId,
    last_confirmed_at: confirmedAt || new Date().toISOString(),
  })
}
