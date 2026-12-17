import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { requireWorkerSecret } from '~/utils/directory-vote-secrets'
import { bindRequesterEmail, validatePartnershipIntroPayload } from '~/utils/directory-partnership'
import { submitPartnershipIntro } from '~/utils/directory-partnership-intro'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return json({ error: 'Invalid request origin.' }, 403)
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json({ error: 'Invalid request.' }, 400)
  }

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in to request an intro.' }, 401)

  const { data: isMember, error: memberError } = await supabase.rpc('directory_is_member')
  if (memberError) {
    console.error('[partnership-intro] membership check failed', { message: memberError.message })
    return json({ error: 'Intro requests are temporarily unavailable.' }, 503)
  }
  if (!isMember) {
    return json({ error: 'Partnership intros are for Nomad Directory members.' }, 403)
  }

  const requesterEmail = bindRequesterEmail(user.email)
  if (!requesterEmail) return json({ error: 'Your account needs a valid email to request an intro.' }, 400)

  let raw: unknown
  try {
    const body = await request.text()
    if (body.length > 8192) return json({ error: 'Invalid request.' }, 400)
    raw = JSON.parse(body)
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const validated = validatePartnershipIntroPayload(raw)
  if (!validated.ok) {
    // Honeypot trips return generic success with no mail side-effects.
    if (validated.status === 200 && !validated.error) return json({ ok: true })
    return json({ error: validated.error }, validated.status)
  }

  try {
    requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')
    requireWorkerSecret('DIRECTORY_IP_HASH_SALT')
  } catch {
    return json({ error: 'Intro requests are temporarily unavailable.' }, 503)
  }

  const result = await submitPartnershipIntro(request, validated.payload, {
    requesterUserId: user.id,
    requesterEmail,
    origin: url.origin,
  })
  if (!result.ok) return json({ error: result.error }, result.status)
  return json({ ok: true })
}
