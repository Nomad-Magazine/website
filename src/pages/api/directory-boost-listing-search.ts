import type { APIRoute } from 'astro'
import { readPublicDirectory } from '~/utils/directory-public'
import type { ListingPayload } from '~/utils/directory-workspace'
import { requireWorkerSecret, workerVoteLimiter } from '~/utils/directory-vote-secrets'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

function normalizeQuery(value: string | null): string {
  return (value ?? '').trim().toLowerCase()
}

export const GET: APIRoute = async ({ request, url }) => {
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) {
    return json({ error: 'Invalid request origin.' }, 403)
  }

  const q = normalizeQuery(url.searchParams.get('q'))
  if (q.length < 2) return json({ items: [] })
  if (q.length > 80) return json({ error: 'Query too long.' }, 400)

  try {
    requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')
  } catch {
    return json({ error: 'Search unavailable.' }, 503)
  }

  const ip = request.headers.get('cf-connecting-ip')
  const limiter = workerVoteLimiter()
  if (limiter) {
    const { success } = await limiter.limit({ key: `boost-search:${ip ?? 'unknown'}` })
    if (!success) return json({ error: 'rate_limited' }, 429)
  }

  try {
    const published = await readPublicDirectory<{ id: string; payload: ListingPayload }>('directory_public_listings')
    const items = published
      .map(({ id, payload }) => ({
        id,
        title: String(payload.title ?? '').trim(),
        category: String(payload.category ?? '').trim(),
      }))
      .filter((row) => row.title.length > 0)
      .filter((row) => {
        const haystack = `${row.title} ${row.category}`.toLowerCase()
        return haystack.includes(q)
      })
      .slice(0, 12)
      .map(({ id, title, category }) => ({ id, title, category }))

    return json({ items })
  } catch {
    return json({ error: 'Search unavailable.' }, 503)
  }
}