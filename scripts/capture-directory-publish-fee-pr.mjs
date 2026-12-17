#!/usr/bin/env node
/**
 * Real-site screenshots for Test 1 publish fee (gated categories).
 * Stubs only Supabase (+ Stripe checkout status) via a local mock; Astro serves the real app.
 *
 * Usage:
 *   bun scripts/capture-directory-publish-fee-pr.mjs --phase=after
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/directory-publish-fee')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3031)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const OWNER = '00000000-0000-4000-8000-000000000042'
const LISTING_ID = '10000000-0000-4000-8000-000000000301'
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'

const fixtureUser = {
  id: ADMIN,
  email: 'hey@nomadgossip.com',
  aud: 'authenticated',
  role: 'authenticated',
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
}

const ownerUser = {
  id: OWNER,
  email: 'owner@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  email_confirmed_at: '2026-12-17T10:00:00Z',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-17T10:00:00Z',
}

const pendingListing = {
  id: LISTING_ID,
  owner_id: OWNER,
  legacy_id: null,
  contact_first_name: 'Ada',
  contact_last_name: 'Nomad',
  newsletter_opt_in: false,
  boost_plan: 'free',
  draft: {
    title: 'Airalo Nomad eSIM',
    description: 'Global eSIM for digital nomads with instant activation.',
    website: 'https://example.com/',
    category: 'eSim',
    location: 'Remote',
    special_offer: '',
    image: '',
  },
  published: null,
  status: 'pending',
  awaiting_publish_fee: false,
  publish_fee_subject: phase === 'after',
  review_notes: '',
  version: 1,
  updated_at: '2026-12-17T12:00:00Z',
  created_at: '2026-12-17T12:00:00Z',
}

const ownerDraftListing = {
  ...pendingListing,
  id: '10000000-0000-4000-8000-000000000302',
  owner_id: ADMIN,
  status: phase === 'after' ? 'draft' : 'pending',
  awaiting_publish_fee: phase === 'after',
  publish_fee_subject: phase === 'after',
  draft: {
    ...pendingListing.draft,
    title: phase === 'after' ? 'Pay-to-submit eSIM draft' : 'Harbor Desk Coworking',
    category: phase === 'after' ? 'eSim' : 'Coworking',
  },
}

const publishFeeOrder =
  phase === 'after'
    ? {
        id: '20000000-0000-4000-8000-000000000401',
        listing_id: LISTING_ID,
        user_id: OWNER,
        stripe_session_id: 'cs_test_publish_fee',
        payment_intent: 'pi_test_publish_fee',
        amount: 1900,
        currency: 'eur',
        category: 'eSim',
        status: 'paid',
        refund_manual_needed: false,
        refund_manual_note: null,
        created_at: '2026-12-17T12:05:00Z',
        updated_at: '2026-12-17T12:05:00Z',
      }
    : null

const usersById = new Map([
  [ADMIN, fixtureUser],
  [OWNER, ownerUser],
])

function sessionToken(sub = ADMIN) {
  const t = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({ sub, aud: 'authenticated', role: 'authenticated', iat: t, exp: t + 7200 }),
    ).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select' || key === 'limit' || key === 'offset') continue
    const eq = op.match(/^eq\.(.+)$/)
    if (eq) out = out.filter((row) => String(row[key]) === eq[1])
    const neq = op.match(/^neq\.(.+)$/)
    if (neq) out = out.filter((row) => String(row[key]) !== neq[1])
  }
  return out
}

function preferCount(req) {
  return /count=exact/i.test(String(req.headers.prefer || ''))
}

function preferHead(req) {
  const prefer = String(req.headers.prefer || '')
  return /\bhead\b/i.test(prefer) || req.method === 'HEAD'
}

function createMock() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }
    try {
      if (url.pathname === '/auth/v1/otp') {
        res.end('{}')
        return
      }
      if (url.pathname === '/auth/v1/token') {
        const token = sessionToken(ADMIN)
        res.end(
          JSON.stringify({
            access_token: token,
            refresh_token: 'local-refresh',
            expires_in: 7200,
            token_type: 'bearer',
            user: fixtureUser,
          }),
        )
        return
      }
      if (url.pathname === '/auth/v1/user') {
        res.end(JSON.stringify(fixtureUser))
        return
      }
      const adminUserMatch = url.pathname.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/)
      if (adminUserMatch) {
        const user = usersById.get(adminUserMatch[1])
        if (!user) {
          res.statusCode = 404
          res.end(JSON.stringify({ message: 'User not found' }))
          return
        }
        res.end(JSON.stringify({ user }))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_is_admin') {
        res.end('true')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_auto_claim_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        const rows = filterRows([pendingListing, ownerDraftListing], url.searchParams)
        if (preferCount(req)) {
          res.setHeader('Content-Range', `*/${rows.length}`)
          if (preferHead(req)) {
            res.statusCode = 200
            res.end()
            return
          }
        }
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/directory_publish_fee_orders') {
        const rows = publishFeeOrder ? filterRows([publishFeeOrder], url.searchParams) : []
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_review_orders') {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.end('[]')
        return
      }
      // Stripe-ish stubs if the preview accidentally hits them
      if (url.pathname.startsWith('/v1/')) {
        res.statusCode = 200
        res.end(JSON.stringify({ id: 'stub', object: 'checkout.session', payment_status: 'paid', status: 'complete' }))
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: `Unhandled mock route ${req.method} ${url.pathname}` }))
    } catch (error) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(error) }))
    }
  })
}

async function waitForServer(url, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Server did not start: ${url}`)
}

