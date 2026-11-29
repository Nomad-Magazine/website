import { env } from 'cloudflare:workers'
import { serviceClient } from './directory-vote-cast'
import {
  buildAdminSubmissionEmail,
  buildOwnerApprovalEmail,
  buildOwnerChangesRequestedEmail,
  type ApprovalEmailContent,
} from './directory-console-email'

type ResendResult = { ok: boolean; status?: number; error?: string }

function optionalBinding(key: string): string | undefined {
  const value = (env as unknown as Record<string, string | undefined>)[key]?.trim()
  if (!value || /_PLACEHOLDER$/i.test(value)) return undefined
  return value
}

function siteOrigin(origin?: string): string {
  const trimmed = origin?.trim()
  if (trimmed && /^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, '')
  return 'https://nomad-magazine.com'
}

async function ownerInbox(ownerId: string): Promise<string | null> {
  try {
    const { data, error } = await serviceClient().auth.admin.getUserById(ownerId)
    if (error) {
      console.error('[directory-email] owner lookup failed', { code: error.code ?? error.name })
      return null
    }
    const email = data.user?.email?.trim()
    return email || null
  } catch (err) {
    console.error('[directory-email] owner lookup error', { message: err instanceof Error ? err.message : 'unknown' })
    return null
  }
}

async function sendResend(to: string, content: ApprovalEmailContent): Promise<ResendResult> {
  const apiKey = optionalBinding('RESEND_API_KEY')
  const from = optionalBinding('DIRECTORY_FROM_EMAIL') ?? 'Valeria at Nomad Magazine <hey@nomad-magazine.com>'
  if (!apiKey) {
    console.error('[directory-email] send skipped: RESEND_API_KEY not configured')
    return { ok: false, error: 'missing_api_key' }
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: content.subject,
        html: content.html,
        text: content.text,
      }),
    })
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      console.error('[directory-email] resend failed', { status: response.status, detail: body.slice(0, 200) })
      return { ok: false, status: response.status, error: 'resend_error' }
    }
    return { ok: true, status: response.status }
  } catch (err) {
    console.error('[directory-email] resend network error', { message: err instanceof Error ? err.message : 'unknown' })
    return { ok: false, error: 'network_error' }
  }
}

function safeNotify(run: () => Promise<boolean>): Promise<boolean> {
  return run().catch((err) => {
    console.error('[directory-email] notify error', { message: err instanceof Error ? err.message : 'unknown' })
    return false
  })
}

export function notifyOwnerListingApproved(options: {
  ownerId: string
  title: string
  firstPublish: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
  const to = await ownerInbox(options.ownerId)
  if (!to) return false
  const base = siteOrigin(options.origin)
  const content = buildOwnerApprovalEmail({
    title: options.title,
    firstPublish: options.firstPublish,
    directoryUrl: `${base}/nomad_directory/`,
    consoleUrl: `${base}/console/`,
  })
  const result = await sendResend(to, content)
  return result.ok
  })
}

export function notifyOwnerListingChangesRequested(options: {
  ownerId: string
  title: string
  feedback: string
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
  const to = await ownerInbox(options.ownerId)
  if (!to) return false
  const base = siteOrigin(options.origin)
  const content = buildOwnerChangesRequestedEmail({
    title: options.title,
    feedback: options.feedback,
    consoleUrl: `${base}/console/`,
  })
  const result = await sendResend(to, content)
  return result.ok
  })
}

export function notifyAdminListingSubmitted(options: {
  title: string
  isNewListing: boolean
  origin?: string
}): Promise<boolean> {
  return safeNotify(async () => {
  const to = optionalBinding('DIRECTORY_ADMIN_NOTIFY_EMAIL') ?? 'hey@nomad-magazine.com'
  const base = siteOrigin(options.origin)
  const content = buildAdminSubmissionEmail({
    title: options.title,
    submissionType: options.isNewListing ? 'New listing' : 'Listing edit',
    reviewQueueUrl: `${base}/console/admin/directory/`,
  })
  const result = await sendResend(to, content)
  return result.ok
  })
}