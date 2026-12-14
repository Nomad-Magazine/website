import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { ADD_LISTING_BOOST_PLANS, addListingBoostWaitlistNote } from '~/utils/directory-add-listing'
import { notifyAdminBoostWaitlist } from '~/utils/directory-console-notify'
import { upsertBoostWaitlistEntry } from '~/utils/directory-boost-waitlist-store'
import { isBoostWaitlistPlan } from '~/utils/directory-boost-waitlist'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

/** Record Boost waitlist interest after sold-out (explicit opt-in only). */
export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  let body: { listing_id?: unknown; preferred_plan?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const preferredPlan = isBoostWaitlistPlan(body.preferred_plan) ? body.preferred_plan : null
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId) || !preferredPlan) {
    return json({ error: 'Missing listing or plan.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user?.email) return json({ error: 'Sign in required.' }, 401)

  const { data: listing, error } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, draft')
    .eq('id', listingId)
    .maybeSingle()
  if (error || !listing || listing.owner_id !== user.id) return json({ error: 'Listing unavailable.' }, 403)

  const draft = listing.draft as { title?: string } | null
  const title = String(draft?.title || '').trim() || 'Your listing'
  const waitlistLine = addListingBoostWaitlistNote(preferredPlan)

  try {
    await upsertBoostWaitlistEntry({
      listingId,
      ownerId: user.id,
      preferredPlan,
    })
  } catch (err) {
    console.error('[directory-waitlist] upsert failed', {
      message: err instanceof Error ? err.message : 'unknown',
    })
    return json({ error: 'Could not join the waitlist.' }, 500)
  }

  await notifyAdminBoostWaitlist({
    title,
    ownerEmail: user.email,
    preferredPlan: `${ADD_LISTING_BOOST_PLANS[preferredPlan].label} (${ADD_LISTING_BOOST_PLANS[preferredPlan].price})`,
    note: waitlistLine,
    origin: url.origin,
  })

  return json({ ok: true })
}
