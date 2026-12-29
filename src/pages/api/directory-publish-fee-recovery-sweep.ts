import type { APIRoute } from 'astro'
import { env } from 'cloudflare:workers'
import { runPublishFeeRecoverySweep } from '~/utils/directory-publish-fee-recovery-send'
import { requireWorkerSecret } from '~/utils/directory-vote-secrets'

export const prerender = false

function cronSecretOk(request: Request): boolean {
  const configured = String(
    (env as unknown as Record<string, string | undefined>).DIRECTORY_CRON_SECRET || '',
  ).trim()
  if (!configured || /_PLACEHOLDER$/i.test(configured)) return false
  const header = request.headers.get('authorization') || ''
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  const alt = request.headers.get('x-cron-secret')?.trim() || ''
  return bearer === configured || alt === configured
}

/** Secured ops endpoint (Bearer DIRECTORY_CRON_SECRET). Cron also runs via Worker scheduled(). */
export const POST: APIRoute = async ({ request }) => {
  if (!cronSecretOk(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')
    const result = await runPublishFeeRecoverySweep()
    return Response.json({ ok: true, ...result })
  } catch (error) {
    console.error('[publish-fee-recovery] sweep API failed', error)
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'sweep_failed' },
      { status: 500 },
    )
  }
}
