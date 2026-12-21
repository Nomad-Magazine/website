import type { APIRoute } from 'astro'
import { getSupabaseConfig } from '~/utils/supabase-config'
import type { ApprovedTestimonial } from '~/utils/site-testimonials'

export const prerender = false

async function fetchApprovedViaRpc(): Promise<ApprovedTestimonial[]> {
  const { url, anonKey } = getSupabaseConfig()
  const response = await fetch(`${url}/rest/v1/rpc/site_testimonials_approved`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    console.error('[site-testimonials] approved rpc failed', response.status, detail)
    throw new Error('unavailable')
  }
  return (await response.json()) as ApprovedTestimonial[]
}

export const GET: APIRoute = async () => {
  try {
    const testimonials = await fetchApprovedViaRpc()
    return Response.json(
      { testimonials },
      {
        headers: {
          'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
          'Access-Control-Allow-Origin': '*',
        },
      },
    )
  } catch {
    return Response.json(
      { testimonials: [] },
      {
        headers: {
          'Cache-Control': 'public, max-age=60',
        },
      },
    )
  }
}
