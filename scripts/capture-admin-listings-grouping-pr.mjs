#!/usr/bin/env node
/**
 * Capture admin listing confirmation grouping before/after screenshots
 * (desktop 1280 + mobile 390) with mocked claimed + unclaimed stale rows.
 *
 * Usage:
 *   bun scripts/capture-admin-listings-grouping-pr.mjs --phase=before
 *   bun scripts/capture-admin-listings-grouping-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/admin-listings-grouping')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3022)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'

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

const freshnessRows = [
  {
    row_key: 'managed:10000000-0000-4000-8000-000000000001',
    source: 'managed',
    managed_id: '10000000-0000-4000-8000-000000000001',
    legacy_id: 'brijjo-legacy',
    title: 'Brijjo',
    category: 'Community',
    contact_email: 'hello@brijjo.example',
    claimed: true,
    status: 'approved',
    version: 1,
    last_confirmed_at: null,
    updated_at: '2026-11-01T12:00:00.000Z',
    created_at: '2025-06-01T12:00:00.000Z',
    freshness_at: null,
  },
  {
    row_key: 'managed:10000000-0000-4000-8000-000000000002',
    source: 'managed',
    managed_id: '10000000-0000-4000-8000-000000000002',
    legacy_id: 'moontel-legacy',
    title: 'Moontel',
    category: 'TravelTech',
    contact_email: 'hi@moontel.example',
    claimed: true,
    status: 'approved',
    version: 2,
    last_confirmed_at: null,
    updated_at: '2026-10-15T12:00:00.000Z',
    created_at: '2025-08-01T12:00:00.000Z',
    freshness_at: null,
  },
  {
    row_key: 'legacy:unclaimed-cafe',
    source: 'legacy_unclaimed',
    managed_id: null,
    legacy_id: 'unclaimed-cafe',
    title: 'Unclaimed Café',
    category: 'Café',
    contact_email: 'cafe@example.com',
    claimed: false,
    status: 'unclaimed',
    version: 0,
    last_confirmed_at: null,
    updated_at: null,
    created_at: null,
    freshness_at: null,
  },
  {
    row_key: 'legacy:atlas-remote',
    source: 'legacy_unclaimed',
    managed_id: null,
    legacy_id: 'atlas-remote',
    title: 'Atlas Remote Desk',
    category: 'Workspace',
    contact_email: 'atlas@example.com',
    claimed: false,
    status: 'unclaimed',
    version: 0,
    last_confirmed_at: null,
    updated_at: null,
    created_at: null,
    freshness_at: null,
  },
  {
    row_key: 'legacy:old-coworking',
    source: 'legacy_unclaimed',
    managed_id: null,
    legacy_id: 'old-coworking',
    title: 'Old Town Coworking',
    category: 'Coworking',
    contact_email: 'cowork@example.com',
    claimed: false,
    status: 'unclaimed',
    version: 0,
    last_confirmed_at: null,
    updated_at: null,
    created_at: null,
    freshness_at: null,
  },
]

function rowsForFilter(excludeCoworking) {
  return freshnessRows.filter((row) => {
    if (!excludeCoworking) return true
    const cat = String(row.category || '').toLowerCase()
    return cat !== 'coworking' && cat !== 'coliving'
  })
}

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
        res.end('[]')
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
      if (url.pathname === '/rest/v1/directory_review_orders') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_publish_fee_orders') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_admin_listing_freshness') {
        const args = await bodyJson(req)
        const exclude = args.p_exclude_coworking_coliving !== false
        res.end(JSON.stringify(rowsForFilter(exclude)))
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
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2Fadmin%2Fdirectory%2F`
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
  const callback = await fetch(`${base}/auth/callback/?code=fixture-admin-listings-grouping`, {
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

  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext()
  const page = await context.newPage()
  await login(context)

  for (const [width, height, suffix] of [
    [1280, 1600, 'desktop-1280'],
    [390, 1800, 'mobile-390'],
  ]) {
    await page.setViewportSize({ width, height })
    const response = await page.goto(`${base}/console/admin/directory/?stale_before=2025-01-01`, {
      waitUntil: 'networkidle',
    })
    if (!response || response.status() >= 400) {
      throw new Error(`admin directory returned ${response?.status()}\n--- dev log ---\n${log.slice(-2000)}`)
    }
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.evaluate(() => document.fonts.ready)
    const section = page.locator('[data-admin-listing-freshness]')
    try {
      await section.waitFor({ state: 'attached', timeout: 15_000 })
    } catch {
      const body = await page.locator('body').innerText()
      throw new Error(`Missing freshness section. url=${page.url()} body=${body.slice(0, 800)}`)
    }
    await section.scrollIntoViewIfNeeded()
    const out = path.join(outDir, `${phase}-admin-listings-${suffix}.png`)
    await page.screenshot({ path: out, fullPage: true })
    files.push(out)
  }

  await browser.close()
  console.log(JSON.stringify({ phase, outDir, files }, null, 2))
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
