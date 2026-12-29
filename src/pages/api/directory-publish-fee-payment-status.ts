import type { APIRoute } from 'astro'
import Stripe from 'stripe'
import { getSecret } from 'astro:env/server'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { checkoutSessionPaymentConfirmed } from '~/utils/directory-boost-checkout'
import {
  BASIC_PUBLISH_TIER,
  checkoutSessionMatchesPublishFeeOwner,
  FEATURED_PROFILE_PRODUCT_TIER,
  isPublishTierId,
  orderPublishTierId,
  publishTiersAmountCents,
} from '~/utils/directory-publish-fee'
import { findPublishFeeOrderBySessionId } from '~/utils/directory-publish-fee-store'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

function tierFromVerifiedSession(session: Stripe.Checkout.Session): string {
  const raw = String(session.metadata?.publish_tier || '').trim()
  if (isPublishTierId(raw)) return raw
  const amount =
    typeof session.amount_total === 'number' && session.amount_total > 0 ? session.amount_total : 0
  if (amount >= publishTiersAmountCents(FEATURED_PROFILE_PRODUCT_TIER)) {
    return FEATURED_PROFILE_PRODUCT_TIER
  }
  return BASIC_PUBLISH_TIER
}

/** Verify a publish-fee Checkout session after return from Stripe. */
export const GET: APIRoute = async ({ request, cookies, url }) => {
  const sessionId = url.searchParams.get('session_id')?.trim() || ''
  const listingId = url.searchParams.get('listing_id')?.trim() || ''
  if (!sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) return json({ confirmed: false, error: 'Missing session.' }, 400)
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) return json({ confirmed: false, error: 'Missing listing.' }, 400)

  const stripeSecretKey = getSecret('STRIPE_SECRET_KEY')
  if (!stripeSecretKey) return json({ confirmed: false, error: 'Checkout is not configured.' }, 503)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ confirmed: false, error: 'Sign in required.' }, 401)

  try {
    const stripe = new Stripe(stripeSecretKey, { apiVersion: '2026-02-25.clover' })
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    if (!checkoutSessionMatchesPublishFeeOwner(session, user.id, listingId)) {
      return json({ confirmed: false, error: 'Session mismatch.' }, 403)
    }
    const confirmed = checkoutSessionPaymentConfirmed(session)
    // Prefer the paid order row (authoritative after webhook); fall back to verified Stripe session.
    let publishTier = tierFromVerifiedSession(session)
    try {
      const order = await findPublishFeeOrderBySessionId(sessionId)
      if (order && order.status === 'paid') {
        publishTier = orderPublishTierId(order)
      } else if (order && order.status !== 'paid') {
        // Refunded / non-paid order: do not treat as featured unlock for the success UI.
        publishTier = BASIC_PUBLISH_TIER
      }
    } catch {
      /* order lookup optional — Stripe session still verified */
    }
    return json({
      confirmed,
      payment_status: session.payment_status ?? null,
      status: session.status ?? null,
      category: session.metadata?.category || null,
      publish_tier: publishTier,
    })
  } catch (error) {
    return json(
      {
        confirmed: false,
        error: error instanceof Error ? error.message : 'Could not verify payment.',
      },
      502,
    )
  }
}
