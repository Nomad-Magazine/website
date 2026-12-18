#!/usr/bin/env node
/**
 * Capture /console/boost/ before/after screenshots for empty, pending, and live-eligible states.
 * Usage:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome \
 *   bun scripts/capture-console-boost-offer-screenshots.mjs --phase=before|after --out=pr-assets/console-boost-offer
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const outArg = process.argv.find((a) => a.startsWith('--out='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/console-boost-offer'))
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3011)
const base = `http://127.0.0.1:${port}`
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'
const devVars = path.join(root, '.dev.vars')

const trackedForBefore = [
  'src/pages/console/boost.astro',
  'src/pages/nomad-directory-add.astro',
  'src/pages/api/directory-sponsorship-checkout.ts',
  'src/utils/directory-sponsorship.ts',
  'src/utils/directory-add-listing.ts',
  'src/utils/directory-sponsorship-store.ts',
  'src/styles/console.css',
]

const newForBefore = ['src/components/DirectoryBoostOffer.astro', 'src/components/DirectoryBoostPlanCards.astro']

const logo = (file) => `/images/directory-logos/${file}`

const liveListing = {
  id: '10000000-0000-4000-8000-000000000001',
  owner_id: OWNER,
  legacy_id: '655f34669bac86d0f943d777',
  draft: {
    title: 'Harbor Coliving Lisboa',
    description: 'Bright rooms and shared workspace for remote workers exploring Portugal.',
    website: 'https://example.com/harbor-coliving/',
    category: 'Coliving',
    location: 'Lisboa, Portugal',
    special_offer: '10% off the first month',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  published: {
    title: 'Harbor Coliving Lisboa',
    description: 'Bright rooms and shared workspace for remote workers exploring Portugal.',
    website: 'https://example.com/harbor-coliving/',
    category: 'Coliving',
    location: 'Lisboa, Portugal',
    special_offer: '10% off the first month',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  status: 'approved',
  review_notes: '',
  version: 3,
  boost_plan: 'free',
  updated_at: '2026-11-20T10:00:00Z',
  created_at: '2026-10-01T10:00:00Z',
}

const pendingListing = {
  id: '10000000-0000-4000-8000-000000000002',
  owner_id: OWNER,
  legacy_id: null,
  draft: {
    title: 'Summit Remote Hub',
    description: 'Mountain coworking with fast Wi‑Fi and weekly community events.',
    website: 'https://example.com/summit-hub/',
    category: 'Coworking',
    location: 'Bansko, Bulgaria',
    special_offer: '',
    image: logo('655f34669bac86d0f943d793.webp'),
  },
  published: null,
  status: 'pending',
  review_notes: '',
  version: 1,
  boost_plan: 'free',
  updated_at: '2026-11-25T10:00:00Z',
  created_at: '2026-11-25T10:00:00Z',
}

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

let fixtureListings = []
let fixtureSponsorships = []

function applyFixture(mode) {
  if (mode === 'empty') {
    fixtureListings = []
    fixtureSponsorships = []
  } else if (mode === 'pending') {
    fixtureListings = [pendingListing]
    fixtureSponsorships = []
  } else {
    fixtureListings = [liveListing]
    fixtureSponsorships = []
  }
}

function sessionToken() {
  const now = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 })).toString(
      'base64url',
    ),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let filtered = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select') continue
    const eq = String(op).match(/^eq\.(.+)$/)
    if (eq) filtered = filtered.filter((row) => String(row[key]) === eq[1])
    const inn = String(op).match(/^in\.\((.+)\)$/)
    if (inn) {
      const values = inn[1].split(',').map((v) => v.replace(/^"|"$/g, ''))
      filtered = filtered.filter((row) => values.includes(String(row[key])))
    }
  }
  return filtered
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
      if (url.pathname === '/rest/v1/rpc/directory_public_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_owner_hidden_listing_ids') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_auto_claim_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        res.end(JSON.stringify(filterRows(fixtureListings, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end(JSON.stringify(filterRows(fixtureSponsorships, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/') || url.pathname.startsWith('/rest/v1/')) {
        res.end('[]')
        return
      }
      res.end('{}')
    } catch (err) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(err) }))
    }
  })
}

async function waitForServer(url, attempts = 240) {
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
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2Fboost%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: 'owner@example.com' },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-console-boost-offer`, { maxRedirects: 0 })
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

const restored = []

async function snapshotBeforeFiles() {
  for (const relative of trackedForBefore) {
    const filePath = path.join(root, relative)
    const previous = await readFile(filePath, 'utf8')
    const main = execFileSync('git', ['show', `origin/main:${relative}`], { cwd: root, encoding: 'utf8' })
    await writeFile(filePath, main)
    restored.push({ filePath, previous })
  }
  for (const relative of newForBefore) {
    const filePath = path.join(root, relative)
    const previous = await readFile(filePath, 'utf8').catch(() => null)
    if (previous != null) {
      await unlink(filePath)
      restored.push({ filePath, previous })
    }
  }
}

async function undoRestores() {
  for (const item of restored.reverse()) {
    if (item.previous == null) await unlink(item.filePath).catch(() => {})
    else await writeFile(item.filePath, item.previous)
  }
  restored.length = 0
}

await mkdir(outDir, { recursive: true })

if (phase === 'before') await snapshotBeforeFiles()

let mock
let dev
let savedDevVars = false
const files = []
let log = ''

try {
  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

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
      'SUPABASE_SERVICE_ROLE_KEY=local-test-service-key',
    ].join('\n') + '\n',
  )

  execFileSync('bun', ['x', 'wrangler', 'types'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: 'ignore',
  })

  dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  await waitForServer(`${base}/`)

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  await login(context)
  const page = await context.newPage()

  for (const state of ['empty', 'pending', 'eligible']) {
    applyFixture(state)
    for (const [width, height, suffix] of [
      [1280, 1600, '1280'],
      [390, 2200, '390'],
    ]) {
      await page.setViewportSize({ width, height })
      const response = await page.goto(`${base}/console/boost/`, { waitUntil: 'networkidle', timeout: 120000 })
      if (!response || response.status() >= 400) {
        throw new Error(`/console/boost/ returned ${response?.status()} for ${state}`)
      }
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await page.waitForTimeout(500)
      const name = `${phase}-${state}-${suffix}.png`
      const outfile = path.join(outDir, name)
      await page.screenshot({ path: outfile, fullPage: true, animations: 'disabled' })
      files.push(outfile)
      console.log('wrote', name)
    }
  }

  await browser.close()
} catch (err) {
  console.error(log.slice(-4000))
  throw err
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (phase === 'before') await undoRestores()
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}

console.log(JSON.stringify({ phase, outDir, files }, null, 2))
