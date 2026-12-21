#!/usr/bin/env node
/**
 * Capture admin Featured / Sponsored cards before/after screenshots.
 *
 * Usage:
 *   bun scripts/capture-admin-featured-cards-pr.mjs --phase=before
 *   bun scripts/capture-admin-featured-cards-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/admin-featured-cards')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3031)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const OWNER = '00000000-0000-4000-8000-000000000042'
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'
const LISTING = '10000000-0000-4000-8000-000000000301'
const LEGACY_LISTING = '10000000-0000-4000-8000-000000000302'
const LEGACY_ID = '655f34669bac86d0f943d999'
const MANUAL_ID = '20000000-0000-4000-8000-000000000401'
const STRIPE_LISTING = '10000000-0000-4000-8000-000000000303'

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
    contact_first_name: 'Ada',
    contact_last_name: 'Nomad',
    boost_plan: 'free',
    draft: {
      title: 'Atlas eSIM',
      description: 'Global connectivity for remote workers.',
      website: 'https://example.com/atlas/',
      category: 'eSIM',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Atlas eSIM',
      description: 'Global connectivity for remote workers.',
      website: 'https://example.com/atlas/',
      category: 'eSIM',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    review_notes: '',
    version: 1,
    owner_hidden: false,
    updated_at: '2026-12-01T10:00:00Z',
    created_at: '2026-11-01T10:00:00Z',
  },
  {
    id: LEGACY_LISTING,
    owner_id: OWNER,
    legacy_id: LEGACY_ID,
    contact_first_name: 'Bo',
    contact_last_name: 'Harbor',
    boost_plan: 'free',
    draft: {
      title: 'Harbor Coliving',
      description: 'Bright rooms in Lisbon.',
      website: 'https://example.com/harbor/',
      category: 'Coliving',
      location: 'Lisbon',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Harbor Coliving',
      description: 'Bright rooms in Lisbon.',
      website: 'https://example.com/harbor/',
      category: 'Coliving',
      location: 'Lisbon',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    review_notes: '',
    version: 2,
    owner_hidden: false,
    updated_at: '2026-12-10T10:00:00Z',
    created_at: '2025-01-01T10:00:00Z',
  },
  {
    id: STRIPE_LISTING,
    owner_id: OWNER,
    legacy_id: null,
    contact_first_name: 'Cy',
    contact_last_name: 'Boost',
    boost_plan: 'monthly',
    draft: {
      title: 'Nord Desk',
      description: 'Coworking with strong wifi.',
      website: 'https://example.com/nord/',
      category: 'Coworking',
      location: 'Berlin',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Nord Desk',
      description: 'Coworking with strong wifi.',
      website: 'https://example.com/nord/',
      category: 'Coworking',
      location: 'Berlin',
      special_offer: '',
      image: '',
    },
    status: 'approved',
    review_notes: '',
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
          id: MANUAL_ID,
          listing_id: LISTING,
          legacy_id: null,
          starts_at: '2026-12-01T00:00:00.000Z',
          ends_at: '2027-03-31T23:59:59.999Z',
          note: 'Comp for partner launch',
          ended_at: null,
          created_by: ADMIN,
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
        },
      ]
    : []

const stripeRows = [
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

const featuredOptions = [
  {
    option_key: `managed:${LISTING}`,
    managed_id: LISTING,
    legacy_id: null,
    title: 'Atlas eSIM',
    category: 'eSIM',
    source: 'managed',
  },
  {
    option_key: `managed:${LEGACY_LISTING}`,
    managed_id: LEGACY_LISTING,
    legacy_id: LEGACY_ID,
    title: 'Harbor Coliving',
    category: 'Coliving',
    source: 'legacy_managed',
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
    const gt = op.match(/^gt\.(.+)$/)
    if (gt) out = out.filter((row) => String(row[key]) > gt[1])
    const lte = op.match(/^lte\.(.+)$/)
    if (lte) out = out.filter((row) => String(row[key]) <= lte[1])
    const not = op.match(/^not\.is\.(.+)$/)
    if (not) {
      const wantNull = not[1] === 'null'
      out = out.filter((row) => (row[key] == null) !== wantNull)
    }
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
        res.end(JSON.stringify(phase === 'after' ? featuredOptions : []))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_admin_listing_freshness') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        const rows = filterRows(publishedListings, url.searchParams)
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
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end(JSON.stringify(stripeRows))
        return
      }
      if (url.pathname === '/rest/v1/directory_manual_sponsorships') {
        if (phase === 'before') {
          res.statusCode = 404
          res.end(JSON.stringify({ message: 'relation does not exist', code: '42P01' }))
          return
        }
        res.end(JSON.stringify(filterRows(manualRows, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_review_orders') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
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
  const callback = await fetch(`${base}/auth/callback/?code=fixture-admin-featured`, {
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
    await page.goto(`${base}/console/admin/directory/`, { waitUntil: 'networkidle' })
    if (phase === 'after') {
      const section = page.locator('[data-admin-featured-cards]')
      await section.waitFor({ state: 'visible', timeout: 15000 })
      await section.scrollIntoViewIfNeeded()
    } else {
      await page.locator('h2').first().waitFor({ state: 'visible', timeout: 15000 })
    }
    const file = path.join(outDir, `${phase}-${label}.png`)
    await page.screenshot({ path: file, fullPage: true })
    files.push(file)
    const artifact = path.join(artifactsDir, `admin-featured-cards-${phase}-${label}.png`)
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
