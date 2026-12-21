#!/usr/bin/env node
/**
 * Capture admin Sponsorships before/after screenshots.
 *
 * Usage:
 *   bun scripts/capture-admin-sponsorships-pr.mjs --phase=before
 *   bun scripts/capture-admin-sponsorships-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/admin-sponsorships-manual')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3032)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const OWNER = '00000000-0000-4000-8000-000000000042'
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'
const LISTING = '10000000-0000-4000-8000-000000000301'
const STRIPE_LISTING = '10000000-0000-4000-8000-000000000303'
const MANUAL_ID = '20000000-0000-4000-8000-000000000401'
const CRUISE_LISTING = '10000000-0000-4000-8000-000000000305'
const CRUISE_MANUAL = '20000000-0000-4000-8000-000000000405'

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
  email_confirmed_at: '2026-01-01T00:00:00Z',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}

const publishedListings = [
  {
    id: LISTING,
    owner_id: OWNER,
    legacy_id: null,
    draft: {
      title: 'Atlas eSIM',
      description: 'Global connectivity',
      website: 'https://example.com/atlas/',
      category: 'eSIM',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Atlas eSIM',
      description: 'Global connectivity',
      website: 'https://example.com/atlas/',
      category: 'eSIM',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    version: 1,
    owner_hidden: false,
    updated_at: '2026-12-01T10:00:00Z',
    created_at: '2026-11-01T10:00:00Z',
  },
  {
    id: CRUISE_LISTING,
    owner_id: OWNER,
    legacy_id: null,
    draft: {
      title: 'Nomad Cruise',
      description: 'Community cruises for remote workers.',
      website: 'https://example.com/nomadcruise/',
      category: 'Community',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Nomad Cruise',
      description: 'Community cruises for remote workers.',
      website: 'https://example.com/nomadcruise/',
      category: 'Community',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    version: 1,
    owner_hidden: false,
    updated_at: '2026-12-18T10:00:00Z',
    created_at: '2026-01-01T10:00:00Z',
  },
  {
    id: STRIPE_LISTING,
    owner_id: OWNER,
    legacy_id: null,
    draft: {
      title: 'Nord Desk',
      description: 'Coworking',
      website: 'https://example.com/nord/',
      category: 'Coworking',
      location: 'Berlin',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Nord Desk',
      description: 'Coworking',
      website: 'https://example.com/nord/',
      category: 'Coworking',
      location: 'Berlin',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    version: 1,
    owner_hidden: false,
    updated_at: '2026-12-05T10:00:00Z',
    created_at: '2026-10-01T10:00:00Z',
  },
]

const manualRows =
  phase === 'after'
    ? [
        {
          id: CRUISE_MANUAL,
          listing_id: CRUISE_LISTING,
          legacy_id: null,
          starts_at: '2026-12-01T00:00:00.000Z',
          ends_at: '2027-03-31T23:59:59.999Z',
          note: 'Partner placement',
          badge_label: 'Featured',
          ended_at: null,
          created_by: ADMIN,
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
        },
        {
          id: MANUAL_ID,
          listing_id: LISTING,
          legacy_id: null,
          starts_at: '2026-12-10T00:00:00.000Z',
          ends_at: '2027-01-10T23:59:59.999Z',
          note: 'Comp for partner launch',
          badge_label: 'Partner',
          ended_at: null,
          created_by: ADMIN,
          created_at: '2026-12-10T10:00:00.000Z',
          updated_at: '2026-12-10T10:00:00.000Z',
        },
      ]
    : []

const stripeRows =
  phase === 'after'
    ? [
        {
          listing_id: STRIPE_LISTING,
          user_id: OWNER,
          stripe_customer_id: 'cus_test',
          stripe_subscription_id: 'sub_test',
          status: 'active',
          current_period_end: '2027-01-15T00:00:00.000Z',
          plan: 'monthly',
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      ]
    : []

const featuredOptions = [
  {
    option_key: `managed:${CRUISE_LISTING}`,
    managed_id: CRUISE_LISTING,
    legacy_id: null,
    title: 'Nomad Cruise',
    category: 'Community',
    source: 'managed',
  },
  {
    option_key: `managed:${LISTING}`,
    managed_id: LISTING,
    legacy_id: null,
    title: 'Atlas eSIM',
    category: 'eSIM',
    source: 'managed',
  },
  {
    option_key: `managed:${STRIPE_LISTING}`,
    managed_id: STRIPE_LISTING,
    legacy_id: null,
    title: 'Nord Desk',
    category: 'Coworking',
    source: 'managed',
  },
]

const usersById = new Map([
  [ADMIN, fixtureUser],
  [OWNER, ownerUser],
])

function sessionToken() {
  const t = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({ sub: ADMIN, aud: 'authenticated', role: 'authenticated', iat: t, exp: t + 7200 }),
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
    const is = op.match(/^is\.(.+)$/)
    if (is) {
      const wantNull = is[1] === 'null'
      out = out.filter((row) => (row[key] == null) === wantNull)
    }
  }
  return out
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
        const token = sessionToken()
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
      if (url.pathname === '/rest/v1/rpc/directory_admin_featured_listing_options') {
        res.end(JSON.stringify(phase === 'after' ? featuredOptions : featuredOptions))
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        res.end(JSON.stringify(filterRows(publishedListings, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end(JSON.stringify(stripeRows))
        return
      }
      if (url.pathname === '/rest/v1/directory_manual_sponsorships') {
        if (phase === 'before') {
          res.end('[]')
          return
        }
        res.end(JSON.stringify(filterRows(manualRows, url.searchParams)))
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        res.end('[]')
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

async function waitForServer(url, attempts = 90) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Dev server did not start: ${url}`)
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
  const callback = await fetch(`${base}/auth/callback/?code=fixture-admin-sponsorships`, {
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
    ].join('\n') + '\n',
  )

  dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  try {
    await waitForServer(`${base}/nomad-directory-edit/`)
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : err}\n--- dev log ---\n${log.slice(-4000)}`)
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await login(context)

  const shots = [
    ['desktop', 1280, 1100],
    ['mobile', 390, 1600],
  ]

  for (const [label, width, height] of shots) {
    await page.setViewportSize({ width, height })
    await page.goto(`${base}/console/admin/sponsorships/`, { waitUntil: 'networkidle' })
    await page.locator('h2').first().waitFor({ state: 'visible', timeout: 15000 })
    if (phase === 'after') {
      await page.locator('[data-admin-manual-sponsorships]').waitFor({ state: 'visible', timeout: 15000 })
    }
    const file = path.join(outDir, `${phase}-${label}.png`)
    await page.screenshot({ path: file, fullPage: true })
    files.push(file)
    const artifact = path.join(artifactsDir, `admin-sponsorships-manual-${phase}-${label}.png`)
    await copyFile(file, artifact)
    files.push(artifact)
  }

  await browser.close()
  console.log(JSON.stringify({ phase, files }, null, 2))
} finally {
  if (dev?.pid) {
    try {
      process.kill(-dev.pid, 'SIGTERM')
    } catch {
      try {
        dev.kill('SIGTERM')
      } catch {}
    }
  }
  if (mock) await new Promise((resolve) => mock.close(resolve))
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) {
    try {
      await copyFile(`${devVars}.capture-bak`, devVars)
      await unlink(`${devVars}.capture-bak`)
    } catch {}
  } else {
    try {
      await unlink(devVars)
    } catch {}
  }
}
