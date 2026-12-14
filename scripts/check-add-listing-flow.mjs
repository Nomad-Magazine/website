#!/usr/bin/env node
/**
 * End-to-end walk of the public add-listing wizard (/nomad-directory-add/) against bun run dev
 * with a local, stateful mock Supabase. No production calls and no emails: the "magic link" is the
 * local /auth/callback/ URL the mock would have issued.
 *
 * Usage: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome node scripts/check-add-listing-flow.mjs --out=pr-assets/add-listing --logo=/path/logo.png
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const devVars = path.join(root, '.dev.vars')
const outDir = path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'pr-assets/add-listing'))
const logoPath = process.argv.find((a) => a.startsWith('--logo='))?.slice(7)
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3043)
const base = 'http://127.0.0.1:' + port
const OWNER = '00000000-0000-4000-8000-0000000000a1'
const OWNER_EMAIL = 'owner@example.com'

const user = {
  id: OWNER,
  email: OWNER_EMAIL,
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
    Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 })).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

// Mock database state
const db = { listings: [], logos: new Map(), otp: [], admin: false, unhandled: new Set() }
let seq = 0

async function bodyRaw(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}
async function bodyJson(req) {
  const raw = (await bodyRaw(req)).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}
function eqFilter(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    const m = op.match(/^eq\.(.+)$/)
    if (m && !['select', 'order', 'limit'].includes(key)) out = out.filter((row) => String(row[key]) === m[1])
  }
  return out
}

function createMock() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    const send = (status, data) => {
      res.statusCode = status
      res.end(typeof data === 'string' ? data : JSON.stringify(data))
    }
    try {
      const p = url.pathname
      if (p === '/auth/v1/otp') {
        const body = await bodyJson(req)
        db.otp.push({ email: body.email, redirect_to: url.searchParams.get('redirect_to') })
        return send(200, {})
      }
      if (p === '/auth/v1/token') return send(200, { access_token: sessionToken(), refresh_token: 'local-refresh', expires_in: 7200, token_type: 'bearer', user })
      if (p === '/auth/v1/user') return send(200, user)
      if (p.startsWith('/storage/v1/object/public/directory-owner-logos/')) {
        const bytes = db.logos.get(decodeURIComponent(p.slice('/storage/v1/object/public/directory-owner-logos/'.length)))
        if (!bytes) return send(404, { message: 'not found' })
        res.setHeader('Content-Type', 'image/webp')
        return res.end(bytes)
      }
      if (p.startsWith('/storage/v1/object/directory-owner-logos/') && req.method === 'POST') {
        const name = decodeURIComponent(p.slice('/storage/v1/object/directory-owner-logos/'.length))
        assert.ok(name.startsWith(OWNER + '/'), 'logo stored in owner folder')
        db.logos.set(name, await bodyRaw(req))
        return send(200, { Id: 'logo-' + db.logos.size, Key: 'directory-owner-logos/' + name })
      }
      if (p === '/rest/v1/rpc/directory_is_admin') return send(200, db.admin ? 'true' : 'false')
      if (p === '/rest/v1/rpc/directory_save_listing' || p.startsWith('/rest/v1/rpc/directory_save_listing?')) {
        const args = await bodyJson(req)
        assert.equal(args.p_id, null)
        assert.equal(args.p_submit, true)
        const payload = args.p_payload
        assert.deepEqual(Object.keys(payload).sort(), ['category', 'description', 'image', 'location', 'special_offer', 'title', 'website'])
        assert.match(payload.website, /^https:\/\/[a-zA-Z0-9][^\s]+$/)
        assert.ok(payload.description.length >= 1 && payload.title.length >= 2)
        if (payload.image) assert.ok(db.logos.has(payload.image.replace('storage://', '')), 'logo uploaded before save')
        const id = '30000000-0000-4000-8000-' + String(++seq).padStart(12, '0')
        const now = new Date().toISOString()
        assert.ok(payload.image.startsWith('storage://'), 'logo required on submit')
        db.listings.push({
          id,
          owner_id: OWNER,
          legacy_id: null,
          draft: payload,
          published: null,
          status: 'pending',
          review_notes: '',
          version: 1,
          created_at: now,
          updated_at: now,
          contact_first_name: args.p_contact_first_name || '',
          contact_last_name: args.p_contact_last_name || '',
          newsletter_opt_in: Boolean(args.p_newsletter_opt_in),
          boost_plan: args.p_boost_plan || 'free',
        })
        return send(200, JSON.stringify(id))
      }
      if (p === '/rest/v1/rpc/directory_review') {
        const args = await bodyJson(req)
        const row = db.listings.find((item) => item.id === args.p_id && item.version === args.p_version)
        if (!db.admin || !row) return send(400, { message: 'Review failed' })
        Object.assign(row, args.p_approve ? { status: 'approved', published: row.draft } : { status: 'rejected' }, { review_notes: args.p_notes, version: row.version + 1 })
        return send(200, 'null')
      }
      if (p === '/rest/v1/rpc/directory_public_listings') {
        return send(200, db.listings.filter((row) => row.published).map((row) => ({ id: row.id, payload: row.published })))
      }
      if (p === '/rest/v1/directory_managed_listings') {
        const rows = eqFilter(db.listings, url.searchParams)
        if ((req.headers.accept || '').includes('vnd.pgrst.object')) return rows[0] ? send(200, rows[0]) : send(406, { message: 'No rows' })
        return send(200, rows)
      }
      if (p.startsWith('/rest/v1/rpc/')) {
        db.unhandled.add(p)
        return send(200, [])
      }
      if (p.startsWith('/rest/v1/')) {
        db.unhandled.add(p)
        return send(200, [])
      }
      db.unhandled.add(req.method + ' ' + p)
      return send(404, { message: 'Unhandled mock route ' + p })
    } catch (error) {
      console.error('[mock]', error)
      return send(500, { message: String(error) })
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
  throw new Error('Dev server did not start: ' + url)
}

const files = []
async function shot(page, name, width, fullPage = true) {
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForTimeout(350)
  const out = path.join(outDir, 'after-' + name + '-' + width + '.png')
  // Wizard screens: crop from the top of the page to just below the form (the site footer adds nothing).
  const wizard = fullPage === 'wizard' ? await page.locator('#add-listing').boundingBox() : null
  if (wizard) {
    const scrollY = await page.evaluate(() => window.scrollY)
    await page.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width, height: Math.ceil(wizard.y + scrollY + wizard.height + 48) } })
  } else await page.screenshot({ path: out, fullPage })
  files.push(out)
}
const visible = (page, selector) => page.locator(selector).isVisible()
const stepLabel = (page) => page.locator('#progress-label').textContent()

async function walk(browser, { width, height, label, boost, mobile }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 })
  const page = await context.newPage()
  // Pay-at-submit Boost: mock Stripe checkout redirect back to the wizard done screen.
  await page.route('**/api/directory-sponsorship-checkout/', async (route) => {
    const post = route.request().postDataJSON() || {}
    const listingId = post.listing_id || '00000000-0000-4000-8000-000000000099'
    const plan = post.plan === 'yearly' ? 'yearly' : 'monthly'
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        url:
          base +
          '/nomad-directory-add/?boost=paid&listing_id=' +
          encodeURIComponent(listingId) +
          '&plan=' +
          plan +
          '&session_id=cs_test_flow',
      }),
    })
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
  await page.route('**/api/directory-boost-availability/', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false, max: 4 }),
    })
  })
  const consoleErrors = []
  page.on('pageerror', (err) => consoleErrors.push(String(err)))
  const s = (name, full = 'wizard') => shot(page, label + name, width, full)
  const title = mobile ? 'Summit Remote Hub' : 'Harbor Desk Coliving'
  const res = await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
  assert.equal(res.status(), 200)
  assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/)
  assert.equal(await stepLabel(page), 'Step 1 of 5')
  assert.equal(await visible(page, '#wizard-back'), false, 'no Back on step 1')
  await s('1-business')

  // Step 1 validation
  await page.click('#wizard-next')
  for (const id of ['title-error', 'category-error', 'website-error']) assert.equal(await visible(page, '#' + id), true, id)
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'title')
  await s('1-business-errors')
  await page.fill('#title', title)
  await page.selectOption('#category', mobile ? 'Coworking' : 'Coliving')
  await page.fill('#website', mobile ? 'http://summit.example/' : 'harbor-desk.example')
  await page.click('#wizard-next')
  assert.equal(await stepLabel(page), 'Step 2 of 5')

  // Step 2 details
  await page.fill('#description', 'A friendly coliving space for remote workers with quiet desks, weekly community meals and strong Wi-Fi.')
  await page.fill('#location', mobile ? 'Bansko, Bulgaria' : 'Lisbon, Portugal')
  if (!mobile) {
    await page.click('#offer-details summary')
    await page.fill('#special_offer', 'One free community dinner for Nomad Magazine readers.')
  }
  await s('2-details')
  await page.click('#wizard-next')
  assert.equal(await stepLabel(page), 'Step 3 of 5')
  assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Next')

  // Step 3 logo is required — Next without a logo shows an inline error.
  await page.click('#wizard-next')
  assert.equal((await page.locator('#logo-error').textContent()).trim(), 'Upload a logo to continue.')
  assert.ok(logoPath, 'logo fixture required now that Step 3 logo upload is mandatory')
  await page.setInputFiles('#logo', logoPath)
  await page.waitForSelector('#logo-image:not(.hidden)')
  {
    const src = await page.locator('#logo-image').getAttribute('src')
    assert.ok(src.startsWith('data:image/webp'), 'logo converted to WebP')
  }
  assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Next')
  await s('3-logo')

  // Refresh keeps the step, fields and logo
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await stepLabel(page), 'Step 3 of 5', 'step kept after refresh')
  assert.equal(await visible(page, '#logo-image'), true, 'logo kept after refresh')
  // Back keeps the values
  await page.click('#wizard-back')
  assert.equal(await stepLabel(page), 'Step 2 of 5')
  assert.match(await page.locator('#description').inputValue(), /friendly coliving/)
  await page.click('#wizard-back')
  assert.equal(await page.locator('#title').inputValue(), title)
  assert.equal(await page.locator('#website').inputValue(), mobile ? 'http://summit.example/' : 'harbor-desk.example')
  await page.click('#wizard-next')
  await page.click('#wizard-next')
  await page.click('#wizard-next')
  assert.equal(await stepLabel(page), 'Step 4 of 5')

  // Step 4 Boost upsell (monthly is the recommended default)
  assert.equal(await page.locator('#card-title').textContent(), title)
  assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Continue to secure payment')
  assert.equal(await page.locator('input[name="boost"][value="monthly"]').isChecked(), true)
  assert.equal(await page.locator('#boost-sold-out').isHidden(), true)
  assert.equal(await page.locator('label.boost-option:has(input[value="free"])').count(), 1)
  await s('4-preview-upsell')
  if (boost && boost !== 'free') {
    await page.click('label.boost-option:has(input[value="' + boost + '"])')
    assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Continue to secure payment')
    await s('4-preview-upsell-' + boost + '-selected')
    await page.click('#wizard-next')
  } else {
    // Free path: third plan card (also covers boost === 'free' and undefined)
    await page.click('label.boost-option:has(input[value="free"])')
    assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Continue with free listing')
    await page.click('#wizard-next')
  }
  assert.equal(await stepLabel(page), 'Step 5 of 5')

  // Step 5 email and contact names
  assert.equal((await page.locator('#wizard-next').textContent()).trim(), 'Send verification link')
  await page.fill('#email', 'not-an-email')
  await page.click('#wizard-next')
  assert.equal(await visible(page, '#email-error'), true)
  await s('5-email-errors')
  await page.fill('#email', OWNER_EMAIL)
  await page.fill('#contact_first_name', 'Alex')
  await page.fill('#contact_last_name', 'Johnson')
  await s('5-email')
  const otpBefore = db.otp.length
  await page.click('#wizard-next')
  await page.waitForSelector('#state-check-email:not(.hidden)')
  assert.equal(db.otp.length, otpBefore + 1, 'one sign-in link requested')
  assert.equal(db.otp.at(-1).email, OWNER_EMAIL)
  assert.equal(new URL(db.otp.at(-1).redirect_to).pathname, '/auth/callback/')
  await s('6-check-email')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await visible(page, '#state-check-email'), true, 'check-email screen kept after refresh')
  assert.equal(db.listings.length, 0 + (mobile ? 1 : 0), 'nothing saved before verification')

  // The magic link: Supabase sends the visitor to /auth/callback/ (here with a mock PKCE code)
  await page.goto(base + '/auth/callback/?code=fixture-add-listing', { waitUntil: 'networkidle' })
  await page.waitForSelector('#state-done:not(.hidden)', { timeout: 20000 })
  assert.equal(new URL(page.url()).pathname, '/nomad-directory-add/')
  assert.equal(await page.locator('#done-title').textContent(), title)
  if (boost) {
    assert.equal(await visible(page, '#done-boost-paid'), true)
    assert.match(await page.locator('#done-heading').textContent(), /Boost paid/i)
  } else {
    assert.equal(await visible(page, '#done-boost-paid'), false)
    assert.equal(await visible(page, '#done-boost-canceled'), false)
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('nomad-directory-add-v1')), null, 'saved form cleared after submit')
  await s('7-submitted')
  const saved = db.listings.at(-1)
  assert.equal(saved.status, 'pending')
  assert.equal(saved.owner_id, OWNER)
  assert.equal(saved.draft.title, title)
  assert.equal(saved.draft.website, mobile ? 'https://summit.example/' : 'https://harbor-desk.example')
  assert.equal(saved.contact_first_name, 'Alex')
  assert.equal(saved.contact_last_name, 'Johnson')
  assert.match(saved.draft.image, /^storage:\/\/[a-f0-9-]+\/[a-f0-9-]+\.webp$/)
  {
    const bytes = db.logos.get(saved.draft.image.slice(10))
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF')
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP')
  }
  assert.equal(saved.boost_plan || 'free', boost || 'free')

  // Admin queue shows it as a new listing; approve publishes it
  db.admin = true
  await page.goto(base + '/console/admin/directory/', { waitUntil: 'networkidle' })
  const reviewForm = page.locator('form[aria-label="Review ' + title + '"]')
  assert.equal(await reviewForm.count(), 1, 'listing in review queue')
  const queueText = await page.locator('main').textContent()
  assert.match(queueText, /New listing/)
  assert.equal(await reviewForm.locator('button[value=changes]').count(), 1, 'Request changes action')
  assert.equal(await reviewForm.locator('button[value=reject]').count(), 1, 'Reject action for new listing')
  await s('8-admin-queue', true)
  await reviewForm.locator('button[value=approve]').click()
  await page.waitForLoadState('networkidle')
  assert.equal(saved.status, 'approved')
  assert.deepEqual(saved.published, saved.draft)
  db.admin = false
  await page.goto(base + '/nomad_directory/', { waitUntil: 'networkidle', timeout: 120000 })
  const card = page.locator('text=' + title).first()
  assert.ok(await card.count(), 'approved listing on the public directory')
  await card.scrollIntoViewIfNeeded()
  await s('9-public-directory', false)

  if (consoleErrors.length) throw new Error('Page errors: ' + consoleErrors.join('\n'))
  return { context, page }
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
    await copyFile(devVars, devVars + '.flow-bak')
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
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })

  // Before: today's ways to add a listing (unchanged by this PR)
  for (const [width, height, suffix] of [[1280, 900, ''], [390, 844, '-mobile']]) {
    const ctx = await browser.newContext({ viewport: { width, height } })
    const pg = await ctx.newPage()
    const before = await pg.goto(base + '/nomad-directory-submit/', { waitUntil: 'networkidle' })
    assert.equal(new URL(pg.url()).pathname, '/nomad-directory-edit/')
    await pg.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    const out = path.join(outDir, 'before-add-listing-signed-out' + suffix + '-' + width + '.png')
    await pg.screenshot({ path: out })
    files.push(out)
    await ctx.close()
  }

  const desktop = await walk(browser, { width: 1280, height: 900, label: '', boost: 'monthly', mobile: false })
  const mobile = await walk(browser, { width: 390, height: 844, label: 'mobile-', boost: null, mobile: true })

  // Already signed in: last step submits directly, no email needed, but names required
  const pg = desktop.page
  await pg.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
  await pg.evaluate(() =>
    localStorage.setItem(
      'nomad-directory-add-v1',
      JSON.stringify({ values: { title: 'Signed In Studio', category: 'Coworking', website: 'https://studio.example', description: 'Quiet studio desks for remote workers in the old town.', location: '', special_offer: '', boost: 'free', email: '', contact_first_name: 'Jordan', contact_last_name: 'Smith' }, step: 4, logo: 'data:image/webp;base64,UklGRlAAAABXRUJQVlA4IEQAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACBupqAK8QtyAAD+74kH//3T17T17T1/MH//8Q1OOPpYAAAAAA==', sentTo: '' }),
    ),
  )
  await pg.reload({ waitUntil: 'networkidle' })
  assert.equal(await visible(pg, '#verify-signed-in'), true)
  assert.equal((await pg.locator('#wizard-next').textContent()).trim(), 'Submit for review')
  await shot(pg, 'signed-in-5-submit', 1280, 'wizard')
  const otpCount = db.otp.length
  await pg.click('#wizard-next')
  await pg.waitForSelector('#state-done:not(.hidden)')
  assert.equal(db.otp.length, otpCount, 'no email when already signed in')
  assert.equal(db.listings.at(-1).draft.title, 'Signed In Studio')
  assert.equal(db.listings.at(-1).status, 'pending')
  assert.equal(db.listings.at(-1).contact_first_name, 'Jordan')
  assert.equal(db.listings.at(-1).contact_last_name, 'Smith')

  // Verified link opened in a browser without the saved form
  await pg.goto(base + '/nomad-directory-add/?verified=1', { waitUntil: 'networkidle' })
  assert.equal(await visible(pg, '#state-missing'), true)
  await shot(pg, 'verified-no-draft', 1280, 'wizard')

  // Signed-out submit is refused by the API
  const anon = await fetch(base + '/api/directory-add-listing/', { method: 'POST', headers: { Origin: base }, body: new URLSearchParams({ intent: 'submit', title: 'X' }) })
  assert.equal(anon.status, 401)
  const crossOrigin = await fetch(base + '/api/directory-add-listing/', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: new URLSearchParams({ intent: 'send-link', email: 'a@b.co' }) })
  assert.equal(crossOrigin.status, 403)

  await desktop.context.close()
  await mobile.context.close()
  await browser.close()
  console.log(JSON.stringify({ ok: true, listings: db.listings.map((l) => ({ title: l.draft.title, status: l.status, image: Boolean(l.draft.image) })), otpRequests: db.otp.length, unhandledMockRoutes: [...db.unhandled], files: files.map((f) => path.relative(root, f)) }, null, 2))
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (savedDevVars) await copyFile(devVars + '.flow-bak', devVars).then(() => unlink(devVars + '.flow-bak'))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}