function parseSetCookies(headerValue) {
  if (!headerValue) return []
  const raw = Array.isArray(headerValue) ? headerValue : [headerValue]
  const parts = []
  for (const entry of raw) {
    parts.push(...String(entry).split(/,(?=\s*[^;=]+=[^;])/))
  }
  return parts.map((part) => part.trim()).filter(Boolean)
}

async function login(context) {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const otp = await fetch(loginUrl, {
    method: 'POST',
    headers: {
      Origin: base,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'email=hey%40nomadgossip.com',
    redirect: 'manual',
  })
  if (otp.status >= 400) throw new Error(`Login failed: ${otp.status}`)
  const otpCookies = parseSetCookies(otp.headers.getSetCookie?.() ?? otp.headers.get('set-cookie'))
  try {
    otp.body?.cancel()
  } catch {}
  const cookieHeader = otpCookies.map((c) => c.split(';')[0]).join('; ')
  const callback = await fetch(`${base}/auth/callback/?code=fixture-publish-fee`, {
    method: 'GET',
    headers: cookieHeader ? { Cookie: cookieHeader } : {},
    redirect: 'manual',
  })
  if (callback.status !== 302) {
    const text = await callback.text().catch(() => '')
    throw new Error(`Callback failed: ${callback.status} ${text.slice(0, 200)}`)
  }
  try {
    callback.body?.cancel()
  } catch {}
  const sessionCookies = parseSetCookies(callback.headers.getSetCookie?.() ?? callback.headers.get('set-cookie'))
  const jar = []
  for (const line of [...otpCookies, ...sessionCookies]) {
    const [pair, ...attrs] = line.split(';').map((s) => s.trim())
    const eq = pair.indexOf('=')
    if (eq < 0) continue
    const name = pair.slice(0, eq)
    const value = pair.slice(eq + 1)
    let pathValue = '/'
    let httpOnly = false
    let secure = false
    let sameSite = 'Lax'
    for (const attr of attrs) {
      const lower = attr.toLowerCase()
      if (lower.startsWith('path=')) pathValue = attr.slice(5) || '/'
      else if (lower === 'httponly') httpOnly = true
      else if (lower === 'secure') secure = true
      else if (lower.startsWith('samesite=')) sameSite = attr.slice(9)
    }
    jar.push({
      name,
      value,
      domain: '127.0.0.1',
      path: pathValue.startsWith('/') ? pathValue : `/${pathValue}`,
      httpOnly,
      secure,
      sameSite: sameSite === 'None' ? 'None' : sameSite === 'Strict' ? 'Strict' : 'Lax',
    })
  }
  if (jar.length) await context.addCookies(jar)
}

async function jumpToBoostStep(page, category) {
  await page.goto(`${base}/nomad-directory-add/`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate((cat) => {
    const key = 'nomad-directory-add-v1'
    const payload = {
      values: {
        title: cat === 'eSim' ? 'Airalo Nomad eSIM' : 'Harbor Desk Coworking',
        category: cat,
        website: 'https://example.com/',
        description: 'A listing used for publish-fee PR screenshots.',
        location: 'Remote',
        special_offer: '',
        email: 'owner@example.com',
        contact_first_name: 'Ada',
        contact_last_name: 'Nomad',
        newsletter_opt_in: true,
        boost: 'free',
      },
      step: 3, // boost
      logo: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      sentTo: '',
    }
    localStorage.setItem(key, JSON.stringify(payload))
  }, category)
  await page.reload({ waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForSelector('[data-step="boost"]:not([hidden])', { timeout: 15_000 })
  if (phase === 'after' && category === 'eSim') {
    await page.waitForSelector('[data-publish-fee-notice]:not(.hidden)', { timeout: 10_000 })
  } else {
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-publish-fee-notice]')
      return !el || el.classList.contains('hidden')
    })
  }
}

async function shot(page, name, width, height) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.waitForTimeout(250)
  const file = path.join(outDir, `${phase}-${name}-${width}px.png`)
  const artifact = path.join(artifactsDir, `${phase}-${name}-${width}px.png`)
  await page.screenshot({ path: file, fullPage: false, animations: 'disabled' })
  await copyFile(file, artifact)
  console.log('wrote', file)
  return file
}

