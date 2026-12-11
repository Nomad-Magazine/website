import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  SponsorshipCheckoutError,
  createDirectorySponsorshipCheckoutSession,
} from '~/utils/directory-sponsorship-checkout-shared'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

const UUID_RE = /^[0-9a-f-]{36}$/i

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  let body: { listing_id?: unknown; plan?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : ''
  const plan = body.plan === 'yearly' ? 'yearly' : body.plan === 'monthly' ? 'monthly' : null
  if (!listingId || !UUID_RE.test(listingId) || !plan) return json({ error: 'Choose a listing and billing period.' }, 400)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to sponsor a listing.' }, 401)

  const { data: listing, error: listingError } = await supabase
    .from('directory_managed_listings')
    .select('id, owner_id, published, status')
    .eq('id', listingId)
    .maybeSingle()
  if (listingError || !listing || listing.owner_id !== user.id) return json({ error: 'Listing unavailable.' }, 403)
  if (!listing.published || listing.status !== 'approved') return json({ error: 'Only published listings can be sponsored.' }, 400)

  const { data: priorBilling } = await supabase
    .from('directory_sponsorships')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .not('stripe_customer_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  try {
    const checkoutUrl = await createDirectorySponsorshipCheckoutSession({
      listingUuid: listing.id,
      ownerUserId: user.id,
      plan,
      siteOrigin: url.origin,
      successUrl: `${url.origin}/console/boost/?success=1`,
      cancelUrl: `${url.origin}/console/boost/?canceled=1`,
      customerEmail: user.email,
      stripeCustomerId: priorBilling?.stripe_customer_id ?? null,
    })
    return json({ url: checkoutUrl })
  } catch (error) {
    if (error instanceof SponsorshipCheckoutError) return json({ error: error.message }, error.status)
    return json({ error: 'Checkout could not be started.' }, 503)
  }
}