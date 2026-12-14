#!/usr/bin/env node
/**
 * Capture Boost-step (+ done-screen) screenshots for /nomad-directory-add/ at 1280 and 390.
 * Usage:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome \
 *   bun scripts/capture-boost-step.mjs --prefix=after --out=pr-assets/boost-step --port=4327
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
const outDir = path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'pr-assets/boost-step'))
const prefix = process.argv.find((a) => a.startsWith('--prefix='))?.slice(9) ?? 'before'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 4327)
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
    boost: 'yearly',
    email: '',
    contact_first_name: '',
    contact_last_name: '',
    newsletter_opt_in: false,
  },
  step: 3,
  logo: tinyWebp,
  sentTo: '',
}

async function shot(page, name, width) {
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForTimeout(350)
  const box = await page.locator('#add-listing').boundingBox()
  const out = path.join(outDir, `${prefix}-${name}-${width}.png`)
  if (box) {
    const scrollY = await page.evaluate(() => window.scrollY)
    await page.screenshot({
      path: out,
      fullPage: true,
      clip: { x: 0, y: 0, width, height: Math.min(Math.ceil(box.y + scrollY + box.height + 48), 3200) },
    })
  } else {
    await page.screenshot({ path: out, fullPage: true })
  }
  return path.relative(root, out)
}

let dev
let mock
let savedDevVars = false
try {
  await mkdir(outDir, { recursive: true })
  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  try {
    await readFile(devVars)
    savedDevVars = true
    await copyFile(devVars, devVars + '.boost-bak')
  } catch {}
  await writeFile(devVars, 'SUPABASE_URL=http://127.0.0.1:' + mock.address().port + '\nSUPABASE_ANON_KEY=local-test-public-key\n')
  dev = spawn('bun', ['run', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: process.env.HOME + '/.bun/bin:' + process.env.PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))
  await waitForServer(base + '/nomad-directory-add/')
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/bin/google-chrome',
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
    await page.route('**/api/directory-active-sponsors/', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ listing_ids: [] }) })
    })

    await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
    await page.evaluate((payload) => {
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(payload))
    }, draft)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('[data-step="boost"]:not([hidden])')
    files.push(await shot(page, 'boost', width))

    // Done: paid
    await page.evaluate(() => {
      sessionStorage.setItem(
        'nomad-directory-add-pending-boost',
        JSON.stringify({ listingId: '30000000-0000-4000-8000-000000000001', plan: 'yearly', title: 'Harbor Desk Coliving' }),
      )
    })
    await page.goto(base + '/nomad-directory-add/?boost=paid&listing_id=30000000-0000-4000-8000-000000000001', {
      waitUntil: 'networkidle',
    })
    await page.waitForSelector('#state-done:not(.hidden)')
    files.push(await shot(page, 'done-paid', width))

    // Done: canceled + Complete payment
    await page.evaluate(() => {
      sessionStorage.setItem(
        'nomad-directory-add-pending-boost',
        JSON.stringify({ listingId: '30000000-0000-4000-8000-000000000001', plan: 'yearly', title: 'Harbor Desk Coliving' }),
      )
    })
    await page.goto(
      base + '/nomad-directory-add/?boost=canceled&listing_id=30000000-0000-4000-8000-000000000001&plan=yearly',
      { waitUntil: 'networkidle' },
    )
    await page.waitForSelector('#state-done:not(.hidden)')
    await page.waitForSelector('#done-complete-payment:not([hidden])')
    files.push(await shot(page, 'done-canceled', width))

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
