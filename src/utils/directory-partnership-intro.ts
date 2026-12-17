import { env } from 'cloudflare:workers'
import { serviceClient } from './directory-vote-cast'
import { hashClientNetwork } from './directory-vote-network'
import { requireWorkerSecret, workerPartnershipLimiter } from './directory-vote-secrets'
import {
  buildPartnershipIntroEmail,
  introRateLimited,
  type PartnershipIntroPayload,
  type PartnershipInviteType,
} from './directory-partnership'
import {
  applyDirectoryEmailSubject,
  isDirectoryEmailLive,
  resolveConsoleNotificationRecipient,
  type DirectoryEmailEnv,
} from './directory-console-email-routing'

function optionalBinding(key: string): string | undefined {
  const value = (env as unknown as Record<string, string | undefined>)[key]?.trim()
  if (!value || /_PLACEHOLDER$/i.test(value)) return undefined
  return value
}

function emailEnv(): DirectoryEmailEnv {
  return {
    DIRECTORY_EMAIL_MODE: optionalBinding('DIRECTORY_EMAIL_MODE'),
    DIRECTORY_EMAIL_TEST_TO: optionalBinding('DIRECTORY_EMAIL_TEST_TO'),
  }
}

type LivePost = {
  id: string
  owner_id: string
  published: { type?: string; headline?: string } | null
  published_at: string | null
  listing: { published: { title?: string } | null; owner_hidden: boolean | null } | null
}

export async function submitPartnershipIntro(
  request: Request,
  payload: PartnershipIntroPayload,
  options: {
    requesterUserId: string
    requesterEmail: string
    origin?: string
  },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const salt = requireWorkerSecret('DIRECTORY_IP_HASH_SALT')
  requireWorkerSecret('SUPABASE_SERVICE_ROLE_KEY')

  const ip = request.headers.get('cf-connecting-ip')
  const limiter = workerPartnershipLimiter()
  if (limiter) {
    const key = `partnership-intro:${options.requesterUserId || ip || 'unknown'}`
    const { success } = await limiter.limit({ key })
    if (!success) return { ok: false, status: 429, error: 'Too many requests. Please wait a moment and try again.' }
  }

  const ipHash = await hashClientNetwork(request, salt)
  if (!ipHash) return { ok: false, status: 503, error: 'Intro requests are temporarily unavailable.' }

  const client = serviceClient()
  const { data: post, error: postError } = await client
    .from('directory_owner_posts')
    .select('id, owner_id, published, published_at, status, kind, listing:directory_managed_listings!inner(published, owner_hidden)')
    .eq('id', payload.post_id)
    .eq('kind', 'partnership')
    .eq('status', 'approved')
    .maybeSingle()

  if (postError || !post) {
    return { ok: false, status: 404, error: 'This partnership invite is not available.' }
  }

  const row = post as unknown as LivePost
  if (row.owner_id === options.requesterUserId) {
    return { ok: false, status: 403, error: 'You cannot request an intro on your own invite.' }
  }
  if (!row.published || !row.published_at || row.listing?.owner_hidden || !row.listing?.published) {
    return { ok: false, status: 404, error: 'This partnership invite is not available.' }
  }
  const expires = new Date(row.published_at).getTime() + 90 * 24 * 60 * 60 * 1000
  if (expires <= Date.now()) {
    return { ok: false, status: 404, error: 'This partnership invite is not available.' }
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [{ count: ipToday }, { count: emailOnPost }, { count: userToday }] = await Promise.all([
    client
      .from('directory_partnership_intros')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', dayAgo),
    client
      .from('directory_partnership_intros')
      .select('id', { count: 'exact', head: true })
      .eq('post_id', payload.post_id)
      .eq('requester_email', options.requesterEmail),
    client
      .from('directory_partnership_intros')
      .select('id', { count: 'exact', head: true })
      .eq('requester_user_id', options.requesterUserId)
      .gte('created_at', dayAgo),
  ])

  const requesterToday = Math.max(ipToday ?? 0, userToday ?? 0)
  if (introRateLimited({ ipToday: requesterToday, emailOnPost: emailOnPost ?? 0 })) {
    return { ok: false, status: 429, error: 'Too many requests. Please try again tomorrow.' }
  }

  const { error: insertError } = await client.from('directory_partnership_intros').insert({
    post_id: payload.post_id,
    requester_name: payload.name,
    requester_email: options.requesterEmail,
    requester_company: payload.company,
    message: payload.message,
    ip_hash: ipHash,
    requester_user_id: options.requesterUserId,
  })
  if (insertError) {
    console.error('[partnership-intro] insert failed', { message: insertError.message })
    return { ok: false, status: 503, error: 'Could not send your request. Please try again.' }
  }

  const inviteType = (row.published.type === 'affiliate' ? 'affiliate' : 'barter') as PartnershipInviteType
  const headline = String(row.published.headline || 'Partnership invite')
  const listingTitle = String(row.listing.published?.title || 'Your listing')
  const site = (options.origin || 'https://nomad-magazine.com').replace(/\/$/, '')
  const content = buildPartnershipIntroEmail({
    headline,
    listingTitle,
    inviteType,
    requesterName: payload.name,
    requesterEmail: options.requesterEmail,
    requesterCompany: payload.company,
    message: payload.message,
    consoleUrl: `${site}/console/partnerships/`,
  })

  try {
    const { data: ownerData, error: ownerError } = await client.auth.admin.getUserById(row.owner_id)
    if (ownerError || !ownerData.user?.email) {
      console.error('[partnership-intro] owner lookup failed', { code: ownerError?.code })
    } else {
      await sendIntroEmail(ownerData.user.email, options.requesterEmail, content)
    }
  } catch (err) {
    console.error('[partnership-intro] email error', { message: err instanceof Error ? err.message : 'unknown' })
  }

  return { ok: true }
}

async function sendIntroEmail(
  ownerEmail: string,
  replyTo: string,
  content: { subject: string; html: string; text: string },
): Promise<void> {
  const apiKey = optionalBinding('RESEND_API_KEY')
  const from = optionalBinding('DIRECTORY_FROM_EMAIL') ?? 'Valeria at Nomad Magazine <hey@nomad-magazine.com>'
  if (!apiKey) {
    console.error('[partnership-intro] send skipped: RESEND_API_KEY not configured')
    return
  }
  const routing = emailEnv()
  const liveRecipient = isDirectoryEmailLive(routing.DIRECTORY_EMAIL_MODE) ? ownerEmail : ''
  const { to, testMode } = resolveConsoleNotificationRecipient(routing, liveRecipient)
  if (!to) {
    console.error('[partnership-intro] no recipient')
    return
  }
  const subject = applyDirectoryEmailSubject(content.subject, testMode)
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: replyTo,
      subject,
      html: content.html,
      text: content.text,
    }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    console.error('[partnership-intro] resend failed', { status: response.status, detail: body.slice(0, 200) })
  }
}
