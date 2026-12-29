import type { APIRoute } from 'astro'
import { env } from 'cloudflare:workers'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import {
  FEATURED_PROFILE_LIMITS,
  normalizeFeaturedProfile,
  reconcileFeaturedScreenshots,
  validateFeaturedProfile,
  type FeaturedProfilePayload,
} from '~/utils/directory-featured-profile'
import {
  findFeaturedProfileByListingId,
  rowToFeaturedProfilePayload,
  updateFeaturedProfile,
} from '~/utils/directory-featured-profile-store'
import { uploadListingLogo, textField, workspaceError } from '~/utils/directory-workspace'
import { directoryImageUrl } from '~/utils/directory-public'
import { serviceClient } from '~/utils/directory-vote-cast'
import { PUBLISH_FEE_COPY, readPublishFeeTiersEnabledFromEnv } from '~/utils/directory-publish-fee'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

async function assertOwnerFeaturedAccess(
  listingId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  // Deploy-before-migration: never SELECT publish_tier while Test 5 is off.
  if (!readPublishFeeTiersEnabledFromEnv(env as unknown as Record<string, string | undefined>)) {
    return { ok: false, error: 'Featured Profile is not available right now.', status: 404 }
  }
  const { data: listing, error } = await serviceClient()
    .from('directory_managed_listings')
    .select('id, owner_id, publish_tier')
    .eq('id', listingId)
    .maybeSingle()
  if (error || !listing) return { ok: false, error: 'Listing unavailable.', status: 404 }
  if (listing.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  if (listing.publish_tier !== 'featured_profile') {
    return {
      ok: false,
      error: `Featured Profile is unlocked only after a verified ${PUBLISH_FEE_COPY.tierFeaturedPrice} payment.`,
      status: 403,
    }
  }
  const profile = await findFeaturedProfileByListingId(listingId)
  if (!profile) {
    return { ok: false, error: 'Featured Profile is not ready yet. Refresh in a moment.', status: 409 }
  }
  if (profile.owner_id !== userId) return { ok: false, error: 'Listing unavailable.', status: 403 }
  return { ok: true }
}

function parseProfileFromForm(form: FormData): FeaturedProfilePayload {
  const features = [1, 2, 3].map((i) => textField(form, `feature_${i}`))
  const faqs: FeaturedProfilePayload['faqs'] = []
  for (let i = 1; i <= FEATURED_PROFILE_LIMITS.faqMax; i++) {
    const question = textField(form, `faq_${i}_question`)
    const answer = textField(form, `faq_${i}_answer`)
    if (question || answer) faqs.push({ question, answer })
  }
  let screenshots: string[] = []
  const screenshotsRaw = textField(form, 'screenshots_json')
  if (screenshotsRaw) {
    try {
      const parsed = JSON.parse(screenshotsRaw)
      if (Array.isArray(parsed)) screenshots = parsed.map((s) => String(s || '').trim()).filter(Boolean)
    } catch {
      screenshots = []
    }
  }
  return normalizeFeaturedProfile({
    body: textField(form, 'body'),
    pricing_model: textField(form, 'pricing_model'),
    best_for: textField(form, 'best_for'),
    features,
    faqs,
    screenshots,
  })
}

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const listingId = url.searchParams.get('listing_id')?.trim() || ''
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) {
    return json({ error: 'Choose a listing.' }, 400)
  }
  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to edit your Featured Profile.' }, 401)

  const access = await assertOwnerFeaturedAccess(listingId, user.id)
  if (!access.ok) return json({ error: access.error }, access.status)

  const row = await findFeaturedProfileByListingId(listingId)
  if (!row) return json({ error: 'Profile not found.' }, 404)
  const profile = rowToFeaturedProfilePayload(row)
  return json({
    ok: true,
    listing_id: listingId,
    profile,
    profile_complete: row.profile_complete,
    status: row.status,
    has_published: Boolean(row.published),
    screenshot_urls: profile.screenshots.map((s) => directoryImageUrl(s)),
  })
}

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to edit your Featured Profile.' }, 401)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const listingId = textField(form, 'listing_id')
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) {
    return json({ error: 'Choose a listing.' }, 400)
  }

  const access = await assertOwnerFeaturedAccess(listingId, user.id)
  if (!access.ok) return json({ error: access.error }, access.status)

  const existingRow = await findFeaturedProfileByListingId(listingId)
  if (!existingRow) return json({ error: 'Featured Profile is not ready yet.' }, 409)
  const existingProfile = rowToFeaturedProfilePayload(existingRow)

  const profile = parseProfileFromForm(form)
  const strict = textField(form, 'strict') === '1'

  // Optional new screenshot uploads (WebP via same logo pipeline) — only trusted new paths.
  const uploaded: string[] = []
  for (let i = 0; i < FEATURED_PROFILE_LIMITS.screenshotMax; i++) {
    const file = form.get(`screenshot_${i}`)
    if (!(file instanceof File) || !file.size) continue
    try {
      const path = await uploadListingLogo(supabase, user.id, file)
      if (path) uploaded.push(path)
    } catch (err) {
      return json({ error: workspaceError(err) }, 400)
    }
  }
  profile.screenshots = reconcileFeaturedScreenshots({
    existing: existingProfile.screenshots,
    requested: profile.screenshots,
    uploaded,
  })

  const recheck = validateFeaturedProfile(profile, { strict })
  if (Object.keys(recheck).length) {
    return json({ error: Object.values(recheck)[0], errors: recheck }, 400)
  }

  try {
    const row = await updateFeaturedProfile({
      listingId,
      ownerId: user.id,
      profile,
    })
    const saved = rowToFeaturedProfilePayload(row)
    return json({
      ok: true,
      listing_id: listingId,
      profile: saved,
      profile_complete: row.profile_complete,
      status: row.status,
      has_published: Boolean(row.published),
      screenshot_urls: saved.screenshots.map((s) => directoryImageUrl(s)),
      review_queued: row.status === 'pending',
    })
  } catch (err) {
    return json({ error: workspaceError(err) }, 400)
  }
}
