#!/usr/bin/env node
/**
 * Capture Boost sold-out CTA (desktop + mobile) for PR before/after.
 * Usage:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome \
 *   bun scripts/capture-boost-sold-out-cta.mjs --prefix=before --out=pr-assets/boost-free-choice --port=4331
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.resolve(
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'pr-assets/boost-free-choice'),
)
const prefix = process.argv.find((a) => a.startsWith('--prefix='))?.slice(9) ?? 'before'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 4331)
const base = 'http://127.0.0.1:' + port
const devVars = path.join(root, '.dev.vars')

const OWNER = '00000000-0000-4000-8000-0000000000a1'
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

function createMock() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    const p = url.pathname
    if (p === '/auth/v1/user') {
      res.end(JSON.stringify(user))
      return
    }
    if (p.startsWith('/rest/v1/rpc/') || p.startsWith('/rest/v1/')) {
      res.end('[]')
      return
    }
    res.statusCode = 200
    res.end('{}')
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

const tinyWebp =
  'data:image/webp;base64,UklGRlAAAABXRUJQVlA4IEQAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACBupqAK8QtyAAD+74kH//3T17T17T1/MH//8Q1OOPpYAAAAAA=='

const draft = {
  values: {
    title: 'Harbor Desk Coliving',
    category: 'Coliving',
    website: 'https://harbor-desk.example',
    description: 'A friendly coliving space for remote workers with quiet desks, weekly community meals and strong Wi-Fi.',
    location: 'Lisbon, Portugal',
    special_offer: 'One free community dinner for Nomad Magazine readers.',
    boost: 'monthly',
    email: '',
    contact_first_name: '',
    contact_last_name: '',
    newsletter_opt_in: false,
  },
  step: 3,
  logo: tinyWebp,
  sentTo: '',
}

let savedDevVars = false
let mock
let dev

try {
  await mkdir(outDir, { recursive: true })
  try {
    await copyFile(devVars, devVars + '.boost-bak')
    savedDevVars = true
  } catch {}

  mock = createMock()
  await new Promise((r) => mock.listen(0, '127.0.0.1', r))
  await writeFile(
    devVars,
    'SUPABASE_URL=http://127.0.0.1:' + mock.address().port + '\nSUPABASE_ANON_KEY=local-test-public-key\n',
  )

  dev = spawn('bun', ['x', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await waitForServer(base + '/nomad-directory-add/')

  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/bin/google-chrome',
    headless: true,
  })

  const files = []
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: width <= 390 ? 2 : 1,
    })
    const page = await context.newPage()
    await page.route('**/api/directory-boost-availability/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sold_out: true, max: 4 }),
      })
    })

    await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
    await page.evaluate((payload) => {
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(payload))
    }, draft)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('[data-step="boost"]:not([hidden])')
    await page.waitForSelector('#boost-sold-out:not(.hidden)')
    await page.waitForTimeout(300)

    const cta = width <= 390 ? '#boost-mobile-next' : '#wizard-next'
    await page.locator(cta).scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)

    const out = path.join(outDir, `${prefix}-sold-out-cta-${width}.png`)
    await page.screenshot({ path: out, fullPage: false })
    files.push(path.relative(root, out))
    await context.close()
  }

  await browser.close()
  console.log(JSON.stringify({ ok: true, prefix, files }, null, 2))
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (savedDevVars) await copyFile(devVars + '.boost-bak', devVars).then(() => unlink(devVars + '.boost-bak'))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}
