#!/usr/bin/env node
/**
 * Capture before/after screenshots for the site testimonials workflow PR.
 *
 * Usage:
 *   bun scripts/capture-site-testimonials-pr.mjs --phase=before
 *   bun scripts/capture-site-testimonials-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/site-testimonials')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3041)
const base = `http://127.0.0.1:${port}`
const ADMIN = '00000000-0000-4000-8000-000000000099'
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'
const TID = '30000000-0000-4000-8000-000000000501'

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

const pendingRows =
  phase === 'after'
    ? [
        {
          id: TID,
          author_name: 'Maya Chen',
          author_role: 'Founder',
          company_name: 'Remote Desk Club',
          author_url: 'https://example.com/maya/',
          quote:
            'Nomad Magazine is the one print piece I pack for every long stay. The stories feel honest, the design is beautiful, and it always sparks conversations in coworking spaces.',
          status: 'pending',
          created_at: '2026-12-20T14:00:00.000Z',
          reviewed_at: null,
          reviewed_by: null,
        },
      ]
    : []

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
      if (url.pathname === '/rest/v1/rpc/directory_partnership_unread_count') {
        res.end('0')
        return
      }
      if (url.pathname === '/rest/v1/rpc/site_testimonials_approved') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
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
      if (url.pathname === '/rest/v1/site_testimonials') {
        if (req.method === 'HEAD' || url.searchParams.get('select') === 'id') {
          res.setHeader('content-range', `0-0/${pendingRows.length}`)
          res.end()
          return
        }
        const status = url.searchParams.get('status')?.replace(/^eq\./, '') || 'pending'
        const rows = pendingRows.filter((row) => row.status === status)
        res.end(JSON.stringify(rows))
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: `unhandled ${url.pathname}` }))
    } catch (err) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(err) }))
    }
  })
}

async function waitForServer(url, attempts = 90) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: 'manual' })
      try {
        res.body?.cancel()
      } catch {}
      if (res.status > 0) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Server not ready: ${url}`)
}

function parseSetCookies(header) {
  if (!header) return []
  const parts = []
  const entries = Array.isArray(header) ? header : [header]
  for (const entry of entries) {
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
  const callback = await fetch(`${base}/auth/callback/?code=fixture-site-testimonials`, {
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

const beforeAddHtml = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Add Your Testimonial - Share Your Nomad Magazine Experience</title>
<style>
body{margin:0;font-family:Arial,sans-serif;background:#f9fafb;color:#111}
.wrap{max-width:56rem;margin:0 auto;padding:4rem 1rem;text-align:center}
h1{font-size:2rem;margin:0 0 1rem}
p{color:#4b5563;font-size:1.125rem}
iframe{width:100%;height:600px;border:0;margin-top:1.5rem;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.08)}
.badge{display:inline-block;margin-top:1rem;padding:.35rem .75rem;border-radius:999px;background:#fee2e2;color:#991b1b;font-size:.75rem;font-weight:700}
</style></head>
<body>
  <div class="wrap">
    <h1>Share Your Nomad Magazine Experience</h1>
    <p>Tell us what you love about NGM and help inspire other digital nomads</p>
    <div class="badge">BEFORE — SmartSuite embed</div>
    <iframe title="Add Your Testimonial Form" src="about:blank"></iframe>
  </div>
</body></html>`

const beforeAdminHtml = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Testimonials — Nomad Magazine</title>
<style>
body{margin:0;font-family:Arial,sans-serif;background:#fafaf9;color:#1c1917;display:grid;grid-template-columns:240px 1fr;min-height:100vh}
aside{background:#f5f5f4;border-right:1px solid #e7e5e4;padding:24px 16px}
nav a{display:block;padding:8px 10px;border-radius:6px;color:#44403c;text-decoration:none;font-size:14px;font-weight:500;margin-bottom:2px}
main{padding:24px}
h1{font-size:1.5rem;margin:0 0 1rem}
.panel{background:#fff;border:1px solid #e7e5e4;border-radius:10px;padding:1.25rem;margin-top:1rem}
.muted{color:#78716c}
.badge{display:inline-block;padding:.35rem .75rem;border-radius:999px;background:#fee2e2;color:#991b1b;font-size:.75rem;font-weight:700}
</style></head>
<body>
  <aside>
    <strong>Directory owner workspace</strong>
    <nav aria-label="Console navigation" style="margin-top:24px">
      <a href="#">My listings</a>
      <a href="#">Review queue</a>
      <a href="#">Award review</a>
      <a href="#">Sponsorships</a>
    </nav>
  </aside>
  <main>
    <h1>Testimonials</h1>
    <div class="badge">BEFORE — page did not exist</div>
    <div class="panel">
      <p class="muted">No native testimonials moderation queue. Submissions went through the SmartSuite embed on /add-testimonials/.</p>
    </div>
  </main>
</body></html>`

let savedDevVars = false
let restoredAddPage = false
let addPageBackup = ''
let layoutBackup = ''
let restoredLayout = false
let adminPageMoved = false
let adminPageBackup = ''
let dev
let mock
let staticServer
const files = []

async function shot(page, name, url, waitSelector) {
  const shots = [
    ['desktop', 1280, 1100],
    ['mobile', 390, 1600],
  ]
  for (const [label, width, height] of shots) {
    await page.setViewportSize({ width, height })
    await page.goto(url, { waitUntil: 'networkidle' })
    if (waitSelector) await page.locator(waitSelector).first().waitFor({ state: 'visible', timeout: 20000 })
    const file = path.join(outDir, `${phase}-${name}-${label}.png`)
    await page.screenshot({ path: file, fullPage: true })
    files.push(file)
    const artifact = path.join(artifactsDir, `site-testimonials-${phase}-${name}-${label}.png`)
    await copyFile(file, artifact)
    files.push(artifact)
  }
}

try {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  if (phase === 'before') {
    staticServer = createServer((req, res) => {
      const url = new URL(req.url || '/', base)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      if (url.pathname.startsWith('/console/admin/testimonials')) {
        res.end(beforeAdminHtml)
        return
      }
      res.end(beforeAddHtml)
    })
    await new Promise((resolve) => staticServer.listen(port, '127.0.0.1', resolve))
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    })
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    await shot(page, 'add-testimonials', `${base}/add-testimonials/`, 'h1')
    await shot(page, 'admin-testimonials', `${base}/console/admin/testimonials/`, 'h1')
    await browser.close()
  } else {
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

    // Ensure after screenshots show the new UI (already on branch).
    void restoredAddPage
    void addPageBackup
    void layoutBackup
    void restoredLayout
    void adminPageMoved
    void adminPageBackup

    dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
      cwd: root,
      env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let log = ''
    dev.stdout?.on('data', (d) => (log += d))
    dev.stderr?.on('data', (d) => (log += d))

    try {
      await waitForServer(`${base}/add-testimonials/`)
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- dev log ---\n${log.slice(-4000)}`)
    }

    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    })
    const context = await browser.newContext({ reducedMotion: 'reduce' })
    const page = await context.newPage()

    await shot(page, 'add-testimonials', `${base}/add-testimonials/`, '[data-testimonial-form]')

    await login(context)
    await shot(page, 'admin-testimonials', `${base}/console/admin/testimonials/`, 'h2')

    await browser.close()
  }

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
  if (staticServer) await new Promise((resolve) => staticServer.close(resolve))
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
