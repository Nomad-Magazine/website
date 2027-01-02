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

async function shotViewport(page, name, width) {
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForTimeout(250)
  const out = path.join(outDir, `${prefix}-${name}-${width}.png`)
  await page.screenshot({ path: out })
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
    [1280, 800],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: width <= 390 ? 2 : 1,
    })
    const page = await context.newPage()
    await page.route('**/api/directory-boost-availability/', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sold_out: false, max: 4 }) })
    })
    await page.route('**/api/directory-boost-payment-status/**', async (route) => {
      const u = new URL(route.request().url())
      const ok = Boolean(u.searchParams.get('session_id') && u.searchParams.get('listing_id'))
      await route.fulfill({
        status: ok ? 200 : 400,
        contentType: 'application/json',
        body: JSON.stringify(
          ok
            ? { confirmed: true, payment_status: 'paid', status: 'complete' }
            : { confirmed: false, error: 'Missing listing.' },
        ),
      })
    })

    await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
    await page.evaluate((payload) => {
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(payload))
    }, draft)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('[data-step="boost"]:not([hidden])')
    files.push(await shotViewport(page, 'boost', width))

    // Mobile: CTA under plan cards (before long preview)
    if (width <= 390) {
      await page.locator('#boost-inline-cta').scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      files.push(await shotViewport(page, 'boost-cta-under-plans', width))
    }

    // Sold-out state
    await page.unroute('**/api/directory-boost-availability/')
    await page.route('**/api/directory-boost-availability/', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sold_out: true, max: 4 }) })
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('#boost-sold-out:not(.hidden)')
    files.push(await shotViewport(page, 'boost-sold-out', width))

    // Free path done screen
    await page.unroute('**/api/directory-boost-availability/')
    await page.route('**/api/directory-boost-availability/', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sold_out: false, max: 4 }) })
    })
    await page.evaluate(() => {
      localStorage.removeItem('nomad-directory-add-v1')
      sessionStorage.removeItem('nomad-directory-add-pending-boost')
    })
    await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
    await page.evaluate(() => {
      const el = document.getElementById('state-done')
      if (!el) return
      document.getElementById('wizard')?.classList.add('hidden')
      el.classList.remove('hidden')
      document.getElementById('done-title').textContent = 'Harbor Desk Coliving'
      document.getElementById('done-heading').textContent = 'Submitted for review'
      document.getElementById('done-boost-paid')?.classList.add('hidden')
      document.getElementById('done-boost-canceled')?.classList.add('hidden')
      const pay = document.getElementById('done-complete-payment')
      if (pay) pay.hidden = true
    })
    files.push(await shot(page, 'done-free', width))

    // Done: paid (verified)
    await page.evaluate(() => {
      sessionStorage.setItem(
        'nomad-directory-add-pending-boost',
        JSON.stringify({ listingId: '30000000-0000-4000-8000-000000000001', plan: 'yearly', title: 'Harbor Desk Coliving' }),
      )
    })
    await page.goto(
      base +
        '/nomad-directory-add/?boost=paid&listing_id=30000000-0000-4000-8000-000000000001&session_id=cs_test_verified',
      { waitUntil: 'networkidle' },
    )
    await page.waitForSelector('#state-done:not(.hidden)')
    await page.waitForFunction(() => document.getElementById('done-boost-paid-lead')?.textContent?.includes('Payment received'))
    files.push(await shot(page, 'done-paid', width))

    // Done: sold out after submit (no Complete payment)
    await page.evaluate(() => {
      document.getElementById('wizard')?.classList.add('hidden')
      const el = document.getElementById('state-done')
      el?.classList.remove('hidden')
      document.getElementById('done-title').textContent = 'Harbor Desk Coliving'
      document.getElementById('done-heading').textContent = 'Submitted — Featured spots are full'
      document.getElementById('done-boost-paid')?.classList.add('hidden')
      document.getElementById('done-boost-canceled')?.classList.add('hidden')
      document.getElementById('done-boost-sold-out')?.classList.remove('hidden')
      const pay = document.getElementById('done-complete-payment')
      if (pay) pay.hidden = true
    })
    files.push(await shot(page, 'done-sold-out', width))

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

  // Console Complete Boost payment card (fixture)
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await page.setContent(`<!doctype html><html><head><style>
      body{font-family:system-ui,sans-serif;background:#f6f6f4;margin:0;padding:2rem;color:#111}
      .panel{background:#fff;border:1px solid #ddd;border-radius:12px;padding:1.25rem;max-width:720px}
      .tag{display:inline-block;padding:.15rem .55rem;border-radius:999px;font-size:12px;font-weight:600;background:#fff8e1;color:#8d6e00}
      .muted{color:#555;font-size:14px}
      .notice{background:#fff8e1;border:1px solid #f0d78c;border-radius:10px;padding:1rem;margin-top:.75rem}
      .button{background:#f5c518;border:0;border-radius:8px;padding:.65rem 1rem;font-weight:600;cursor:pointer}
      .listing-preview{display:flex;gap:1rem;margin-top:.75rem}
      .listing-preview img{width:64px;height:64px;border-radius:8px;background:#222}
    </style></head><body>
      <section class="panel listing-card">
        <span class="tag">Awaiting review</span>
        <div class="listing-preview">
          <div style="width:64px;height:64px;border-radius:8px;background:#222"></div>
          <div>
            <h3 style="margin:0">Harbor Desk Coliving</h3>
            <p class="muted">Coliving · Lisbon, Portugal</p>
          </div>
        </div>
        <div class="notice" data-complete-boost="1">
          <p style="margin:0 0 .5rem"><strong>Complete your Spotlight payment</strong> — Annual Spotlight (€90 / year).</p>
          <button class="button">Complete Boost payment</button>
        </div>
      </section>
    </body></html>`)
    const out = path.join(outDir, `${prefix}-console-complete-boost-1280.png`)
    await page.screenshot({ path: out })
    files.push(path.relative(root, out))
    await context.close()
  }

  // Admin queue with Reject and refund (static mock panel via page content injection on admin requires auth —
  // capture a lightweight fixture HTML rendered through the same styles is overkill; instead screenshot a
  // synthetic panel hosted by evaluating into a blank page with console CSS is brittle. Skip if admin
  // redirect; write a dedicated fixture screenshot with Playwright content.)
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await page.setContent(`<!doctype html><html><head><style>
      body{font-family:system-ui,sans-serif;background:#f6f6f4;margin:0;padding:2rem;color:#111}
      .panel{background:#fff;border:1px solid #ddd;border-radius:12px;padding:1.25rem;max-width:720px}
      .row{display:flex;gap:.75rem;align-items:center}
      .tag{display:inline-block;padding:.15rem .55rem;border-radius:999px;font-size:12px;font-weight:600}
      .tag-new{background:#e8f5e9;color:#1b5e20}
      .approved{background:#e8f5e9;color:#1b5e20}
      .pending{background:#fff8e1;color:#8d6e00}
      .muted{color:#555;font-size:14px}
      .actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}
      .button{background:#f5c518;border:0;border-radius:8px;padding:.65rem 1rem;font-weight:600;cursor:pointer}
      .button.secondary{background:#fff;border:1px solid #ccc}
      textarea{width:100%;min-height:56px;border:1px solid #ccc;border-radius:8px;padding:.5rem}
      label{font-size:13px;font-weight:600}
    </style></head><body>
      <section class="panel">
        <div class="row"><h3 style="margin:0">Harbor Desk Coliving</h3><span class="tag tag-new">New listing</span></div>
        <p class="muted">Submitted 14 Apr 2026, 13:05</p>
        <p class="muted">Contact: <strong>Alex Smith</strong></p>
        <p class="muted">Spotlight plan: <strong>Annual Spotlight (€90 / year)</strong>
          <span class="tag approved" data-boost-badge="paid">Paid</span>
        </p>
        <p class="muted" data-paid-boost="1">Stripe yearly · status active. Use Reject and refund to cancel and refund; Request changes keeps the paid Boost.</p>
        <p class="muted">Nothing from this submission is live yet. Check every field.</p>
        <label for="notes">Feedback for the owner</label>
        <textarea id="notes"></textarea>
        <div class="actions">
          <button class="button">Approve and publish</button>
          <button class="button secondary">Request changes</button>
          <button class="button secondary" data-reject-action="1">Reject and refund</button>
        </div>
      </section>
    </body></html>`)
    const out = path.join(outDir, `${prefix}-admin-reject-1280.png`)
    await page.screenshot({ path: out })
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
