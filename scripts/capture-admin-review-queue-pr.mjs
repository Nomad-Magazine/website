#!/usr/bin/env node
/**
 * Capture admin review-queue before/after screenshots for sidebar count,
 * admin bell notification, and clickable website links.
 *
 * Usage:
 *   bun scripts/capture-admin-review-queue-pr.mjs --phase=before
 *   bun scripts/capture-admin-review-queue-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/admin-review-queue')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3012)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const ANON = 'local-test-public-key'
const now = Date.now()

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

const pendingListings = [
  {
    id: '10000000-0000-4000-8000-000000000101',
    owner_id: '00000000-0000-4000-8000-000000000002',
    legacy_id: null,
    contact_first_name: 'Harry',
    contact_last_name: 'Lu',
    boost_plan: 'free',
    draft: {
      title: "LET'S GO eSIM",
      description: 'Global eSIM for nomads with instant activation.',
      website: 'https://letsgosim.com/',
      category: 'eSIM',
      location: 'Remote',
      special_offer: '',
      image: '',
    },
    published: null,
    status: 'pending',
    review_notes: '',
    version: 1,
    updated_at: '2026-12-15T18:25:00Z',
    created_at: '2026-12-15T18:25:00Z',
  },
  {
    id: '10000000-0000-4000-8000-000000000102',
    owner_id: '00000000-0000-4000-8000-000000000003',
    legacy_id: null,
    contact_first_name: 'Ava',
    contact_last_name: 'Chen',
    boost_plan: 'free',
    draft: {
      title: 'Try Glintz',
      description: 'Travel rewards for remote workers.',
      website: 'https://tryglintz.com',
      category: 'Finance',
      location: 'US',
      special_offer: '',
      image: '',
    },
    published: null,
    status: 'pending',
    review_notes: '',
    version: 1,
    updated_at: '2026-12-15T16:10:00Z',
    created_at: '2026-12-15T16:10:00Z',
  },
  {
    id: '10000000-0000-4000-8000-000000000103',
    owner_id: '00000000-0000-4000-8000-000000000004',
    legacy_id: null,
    contact_first_name: 'Sam',
    contact_last_name: 'Ortiz',
    boost_plan: 'free',
    draft: {
      title: 'Harbor Desk',
      description: 'Quiet desks in Lisbon.',
      website: 'https://example.com/harbor/',
      category: 'Coworking',
      location: 'Lisbon, Portugal',
      special_offer: '',
      image: '',
    },
    published: {
      title: 'Harbor Desk',
      description: 'Quiet desks in Lisbon.',
      website: 'https://example.com/harbor/',
      category: 'Coworking',
      location: 'Lisbon, Portugal',
      special_offer: '',
      image: '',
    },
    status: 'pending',
    review_notes: '',
    version: 2,
    updated_at: '2026-12-15T12:00:00Z',
    created_at: '2026-11-01T10:00:00Z',
  },
]

const pendingPosts = []

const adminNotifications = [
  {
    id: '30000000-0000-4000-8000-000000000201',
    user_id: ADMIN,
    listing_id: pendingListings[0].id,
    type: 'admin_listing_submitted',
    title: "LET'S GO eSIM submitted a new listing for review",
    body: '',
    link: '/console/admin/directory/',
    read_at: null,
    created_at: new Date(now - 15 * 60 * 1000).toISOString(),
  },
  {
    id: '30000000-0000-4000-8000-000000000202',
    user_id: ADMIN,
    listing_id: pendingListings[1].id,
    type: 'admin_listing_submitted',
    title: 'Try Glintz submitted a new listing for review',
    body: '',
    link: '/console/admin/directory/',
    read_at: null,
    created_at: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
  },
]

let fixtureNotifications = structuredClone(adminNotifications)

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
  }
  return out
}

function preferCount(req) {
  const prefer = String(req.headers.prefer || '')
  return /count=exact/i.test(prefer)
}

function preferHead(req) {
  const prefer = String(req.headers.prefer || '')
  return /\bhead\b/i.test(prefer) || req.method === 'HEAD'
}

async function bodyJson(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  return body ? JSON.parse(body) : {}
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
      if (url.pathname === '/rest/v1/rpc/directory_is_admin') {
        res.end('true')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        const rows = filterRows(pendingListings, url.searchParams)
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
        const rows = filterRows(pendingPosts, url.searchParams)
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
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        if (req.method === 'PATCH' || req.method === 'POST') {
          const payload = await bodyJson(req)
          const ids = url.searchParams.get('id')?.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') ?? []
          const markAll = !ids.length || ids[0] === ''
          const readAt = payload.read_at || new Date().toISOString()
          fixtureNotifications = fixtureNotifications.map((n) => {
            if (n.user_id !== ADMIN) return n
            if (n.read_at) return n
            if (markAll || ids.includes(n.id)) return { ...n, read_at: readAt }
            return n
          })
          res.end(JSON.stringify([]))
          return
        }
        let rows = filterRows(fixtureNotifications, url.searchParams)
        const order = url.searchParams.get('order')
        if (order?.includes('created_at.desc')) {
          rows = [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        }
        const limit = Number(url.searchParams.get('limit') || 0)
        if (limit > 0) rows = rows.slice(0, limit)
        res.end(JSON.stringify(rows))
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
  // Node may join multiple Set-Cookie headers with ", " — split on cookie boundary.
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
  // Avoid waiting on the heavy login HTML body once auth cookies are set.
  try {
    otp.body?.cancel()
  } catch {}
  const cookieHeader = otpCookies.map((c) => c.split(';')[0]).join('; ')
  const callback = await fetch(`${base}/auth/callback/?code=fixture-admin-review-queue`, {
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
  const all = [...otpCookies, ...sessionCookies]
  const jar = []
  for (const line of all) {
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

  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

  const devVars = path.join(root, '.dev.vars')
  try {
    await readFile(devVars)
    savedDevVars = true
    await copyFile(devVars, `${devVars}.capture-bak`)
  } catch {}
  await writeFile(devVars, `SUPABASE_URL=http://127.0.0.1:${mockPort}\nSUPABASE_ANON_KEY=${ANON}\n`)

  dev = spawn('bun', ['run', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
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
  const context = await browser.newContext()
  const page = await context.newPage()
  await login(context)

  const shots = [
    ['review-queue', 1280, 1000, false, false],
    ['review-queue-mobile', 390, 1400, false, false],
    ['review-queue-bell', 1280, 1000, true, false],
    ['review-queue-bell-mobile', 390, 1400, true, false],
    ['review-queue-website', 1280, 1000, false, true],
    ['review-queue-website-mobile', 390, 1400, false, true],
  ]

  for (const [name, width, height, openBell, focusWebsite] of shots) {
    fixtureNotifications = structuredClone(adminNotifications)
    await page.setViewportSize({ width, height })
    const response = await page.goto(`${base}/console/admin/directory/`, { waitUntil: 'networkidle' })
    if (!response || response.status() >= 400) throw new Error(`review queue returned ${response?.status()}`)
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    if (phase === 'before') {
      await page.addStyleTag({
        content: `
          .console-nav-count{display:none!important}
          .console-notifications-dot{display:none!important}
          .owner-console .field dd a,
          .owner-console .review-change a{
            color:inherit!important;
            text-decoration:none!important;
            pointer-events:none!important;
          }
        `,
      })
    }
    await page.evaluate(() => document.fonts.ready)
    if (focusWebsite) {
      const link = page.locator('a[href="https://tryglintz.com/"], a[href="https://tryglintz.com"]').first()
      await link.waitFor({ state: 'attached', timeout: 10_000 })
      await link.scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
    }
    if (openBell) {
      await page.locator('[data-notifications-trigger]').click()
      await page.waitForSelector('[data-notifications-panel]:not([hidden])')
      await page.waitForTimeout(200)
    }
    const out = path.join(outDir, `${phase}-${name}-${width}.png`)
    await page.screenshot({ path: out, fullPage: false })
    files.push(out)
  }

  await browser.close()
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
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
