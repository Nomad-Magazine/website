import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Invalid request.' }, 400)

  const supabase = createSupabaseServerClient(request, cookies)
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Sign in required.' }, 401)

  let body: { action?: unknown; ids?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const action = body.action === 'mark_all' ? 'mark_all' : body.action === 'mark_read' ? 'mark_read' : null
  if (!action) return json({ error: 'Unknown action.' }, 400)

  const readAt = new Date().toISOString()
  let query = supabase
    .from('directory_owner_notifications')
    .update({ read_at: readAt })
    .eq('user_id', user.id)
    .is('read_at', null)

  if (action === 'mark_read') {
    const ids = Array.isArray(body.ids)
      ? body.ids.filter(
          (id): id is string =>
            typeof id === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id),
        )
      : []
    if (!ids.length) return json({ ok: true, updated: 0 })
    query = query.in('id', ids)
  }

  const { error } = await query
  if (error) {
    console.error('[directory-notifications] mark read failed', { message: error.message })
    return json({ error: 'Unable to update notifications.' }, 500)
  }
  return json({ ok: true })
}
