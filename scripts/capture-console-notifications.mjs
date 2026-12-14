#!/usr/bin/env node
/**
 * Capture console notification bell UI against local mock Supabase.
 * Usage:
 *   node scripts/capture-console-notifications.mjs --phase=before
 *   node scripts/capture-console-notifications.mjs --phase=after
 *   node scripts/capture-console-notifications.mjs --phase=after --empty
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/console-notifications')
const layoutPath = path.join(root, 'src/layouts/console/ConsoleLayout.astro')
const cssPath = path.join(root, 'src/styles/console.css')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const empty = process.argv.includes('--empty')
const base = 'http://127.0.0.1:3000'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'
const now = Date.now()

const fixtureUser = {
  id: OWNER,
  email: 'owner@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
}

const listings = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    owner_id: OWNER,
    legacy_id: '655f34669bac86d0f943d777',
    draft: {
      title: 'Nomad Magazine',
      description: 'Magazine for digital nomads.',
      website: 'https://nomad-magazine.com/',
      category: 'Media',
      location: 'Lisbon, Portugal',
      special_offer: '',
      image: '/images/directory-logos/655f34669bac86d0f943d777.webp',
    },
    published: {
      title: 'Nomad Magazine',
      description: 'Magazine for digital nomads.',
      website: 'https://nomad-magazine.com/',
      category: 'Media',
      location: 'Lisbon, Portugal',
      special_offer: '',
      image: '/images/directory-logos/655f34669bac86d0f943d777.webp',
    },
    status: 'approved',
    review_notes: '',
    version: 3,
    updated_at: '2026-12-10T10:00:00Z',
    created_at: '2026-10-01T10:00:00Z',
  },
]

const sampleNotifications = empty
  ? []
  : [
      {
        id: '30000000-0000-4000-8000-000000000001',
        user_id: OWNER,
        listing_id: listings[0].id,
        type: 'listing_published',
        title: 'Nomad Magazine is now live in the Nomad Directory',
        body: '',
        link: '/console/',
        read_at: null,
        created_at: new Date(now - 20 * 60 * 1000).toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000002',
        user_id: OWNER,
        listing_id: listings[0].id,
        type: 'changes_requested',
        title: 'Changes requested on Nomad Magazine: Please add a clearer website URL',
        body: 'Please add a clearer website URL',
        link: '/console/',
        read_at: null,
        created_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000003',
        user_id: OWNER,
        listing_id: listings[0].id,
        type: 'listing_edit_approved',
        title: 'Your edit to Nomad Magazine was approved',
        body: '',
        link: '/console/',
        read_at: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000004',
        user_id: OWNER,
        listing_id: listings[0].id,
        type: 'boost_activated',
        title: 'Boost is active for Nomad Magazine',
        body: '',
        link: '/console/boost/',
        read_at: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000005',
        user_id: OWNER,
        listing_id: listings[0].id,
        type: 'boost_ended',
        title: 'Boost ended for Nomad Magazine',
        body: '',
        link: '/console/boost/',
        read_at: null,
        created_at: new Date(now - 6 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ]

let fixtureNotifications = structuredClone(sampleNotifications)

function sessionToken() {
  const t = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: t, exp: t + 7200 })).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select' || key === 'limit') continue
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
        res.end('false')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        res.end(JSON.stringify(filterRows(listings, url.searchParams)))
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
        if (req.method === 'PATCH' || req.method === 'POST') {
          const payload = await bodyJson(req)
          const ids = url.searchParams.get('id')?.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') ?? []
          const markAll = !ids.length || ids[0] === ''
          const readAt = payload.read_at || new Date().toISOString()
          fixtureNotifications = fixtureNotifications.map((n) => {
            if (n.user_id !== OWNER) return n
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

async function login(context) {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: 'owner@example.com' },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-console-capture`, { maxRedirects: 0 })
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

let savedLayout
let savedCss
let savedDevVars = false
let dev
let mock
const files = []

try {
  await mkdir(outDir, { recursive: true })

  if (phase === 'before') {
    savedLayout = await readFile(layoutPath, 'utf8')
    savedCss = await readFile(cssPath, 'utf8')
    await writeFile(layoutPath, execFileSync('git', ['show', 'origin/main:src/layouts/console/ConsoleLayout.astro'], { cwd: root, encoding: 'utf8' }))
    await writeFile(cssPath, execFileSync('git', ['show', 'origin/main:src/styles/console.css'], { cwd: root, encoding: 'utf8' }))
  }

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

  dev = spawn('bun', ['run', 'dev', '--port', '3000', '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  await waitForServer(`${base}/nomad-directory-edit/`)

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext()
  const page = await context.newPage()
  await login(context)

  const shots =
    phase === 'before'
      ? [
          ['before-header', 1280, 900, false],
          ['before-header-mobile', 390, 900, false],
        ]
      : empty
        ? [
            ['after-empty', 1280, 900, true],
            ['after-empty-mobile', 390, 1100, true],
          ]
        : [
            ['after-unread', 1280, 900, false],
            ['after-unread-mobile', 390, 900, false],
            ['after-panel', 1280, 900, true],
            ['after-panel-mobile', 390, 1100, true],
          ]

  for (const [name, width, height, openPanel] of shots) {
    fixtureNotifications = structuredClone(sampleNotifications)
    await page.setViewportSize({ width, height })
    const response = await page.goto(`${base}/console/`, { waitUntil: 'networkidle' })
    if (!response || response.status() >= 400) throw new Error(`/console/ returned ${response?.status()}`)
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.evaluate(() => document.fonts.ready)
    if (openPanel) {
      await page.locator('[data-notifications-trigger]').click()
      await page.waitForSelector('[data-notifications-panel]:not([hidden])')
      await page.waitForTimeout(200)
    }
    const out = path.join(outDir, `${name}-${width}.png`)
    await page.screenshot({ path: out, fullPage: false })
    files.push(out)
  }

  await browser.close()
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (savedLayout) await writeFile(layoutPath, savedLayout)
  if (savedCss) await writeFile(cssPath, savedCss)
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}

console.log(JSON.stringify({ phase, empty, outDir, files }, null, 2))
