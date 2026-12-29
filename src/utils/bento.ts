import { env } from 'cloudflare:workers'

function readEnv(name: 'BENTO_SITE_UUID' | 'BENTO_PUBLISHABLE_KEY' | 'BENTO_SECRET_KEY'): string {
  const fromCf = (env as unknown as Record<string, string | undefined>)[name]
  const fromProcess = typeof process !== 'undefined' ? process.env[name] : undefined
  const value = String(fromCf || fromProcess || '').trim()
  if (!value || value.includes('PLACEHOLDER')) return ''
  return value
}

function bentoAuthHeader(publishableKey: string, secretKey: string): string {
  return `Basic ${Buffer.from(`${publishableKey}:${secretKey}`).toString('base64')}`
}

function bentoCredentials(): {
  siteUuid: string
  publishableKey: string
  secretKey: string
  auth: string
} | null {
  const siteUuid = readEnv('BENTO_SITE_UUID')
  const publishableKey = readEnv('BENTO_PUBLISHABLE_KEY')
  const secretKey = readEnv('BENTO_SECRET_KEY')
  if (!siteUuid || !publishableKey || !secretKey) return null
  return {
    siteUuid,
    publishableKey,
    secretKey,
    auth: bentoAuthHeader(publishableKey, secretKey),
  }
}

export type BentoTransactionalEmail = {
  to: string
  from: string
  subject: string
  html: string
  /** Optional plain-text body when the API accepts it; HTML remains required. */
  text?: string
  transactional?: boolean
}

export type BentoSendResult = {
  ok: boolean
  status?: number
  error?: string
  /** Truncated non-2xx response body for logging (never includes request secrets). */
  body?: string
}

/** Queue a transactional email via Bento `/batch/emails` (copy stays versioned in code). */
export async function sendBentoTransactionalEmail(
  email: BentoTransactionalEmail,
): Promise<BentoSendResult> {
  const creds = bentoCredentials()
  if (!creds) {
    console.error('[BENTO] Missing Bento environment variables')
    return { ok: false, error: 'missing_config' }
  }

  const to = email.to.trim().toLowerCase()
  const from = email.from.trim()
  if (!to || !from || !email.subject.trim() || !email.html.trim()) {
    return { ok: false, error: 'invalid_payload' }
  }

  const payload: Record<string, unknown> = {
    to,
    from,
    subject: email.subject,
    html_body: email.html,
    transactional: email.transactional !== false,
  }
  if (email.text?.trim()) payload.text_body = email.text.trim()

  try {
    const response = await fetch(
      `https://app.bentonow.com/api/v1/batch/emails?site_uuid=${encodeURIComponent(creds.siteUuid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: creds.auth,
          'User-Agent': 'Nomad-Magazine-API/1.0',
        },
        body: JSON.stringify({ emails: [payload] }),
      },
    )
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      const truncated = body.slice(0, 500)
      console.error('[BENTO] Transactional email failed', response.status, truncated)
      return {
        ok: false,
        status: response.status,
        error: 'bento_email_error',
        body: truncated || undefined,
      }
    }
    return { ok: true, status: response.status }
  } catch (error) {
    console.error('[BENTO] Transactional email network error', error)
    return { ok: false, error: 'network_error' }
  }
}

/** Fire a Bento analytics/automation event (does not send email by itself). */
export async function trackBentoEvent(options: {
  email: string
  type: string
  fields?: Record<string, string>
  details?: Record<string, unknown>
}): Promise<BentoSendResult> {
  const creds = bentoCredentials()
  if (!creds) {
    console.error('[BENTO] Missing Bento environment variables')
    return { ok: false, error: 'missing_config' }
  }

  const email = options.email.trim().toLowerCase()
  if (!email || !options.type.trim()) return { ok: false, error: 'invalid_payload' }

  const event: Record<string, unknown> = {
    email,
    type: options.type,
  }
  if (options.fields && Object.keys(options.fields).length) event.fields = options.fields
  if (options.details && Object.keys(options.details).length) event.details = options.details

  try {
    const response = await fetch(
      `https://app.bentonow.com/api/v1/batch/events?site_uuid=${encodeURIComponent(creds.siteUuid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: creds.auth,
          'User-Agent': 'Nomad-Magazine-API/1.0',
        },
        body: JSON.stringify({ events: [event] }),
      },
    )
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      console.error('[BENTO] Event failed', response.status, body.slice(0, 300))
      return { ok: false, status: response.status, error: 'bento_event_error' }
    }
    return { ok: true, status: response.status }
  } catch (error) {
    console.error('[BENTO] Event network error', error)
    return { ok: false, error: 'network_error' }
  }
}

export async function subscribeToNewsletter(options: {
  email: string
  firstName?: string
  tags?: string
  eventType?: string
  fields?: Record<string, string>
}): Promise<boolean> {
  const email = options.email.trim().toLowerCase()
  if (!email) return false

  const siteUuid = readEnv('BENTO_SITE_UUID')
  const publishableKey = readEnv('BENTO_PUBLISHABLE_KEY')
  const secretKey = readEnv('BENTO_SECRET_KEY')

  if (!siteUuid || !publishableKey || !secretKey) {
    console.error('[BENTO] Missing Bento environment variables')
    return false
  }

  const auth = bentoAuthHeader(publishableKey, secretKey)
  const eventType = options.eventType || '$subscribe_newsletter'
  const tags = options.tags || 'Nomad_directory_form'
  const fields = { ...(options.fields || {}) }
  if (options.firstName?.trim()) fields.first_name = options.firstName.trim()

  try {
    const eventRes = await fetch(
      `https://app.bentonow.com/api/v1/batch/events?site_uuid=${encodeURIComponent(siteUuid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: auth,
          'User-Agent': 'Nomad-Magazine-API/1.0',
        },
        body: JSON.stringify({
          events: [{ email, type: eventType, fields }],
        }),
      },
    )
    if (!eventRes.ok) {
      console.error('[BENTO] Event failed', eventRes.status, await eventRes.text().catch(() => ''))
      return false
    }

    const subscriber: Record<string, string> = { email, tags }
    if (fields.first_name) subscriber.first_name = fields.first_name

    const subRes = await fetch(
      `https://app.bentonow.com/api/v1/batch/subscribers?site_uuid=${encodeURIComponent(siteUuid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: auth,
          'User-Agent': 'Nomad-Magazine-API/1.0',
        },
        body: JSON.stringify({ subscribers: [subscriber] }),
      },
    )
    if (!subRes.ok) {
      console.error('[BENTO] Subscriber import failed', subRes.status, await subRes.text().catch(() => ''))
      return false
    }

    return true
  } catch (error) {
    console.error('[BENTO] Subscribe error', error)
    return false
  }
}
