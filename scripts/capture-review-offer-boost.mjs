#!/usr/bin/env node
/**
 * Capture DirectoryReviewOffer move: /console/ and /console/boost/ at 1280 + 390.
 *
 * Usage:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/local/bin/google-chrome \
 *   bun scripts/capture-review-offer-boost.mjs --phase=before|after --out=pr-assets/review-offer-boost --port=4341
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { writeFile, unlink, mkdir, readFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const outDir = path.resolve(
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'pr-assets/review-offer-boost'),
)
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 4341)
const base = `http://127.0.0.1:${port}`
const devVars = path.join(root, '.dev.vars')

const OWNER = '00000000-0000-4000-8000-0000000000a1'
const LISTING_ID = '30000000-0000-4000-8000-000000000001'
const user = {
  id: OWNER,
  email: 'owner@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
}

function sessionToken() {
  const now = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 }),
    ).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

const listing = {
  id: LISTING_ID,
  owner_id: OWNER,
  legacy_id: null,
  status: 'pending',
  draft: {
    title: 'Harbor Desk Coliving',
    category: 'Coliving',
    website: 'https://harbor-desk.example',
    description:
      'A friendly coliving space for remote workers with quiet desks, weekly community meals and strong Wi-Fi.',
    location: 'Lisbon, Portugal',
    special_offer: 'One free community dinner for Nomad Magazine readers.',
    image: '',
  },
  published: null,
  version: 1,
  boost_plan: 'free',
  owner_hidden: false,
  review_notes: null,
  contact_first_name: 'Alex',
  contact_last_name: 'Nomad',
  newsletter_opt_in: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select' || key === 'limit' || key === 'offset') continue
    const eq = String(op).match(/^eq\.(.+)$/)
    if (eq) out = out.filter((row) => String(row[key]) === eq[1])
    const neq = String(op).match(/^neq\.(.+)$/)
    if (neq) out = out.filter((row) => String(row[key]) !== neq[1])
    const inn = String(op).match(/^in\.\((.+)\)$/)
    if (inn) {
      const values = inn[1].split(',').map((v) => v.replace(/^"|"$/g, ''))
      out = out.filter((row) => values.includes(String(row[key])))
    }
  }
  return out
}

function createMock() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }
    const p = url.pathname
    try {
      if (p === '/auth/v1/user') return void res.end(JSON.stringify(user))
      if (p === '/auth/v1/otp') return void res.end('{}')
      if (p === '/auth/v1/token') {
        const token = sessionToken()
        return void res.end(
          JSON.stringify({
            access_token: token,
            refresh_token: 'local-refresh',
            expires_in: 7200,
            token_type: 'bearer',
            user,
          }),
        )
      }
      if (p === '/rest/v1/rpc/directory_is_admin') return void res.end('false')
      if (p === '/rest/v1/rpc/directory_auto_claim_listings') return void res.end('[]')
      if (p === '/rest/v1/rpc/directory_public_listings') return void res.end('[]')
      if (p === '/rest/v1/directory_managed_listings') {
        return void res.end(JSON.stringify(filterRows([listing], url.searchParams)))
      }
      if (p === '/rest/v1/directory_owner_posts') return void res.end('[]')
      if (p === '/rest/v1/directory_sponsorships') return void res.end('[]')
      if (p === '/rest/v1/directory_review_orders') return void res.end('[]')
      if (p === '/rest/v1/directory_owner_notifications') return void res.end('[]')
      if (p.startsWith('/rest/v1/rpc/') || p.startsWith('/rest/v1/')) return void res.end('[]')
      res.statusCode = 200
      res.end('{}')
    } catch (error) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(error) }))
    }
  })
}

async function waitForServer(url, attempts = 180) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('Dev server did not start: ' + url)
}

async function login(context) {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: 'owner@example.com' },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-review-boost-capture`, {
    maxRedirects: 0,
  })
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

async function stopDev(dev) {
  if (!dev?.pid) return
  try {
    process.kill(-dev.pid, 'SIGTERM')
  } catch {
    try {
      process.kill(dev.pid, 'SIGTERM')
    } catch {}
  }
  await new Promise((r) => setTimeout(r, 1000))
}

let mock
let savedDevVars = false
let browser
let dev
try {
  await mkdir(outDir, { recursive: true })
  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

  try {
    await readFile(devVars)
    savedDevVars = true
    await copyFile(devVars, devVars + '.review-boost-bak')
  } catch {}
  await writeFile(
    devVars,
    [
      `SUPABASE_URL=http://127.0.0.1:${mockPort}`,
      'SUPABASE_ANON_KEY=local-test-public-key',
      'SUPABASE_SERVICE_ROLE_KEY=local-test-service-key',
    ].join('\n') + '\n',
  )

  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/local/bin/google-chrome',
  })

  dev = spawn('bun', ['run', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: process.env.HOME + '/.bun/bin:' + process.env.PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))
  try {
    await waitForServer(`${base}/console/`)
  } catch (err) {
    console.error(log.slice(-4000))
    throw err
  }

  const pages = [
    { name: 'console', path: '/console/', waitOffer: phase === 'before' },
    {
      name: 'boost',
      path: phase === 'after' ? `/console/boost/?review_listing=${LISTING_ID}` : '/console/boost/',
      waitOffer: phase === 'after',
    },
  ]

  for (const pageSpec of pages) {
    for (const [width, height] of [
      [1280, 900],
      [390, 844],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: width <= 390 ? 2 : 1,
      })
      await login(context)
      const page = await context.newPage()
      await page.goto(base + pageSpec.path, { waitUntil: 'networkidle', timeout: 120000 })
      await page.waitForSelector('h2, h3, .listing-card, .boost-listing, [data-listing-id]', { timeout: 20000 })
      if (pageSpec.waitOffer) {
        await page.waitForSelector(`#review-offer-${LISTING_ID}, [data-review-offer-listing="${LISTING_ID}"]`, {
          timeout: 20000,
        })
        const offer = page.locator(`#review-offer-${LISTING_ID}`).first()
        if ((await offer.count()) > 0) await offer.scrollIntoViewIfNeeded()
        await page.waitForTimeout(600)
      }
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await page.waitForTimeout(300)
      const out = path.join(outDir, `${phase}-${pageSpec.name}-${width}.png`)
      await page.screenshot({ path: out, fullPage: true })
      console.log('wrote', out)
      await context.close()
    }
  }

  console.log('done', phase)
} finally {
  await stopDev(dev)
  if (browser) await browser.close().catch(() => {})
  if (mock) await new Promise((resolve) => mock.close(resolve))
  if (savedDevVars) {
    try {
      await copyFile(devVars + '.review-boost-bak', devVars)
      await unlink(devVars + '.review-boost-bak')
    } catch {}
  } else {
    try {
      await unlink(devVars)
    } catch {}
  }
}
