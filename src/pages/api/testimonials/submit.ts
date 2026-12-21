import type { APIRoute } from 'astro'
import { validateTestimonialSubmitPayload } from '~/utils/site-testimonials'
import { submitSiteTestimonial } from '~/utils/site-testimonials-server'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request }) => {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return json({ error: 'Invalid request origin.' }, 403)
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json({ error: 'Invalid request.' }, 400)
  }

  let raw: unknown
  try {
    const body = await request.text()
    if (body.length > 12_000) return json({ error: 'Invalid request.' }, 400)
    raw = JSON.parse(body)
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const validated = validateTestimonialSubmitPayload(raw)
  if (!validated.ok) {
    if (validated.status === 200 && !validated.error) return json({ ok: true })
    return json({ error: validated.error }, validated.status)
  }

  const result = await submitSiteTestimonial(request, validated.payload)
  if (!result.ok) return json({ error: result.error }, result.status)
  return json({ ok: true })
}
