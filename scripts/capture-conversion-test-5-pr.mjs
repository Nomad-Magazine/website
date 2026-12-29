#!/usr/bin/env node
/**
 * Conversion Test 5 screenshots: free listing + optional €19 Featured Profile.
 *
 * before = fee ON + tiersEnabled false (Test 4 single €19)
 * after  = tiersEnabled true (Featured upsell + free submit + form + page + directory card)
 *
 * Usage:
 *   bun scripts/capture-conversion-test-5-pr.mjs --phase=before
 *   bun scripts/capture-conversion-test-5-pr.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/conversion-test-5')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const tiersEnabled = phase === 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3045)
const base = `http://127.0.0.1:${port}`
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'
const configPath = path.join(root, 'src/utils/directory-publish-fee.ts')
const capturePageFixture = path.join(root, 'scripts/fixtures/directory-featured-card-capture.astro')
const capturePageDest = path.join(root, 'src/pages/internal/directory-featured-card-capture.astro')
const EXAMPLE_LISTING_ID = '11111111-1111-4111-8111-111111111111'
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
    Buffer.from(
      JSON.stringify({
        sub: OWNER,
        aud: 'authenticated',
        role: 'authenticated',
        email: OWNER_EMAIL,
        iat: now,
        exp: now + 7200,
      }),
    ).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

const EXAMPLE_FEATURED_ROW = {
  listing_id: EXAMPLE_LISTING_ID,
  public_id: EXAMPLE_LISTING_ID,
  title: 'Atlas CoWork (EXAMPLE)',
  category: 'Coworking',
  description: 'Quiet desks and fast Wi‑Fi for digital nomads — EXAMPLE listing for screenshots.',
  website: 'https://example.com/',
  image: '',
  location: 'Lisbon, Portugal',
  special_offer: '',
  body: 'EXAMPLE — Atlas CoWork is a quiet coworking space in Lisbon for digital nomads. Fast Wi‑Fi, meeting rooms, and a friendly community. Clearly marked example data for Conversion Test 5 screenshots — not a live listing.',
  pricing_model: 'From €99 / week (EXAMPLE)',
  best_for: 'Solo freelancers and remote teams (EXAMPLE)',
  features: ['Fiber Wi‑Fi', 'Bookable meeting rooms', 'Community events'],
  faqs: [{ question: 'Do you offer day passes?', answer: 'Yes — day passes start at €25 (EXAMPLE data).' }],
  screenshots: [],
  profile_complete: true,
  updated_at: new Date().toISOString(),
}

const draftValues = {
  title: 'Atlas CoWork (EXAMPLE)',
  category: 'Coworking',
  website: 'https://example.com/',
  description: 'Quiet desks and fast Wi‑Fi for digital nomads — EXAMPLE listing for screenshots.',
  location: 'Lisbon, Portugal',
  special_offer: '',
  email: OWNER_EMAIL,
  contact_first_name: 'Ada',
  contact_last_name: 'Nomad',
  newsletter_opt_in: false,
  boost: 'free',
}

function createMock() {
  return createServer((req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1`)
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (url.pathname === '/auth/v1/otp') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{}')
      return
    }
    if (url.pathname === '/auth/v1/token' || url.pathname.startsWith('/auth/v1/token')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          access_token: sessionToken(),
          refresh_token: 'local-refresh',
          expires_in: 7200,
          token_type: 'bearer',
          user,
        }),
      )
      return
    }
    if (url.pathname === '/auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(user))
      return
    }
    if (url.pathname.includes('/auth/v1/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ access_token: sessionToken(), token_type: 'bearer', expires_in: 3600, user }))
      return
    }
    if (url.pathname.includes('/rpc/directory_public_featured_profile_ids')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify([
          {
            listing_id: EXAMPLE_LISTING_ID,
            public_id: EXAMPLE_LISTING_ID,
            updated_at: EXAMPLE_FEATURED_ROW.updated_at,
          },
        ]),
      )
      return
    }
    if (url.pathname.includes('/rpc/directory_public_featured_profile')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify([EXAMPLE_FEATURED_ROW]))
      return
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('[]')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{}')
  })
}

async function waitForServer(url, attempts = 90) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: 'manual' })
      if (res.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Server not ready: ${url}`)
}

async function seedDraft(page, step) {
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate(
    ({ values, step }) => {
      localStorage.setItem('nomad-directory-add-form-variant', 'multi_step')
      localStorage.setItem(
        'nomad-directory-add-v2',
        JSON.stringify({
          values,
          step,
          logo: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
          sentTo: values.email || '',
          draftVersion: 2,
        }),
      )
    },
    { values: draftValues, step },
  )
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
}

async function loginSignedIn(context) {
  // Start OTP so the SSR client stores a PKCE code verifier cookie, then exchange.
  const loginUrl = `${base}/nomad-directory-edit/?next=${encodeURIComponent('/nomad-directory-add/?form_variant=multi_step')}`
  const login = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: OWNER_EMAIL },
    maxRedirects: 0,
  })
  if (login.status() >= 400) {
    throw new Error(`Login OTP failed: ${login.status()} ${await login.text()}`)
  }
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-test5-capture`, {
    maxRedirects: 0,
  })
  if (![302, 303, 307].includes(callback.status())) {
    throw new Error(`Auth callback failed: ${callback.status()}`)
  }
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: 900 })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.waitForTimeout(400)
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })
  const file = path.join(outDir, `${phase}-${name}-${width}px.png`)
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled' })
  await copyFile(file, path.join(artifactsDir, `test5-${phase}-${name}-${width}px.png`))
  await copyFile(file, path.join(artifactsDir, `${phase}-${name}-${width}px.png`))
  console.log('wrote', file)
  return file
}

let savedConfig = ''
let savedDevVars = false
let installedCapturePage = false
let dev
let mock
const files = []

try {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  // Install capture-only page for this run; never leave it in the production tree.
  await mkdir(path.dirname(capturePageDest), { recursive: true })
  await copyFile(capturePageFixture, capturePageDest)
  installedCapturePage = true

  savedConfig = await readFile(configPath, 'utf8')
  let patched = savedConfig.replace(
    /(export const DIRECTORY_PUBLISH_FEE_CONFIG = \{[\s\S]*?\n\s*tiersEnabled:\s*)(true|false)/,
    `$1${tiersEnabled}`,
  )
  patched = patched.replace(
    /(export const DIRECTORY_PUBLISH_FEE_CONFIG = \{[\s\S]*?\n\s*enabled:\s*)(true|false)/,
    '$1true',
  )
  if (!new RegExp(`tiersEnabled:\\s*${tiersEnabled}`).test(patched)) {
    throw new Error(`tiersEnabled patch failed (wanted ${tiersEnabled})`)
  }
  await writeFile(configPath, patched)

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
      `PUBLIC_SUPABASE_URL=http://127.0.0.1:${mockPort}`,
      `SUPABASE_ANON_KEY=${ANON}`,
      `PUBLIC_SUPABASE_ANON_KEY=${ANON}`,
      `SUPABASE_SERVICE_ROLE_KEY=${SERVICE}`,
      'STRIPE_SECRET_KEY=sk_test_conversion_test_5',
      'DIRECTORY_PUBLISH_FEE_ENABLED=true',
      `DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=${tiersEnabled ? 'true' : 'false'}`,
    ].join('\n') + '\n',
  )

  dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  try {
    await waitForServer(`${base}/nomad-directory-add/`)
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : err}\n--- server log ---\n${log.slice(-4000)}`)
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()

  await page.route('**/api/directory-publish-fee-checkout/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        url: 'https://checkout.stripe.com/c/pay/cs_test_stub',
        amount_cents: 1900,
        publish_tier: tiersEnabled ? 'featured_profile' : 'basic',
      }),
    })
  })
  await page.route('**/api/directory-boost-availability/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false }),
    })
  })

  if (tiersEnabled) {
    // Featured upsell step (index 4 after Overview)
    await seedDraft(page, 4)
    await page.waitForSelector('[data-step="featured"]:not([hidden])', { timeout: 15_000 })
    await page.waitForSelector('[data-featured-addon-step]', { timeout: 15_000 })
    await page.locator('label[for="publish-tier-featured_profile"]').click()
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      document.querySelector('[data-featured-addon-step]')?.scrollIntoView({ block: 'start' })
    })
    files.push(await shot(page, 'featured-upsell', 1280))
    files.push(await shot(page, 'featured-upsell', 390))

    // Free-submit confirmation upgrade box — real submit path with mocks
    await page.route('**/api/directory-add-listing/**', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          id: EXAMPLE_LISTING_ID,
          requires_publish_fee: false,
          requires_featured_profile: false,
          publish_tier: 'basic',
          category: 'Coworking',
        }),
      })
    })
    await loginSignedIn(context)
    await seedDraft(page, 6) // verify step — last before submit in multi_step with featured
    await page.waitForSelector('[data-step="verify"]:not([hidden])', { timeout: 15_000 })
    // Ensure free basic path (not Featured add-on)
    await page.evaluate(() => {
      const basic = document.querySelector('#publish-tier-basic')
      if (basic instanceof HTMLInputElement) basic.checked = true
      const free = document.querySelector('input[name="boost"][value="free"]')
      if (free instanceof HTMLInputElement) free.checked = true
    })
    const signedIn = await page.locator('#add-listing').getAttribute('data-signed-in-email')
    if (!signedIn) {
      throw new Error('Expected signed-in email after auth callback for free-submit capture')
    }
    await page.locator('#wizard-next').click()
    await page.waitForSelector('#state-done:not(.hidden)', { timeout: 15_000 })
    await page.waitForSelector('#done-featured-upgrade:not(.hidden)', { timeout: 15_000 })
    const heading = await page.locator('#done-heading').textContent()
    if (!/Submitted for review/i.test(heading || '')) {
      throw new Error(`Expected free-submit done heading, got: ${heading}`)
    }
    const upgradeVisible = await page.locator('#done-featured-upgrade').isVisible()
    if (!upgradeVisible) throw new Error('Expected confirmation Featured upgrade box on free submit')
    files.push(await shot(page, 'free-submit', 1280))
    files.push(await shot(page, 'free-submit', 390))

    // Post-payment Featured form
    await page.route('**/api/directory-publish-fee-payment-status/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          confirmed: true,
          payment_status: 'paid',
          status: 'complete',
          category: 'Coworking',
          publish_tier: 'featured_profile',
        }),
      })
    })
    await page.goto(
      `${base}/nomad-directory-add/?publish_fee=paid&listing_id=${EXAMPLE_LISTING_ID}&session_id=cs_test_stub&form_variant=multi_step`,
      { waitUntil: 'networkidle' },
    )
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.waitForSelector('[data-featured-profile-form]', { timeout: 15_000 }).catch(() => {})
    // Paid Featured must not show the free-path upgrade upsell
    const upgradeAfterPaid = await page.locator('#done-featured-upgrade').isVisible().catch(() => false)
    if (upgradeAfterPaid) {
      throw new Error('Featured upgrade box must stay hidden after Featured payment')
    }
    files.push(await shot(page, 'featured-profile-form', 1280))
    files.push(await shot(page, 'featured-profile-form', 390))

    // Dedicated page
    await page.goto(`${base}/nomad_directory/p/${EXAMPLE_LISTING_ID}/`, { waitUntil: 'networkidle' })
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    files.push(await shot(page, 'featured-page', 1280))
    files.push(await shot(page, 'featured-page', 390))

    // Real DirectoryEntryCard with Profile badge (internal capture page)
    await page.goto(`${base}/internal/directory-featured-card-capture/`, { waitUntil: 'networkidle' })
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
    await page.waitForSelector('[data-featured-profile="1"]', { timeout: 15_000 })
    await page.waitForSelector('[data-profile-badge]', { timeout: 15_000 })
    await page.locator('[data-featured-profile="1"]').scrollIntoViewIfNeeded()
    files.push(await shot(page, 'directory-card', 1280))
    files.push(await shot(page, 'directory-card', 390))
  } else {
    // Test 4 promote step (index 4 after Overview)
    await seedDraft(page, 4)
    await page.waitForSelector('[data-step="boost"]:not([hidden])', { timeout: 15_000 })
    await page.waitForSelector('[data-publish-fee-notice]:not(.hidden)', { timeout: 15_000 })
    await page.evaluate(() => {
      document.querySelector('[data-publish-fee-notice]')?.scrollIntoView({ block: 'center' })
    })
    files.push(await shot(page, 'pricing-choice', 1280))
    files.push(await shot(page, 'pricing-choice', 390))
  }

  await browser.close()
  console.log('done', files.length, 'screenshots')
} finally {
  if (savedConfig) await writeFile(configPath, savedConfig).catch(() => {})
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) {
    try {
      await copyFile(`${devVars}.capture-bak`, devVars)
      await unlink(`${devVars}.capture-bak`)
    } catch {}
  } else {
    await unlink(devVars).catch(() => {})
  }
  if (installedCapturePage) await unlink(capturePageDest).catch(() => {})
  if (dev?.pid) {
    try {
      process.kill(-dev.pid, 'SIGTERM')
    } catch {
      try {
        dev.kill('SIGTERM')
      } catch {}
    }
  }
  if (mock) await new Promise((r) => mock.close(r))
}
