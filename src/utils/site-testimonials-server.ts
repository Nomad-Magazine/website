import { serviceClient } from './directory-vote-cast'
import { hashClientNetwork } from './directory-vote-network'
import { requireWorkerSecret } from './directory-vote-secrets'
import {
  testimonialRateLimited,
  type ApprovedTestimonial,
  type TestimonialSubmitInput,
} from './site-testimonials'

export async function submitSiteTestimonial(
  request: Request,
  payload: TestimonialSubmitInput,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  try {
    requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')
    requireWorkerSecret('DIRECTORY_IP_HASH_SALT')
  } catch {
    return { ok: false, status: 503, error: 'Testimonials are temporarily unavailable.' }
  }

  const salt = requireWorkerSecret('DIRECTORY_IP_HASH_SALT')
  const ipHash = await hashClientNetwork(request, salt)
  // Local/dev without CF-Connecting-IP still accepts; production always has the header.
  const client = serviceClient()

  if (ipHash) {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count, error: countError } = await client
      .from('site_testimonials')
      .select('id', { count: 'exact', head: true })
      .eq('submitter_ip_hash', ipHash)
      .gte('created_at', dayAgo)
    if (countError) {
      console.error('[site-testimonials] rate count failed', { message: countError.message })
      return { ok: false, status: 503, error: 'Testimonials are temporarily unavailable.' }
    }
    if (testimonialRateLimited(count ?? 0)) {
      return { ok: false, status: 429, error: 'Too many submissions today. Please try again tomorrow.' }
    }
  }

  const { error } = await client.from('site_testimonials').insert({
    author_name: payload.author_name,
    author_role: payload.author_role,
    company_name: payload.company_name,
    author_url: payload.author_url,
    quote: payload.quote,
    status: 'pending',
    submitter_ip_hash: ipHash,
  })

  if (error) {
    console.error('[site-testimonials] insert failed', { message: error.message })
    return { ok: false, status: 503, error: 'Could not save your testimonial. Please try again.' }
  }

  return { ok: true }
}

export async function listApprovedSiteTestimonials(): Promise<ApprovedTestimonial[]> {
  const client = serviceClient()
  const { data, error } = await client.rpc('site_testimonials_approved')
  if (error) throw error
  return (data ?? []) as ApprovedTestimonial[]
}
