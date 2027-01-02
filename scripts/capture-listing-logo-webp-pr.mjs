#!/usr/bin/env node
/**
 * Capture real /console/directory-submission/ before/after screenshots
 * against bun run dev + a local mock Supabase (no production calls).
 *
 * Usage:
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=before
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=after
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
const outDir =
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ||
  path.join(root, 'pr-assets/listing-logo-webp')
const artifactDir =
  process.argv.find((a) => a.startsWith('--artifacts='))?.slice(12) ||
  path.join('/opt/cursor/artifacts', 'listing-logo-webp')
const base = 'http://127.0.0.1:3000'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'
const LISTING_ID = '103d909a-82d7-4a07-8c03-a38164ce9cea'
const pagePath = path.join(root, 'src/pages/console/directory-submission.astro')
const pageBackup = `${pagePath}.capture-bak`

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

const listing = {
  id: LISTING_ID,
  owner_id: OWNER,
  legacy_id: '6b1fe4637a949be792e3c186',
  draft: {
    title: 'Nomad Magazine',
    description: 'The print and digital magazine for digital nomads — destinations, remote work, and community stories.',
    website: 'https://nomad-magazine.com/',
    category: 'Media',
    location: '',
    special_offer: '',
    // Non-WebP legacy URL: unchanged on save; before-phase mock still returns the old WebP error.
    image: 'https://cdn.example.com/logos/nomad-magazine.png?v=1',
  },
  published: {
    title: 'Nomad Magazine',
    description: 'The print and digital magazine for digital nomads — destinations, remote work, and community stories.',
    website: 'https://nomad-magazine.com/',
    category: 'Media',
    location: '',
    special_offer: '',
    image: 'https://cdn.example.com/logos/nomad-magazine.png?v=1',
  },
  status: 'approved',
  review_notes: '',
  version: 3,
  updated_at: '2026-12-10T10:00:00Z',
  created_at: '2026-10-01T10:00:00Z',
}

function sessionToken() {
  const t = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: t, exp: t + 7200 })).toString(
      'base64url',
    ),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select' || key === 'limit') continue
    const eq = op.match(/^eq\.(.+)$/)
    if (eq) out = out.filter((row) => String(row[key]) === eq[1])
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
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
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
        res.end(JSON.stringify(filterRows([listing], url.searchParams)))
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
      if (url.pathname === '/rest/v1/rpc/directory_save_listing') {
        await bodyJson(req)
        if (phase === 'before') {
          res.statusCode = 400
          res.end(JSON.stringify({ message: 'Logo must be a WebP image', code: 'P0001' }))
          return
        }
        listing.version += 1
        listing.status = 'draft'
        res.end(JSON.stringify(LISTING_ID))
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/storage/v1/')) {
        res.statusCode = 200
        res.end('{}')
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

let savedDevVars = false
let restoredPage = false
let dev
let mock
const files = []

try {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactDir, { recursive: true })

  if (phase === 'before') {
    await copyFile(pagePath, pageBackup)
    restoredPage = true
    const mainSource = execFileSync('git', ['show', 'origin/main:src/pages/console/directory-submission.astro'], {
      cwd: root,
      encoding: 'utf8',
    })
    await writeFile(pagePath, mainSource)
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
  await login(context)

  for (const width of [1280, 390]) {
    const page = await context.newPage()
    await page.setViewportSize({ width, height: width === 1280 ? 1100 : 1600 })
    const editUrl = `${base}/console/directory-submission/?id=${LISTING_ID}`
    const response = await page.goto(editUrl, { waitUntil: 'networkidle' })
    if (!response || response.status() >= 400) {
      throw new Error(`edit page returned ${response?.status()}\n${log.slice(-2000)}`)
    }
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.evaluate(() => document.fonts.ready)
    await page.getByRole('heading', { name: 'Keep your listing up to date.' }).waitFor()

    if (phase === 'before') {
      await Promise.all([
        page.waitForSelector('text=Logo must be a WebP image', { timeout: 15000 }),
        page.getByRole('button', { name: 'Save draft', exact: true }).click(),
      ])
    } else {
      await Promise.all([
        page.waitForURL(/saved=1/, { timeout: 15000 }),
        page.getByRole('button', { name: 'Save draft', exact: true }).click(),
      ])
      await page.getByRole('status').waitFor()
      await page.getByText(/PNG, JPG, WebP or SVG/i).waitFor()
    }

    const file = `${phase}-edit-${width}.png`
    const dest = path.join(outDir, file)
    const artifact = path.join(artifactDir, file)
    await page.locator('main, body').first().screenshot({ path: dest })
    await copyFile(dest, artifact)
    files.push(dest)
    console.log('wrote', dest)
    await page.close()
  }

  await browser.close()
} finally {
  if (dev && !dev.killed) {
    dev.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 500))
    if (!dev.killed) dev.kill('SIGKILL')
  }
  if (mock) await new Promise((r) => mock.close(r))
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
  if (restoredPage) {
    await copyFile(pageBackup, pagePath)
    await unlink(pageBackup)
  }
}

console.log(JSON.stringify({ phase, outDir, files }, null, 2))
