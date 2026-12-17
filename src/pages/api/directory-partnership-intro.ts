import type { APIRoute } from 'astro'
import { requireWorkerSecret } from '~/utils/directory-vote-secrets'
import { validatePartnershipIntroPayload } from '~/utils/directory-partnership'
import { submitPartnershipIntro } from '~/utils/directory-partnership-intro'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, url }) => {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return json({ error: 'Invalid request origin.' }, 403)
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json({ error: 'Invalid request.' }, 400)
  }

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
    requireWorkerSecret('TURNSTILE_SECRET_KEY')
  } catch {
    return json({ error: 'Intro requests are temporarily unavailable.' }, 503)
  }

  const result = await submitPartnershipIntro(request, validated.payload, url.origin)
  if (!result.ok) return json({ error: result.error }, result.status)
  return json({ ok: true })
}