let savedDevVars = false
let dev
let mock
const files = []

try {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

  const devVars = path.join(root, '.dev.vars')
  try {
    await readFile(devVars)
    savedDevVars = true
    await copyFile(devVars, `${devVars}.capture-bak`)
  } catch {}
  await writeFile(
    devVars,
    [
      `SUPABASE_URL=http://127.0.0.1:${mockPort}`,
      `SUPABASE_ANON_KEY=${ANON}`,
      `SUPABASE_SERVICE_ROLE_KEY=${SERVICE}`,
      'STRIPE_SECRET_KEY=sk_test_publish_fee_capture',
      // After = fee ON (real test UI). Before = fee OFF (matches main / merge-safe default).
      `DIRECTORY_PUBLISH_FEE_ENABLED=${phase === 'after' ? 'true' : 'false'}`,
    ].join('\n') + '\n',
  )

  // Prefer preview of the built site when dist exists; otherwise fall back to astro dev.
  const usePreview = await readFile(path.join(root, 'dist/client/index.html')).then(() => true).catch(() => false)
  const cmd = usePreview
    ? ['x', 'astro', 'preview', '--port', String(port), '--host', '127.0.0.1']
    : ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1']
  dev = spawn('bun', cmd, {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  try {
    await waitForServer(`${base}/nomad-directory-add/`)
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : err}\n--- server log ---\n${log.slice(-4000)}`)
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()

  // Stub Stripe + payment-status network only (keep same-origin assets).
  await page.route('**/api/directory-publish-fee-payment-status/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ confirmed: true, payment_status: 'paid', status: 'complete', category: 'eSim' }),
    })
  })
  await page.route('**/api/directory-publish-fee-checkout/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_stub', amount_cents: 1900 }),
    })
  })
  await page.route('https://api.stripe.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  // 1–2: gated fee notice vs free category on real add-listing boost step
  await jumpToBoostStep(page, 'eSim')
  files.push(await shot(page, 'gated-fee-notice', 1280, 1000))
  files.push(await shot(page, 'gated-fee-notice', 390, 900))

  await jumpToBoostStep(page, 'Coworking')
  files.push(await shot(page, 'free-category', 1280, 1000))
  files.push(await shot(page, 'free-category', 390, 900))

  // 3: console return / pay state
  await login(context)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 900 : 1000 })
    const response = await page.goto(
      `${base}/console/?publish_fee=canceled&listing_id=${ownerDraftListing.id}`,
      { waitUntil: 'networkidle' },
    )
    if (!response || response.status() >= 500) throw new Error(`console returned ${response?.status()}`)
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.waitForSelector('[data-publish-fee-pay="1"], [data-publish-fee-return]', { timeout: 15_000 }).catch(() => {})
    files.push(await shot(page, 'console-return-state', width, width === 390 ? 900 : 1000))
  }

  // 4: admin paid badge
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 1400 : 1000 })
    const response = await page.goto(`${base}/console/admin/directory/`, { waitUntil: 'networkidle' })
    if (!response || response.status() >= 400) throw new Error(`admin returned ${response?.status()}`)
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.waitForSelector('text=Airalo Nomad eSIM', { timeout: 15_000 })
    if (phase === 'after') {
      await page.waitForSelector('[data-publish-fee="paid"], [data-publish-fee-badge="paid"]', { timeout: 10_000 })
    } else {
      const badgeCount = await page.locator('[data-publish-fee-badge]').count()
      if (badgeCount) throw new Error('Before phase unexpectedly shows publish-fee badge')
    }
    files.push(await shot(page, 'admin-publish-fee-badge', width, width === 390 ? 1400 : 1000))
  }

  await browser.close()
  await writeFile(path.join(outDir, `${phase}-manifest.txt`), `${phase} real-site screenshots\n${files.join('\n')}\n`, 'utf8')
} finally {
  if (dev && !dev.killed) {
    try {
      process.kill(-dev.pid, 'SIGTERM')
    } catch {
      dev.kill('SIGTERM')
    }
  }
  if (mock) await new Promise((r) => mock.close(r))
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}

console.log(JSON.stringify({ phase, outDir, files }, null, 2))
