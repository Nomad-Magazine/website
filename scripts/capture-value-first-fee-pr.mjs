#!/usr/bin/env node
/**
 * Before/after screenshots for value-first €19 publish-fee copy.
 *
 * before = production (fee-leading first screen)
 * after  = local astro dev with DIRECTORY_PUBLISH_FEE_ENABLED=true
 *
 * Usage:
 *   bun scripts/capture-value-first-fee-pr.mjs --phase=before
 *   bun scripts/capture-value-first-fee-pr.mjs --phase=after
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, copyFile, writeFile, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/value-first-fee')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3041)
const prodBase = 'https://nomad-magazine.com'
const localBase = `http://127.0.0.1:${port}`
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'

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
    if (url.pathname.includes('/auth/v1/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ access_token: 'x', token_type: 'bearer', expires_in: 3600, user: null }))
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

async function waitForServer(url, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: 'manual' })
      if (res.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Server not ready: ${url}`)
}

async function shot(page, name, width, height, { fullPage = false } = {}) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(250)
  const file = `${phase}-${name}-${width}px.png`
  const dest = path.join(outDir, file)
  await page.screenshot({ path: dest, fullPage })
  try {
    await mkdir(artifactsDir, { recursive: true })
    await copyFile(dest, path.join(artifactsDir, file))
  } catch {
    /* optional */
  }
  const dims = await page.evaluate(() => ({
    iw: window.innerWidth,
    ih: window.innerHeight,
  }))
  console.log('wrote', dest, dims, { fullPage })
  return dest
}

async function seedPromote(page, base, variant) {
  // before (prod): no intro step. after (local): intro is step 0 (v2 draft key).
  const step =
    phase === 'before'
      ? variant === 'single_page'
        ? 2
        : 3
      : variant === 'single_page'
        ? 3
        : 4
  const storageKey = phase === 'before' ? 'nomad-directory-add-v1' : 'nomad-directory-add-v2'
  await page.goto(`${base}/nomad-directory-add/?form_variant=${variant}`, {
    waitUntil: 'networkidle',
    timeout: 60_000,
  })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate(
    ({ step, variant, storageKey }) => {
      localStorage.setItem('nomad-directory-add-form-variant', variant)
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          values: {
            title: 'Harbor Desk Coworking',
            category: 'Coworking',
            website: 'https://example.com/',
            description: 'A listing used for value-first publish-fee screenshots.',
            location: 'Lisbon, Portugal',
            special_offer: '',
            email: 'owner@example.com',
            contact_first_name: 'Ada',
            contact_last_name: 'Nomad',
            newsletter_opt_in: false,
            boost: 'free',
          },
          step,
          logo: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
          sentTo: '',
          draftVersion: 2,
        }),
      )
    },
    { step, variant, storageKey },
  )
  await page.goto(`${base}/nomad-directory-add/?form_variant=${variant}`, {
    waitUntil: 'networkidle',
    timeout: 60_000,
  })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForSelector('[data-step="boost"]:not([hidden])', { timeout: 20_000 })
  await page.waitForTimeout(300)
}

async function captureAt(base) {
  const files = []
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()

  await page.route('**/api/directory-boost-availability/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false }),
    })
  })

  try {
    for (const width of [1280, 390]) {
      const height = width === 1280 ? 1600 : 2000

      // First screen multi_step
      await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      })
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await page.evaluate(() => {
        localStorage.setItem('nomad-directory-add-form-variant', 'multi_step')
        localStorage.removeItem('nomad-directory-add-v1')
        localStorage.removeItem('nomad-directory-add-v2')
      })
      await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      })
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      if (phase === 'after') {
        await page.waitForSelector('[data-value-intro]', { timeout: 15_000 })
        await page.waitForSelector('[data-intro-card-preview]', { timeout: 10_000 })
        await page.waitForSelector('[data-social-proof]', { timeout: 10_000 })
      }
      files.push(await shot(page, 'first-screen-multi', width, height, { fullPage: true }))

      // First screen single_page
      await page.evaluate(() => {
        localStorage.setItem('nomad-directory-add-form-variant', 'single_page')
        localStorage.removeItem('nomad-directory-add-v1')
        localStorage.removeItem('nomad-directory-add-v2')
      })
      await page.goto(`${base}/nomad-directory-add/?form_variant=single_page`, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      })
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      files.push(await shot(page, 'first-screen-single', width, height, { fullPage: true }))

      // Rollback first screen (gated hero, no all-categories value pitch)
      if (phase === 'after') {
        await page.evaluate(() => {
          localStorage.setItem('nomad-directory-add-form-variant', 'multi_step')
          localStorage.removeItem('nomad-directory-add-v1')
          localStorage.removeItem('nomad-directory-add-v2')
        })
        await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, {
          waitUntil: 'networkidle',
          timeout: 60_000,
        })
        await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
        await page.evaluate(() => {
          const root = document.getElementById('add-listing')
          root.dataset.publishFeeAllCategories = '0'
          const intro = document.getElementById('add-listing-intro')
          if (intro) {
            intro.classList.remove('hidden')
            intro.textContent =
              'Most categories are free; high-volume categories (eSIM, TravelTech, Software, App) are €19 once for a permanent listing. Edits stay free anytime. Every listing is reviewed before it goes live.'
          }
          for (const el of document.querySelectorAll('[data-why-not-free], [data-value-price]')) {
            el.classList.add('hidden')
          }
          const benefits = document.querySelectorAll('[data-value-benefits] li span')
          const last = benefits[benefits.length - 1]
          if (last) last.textContent = 'A permanent home: stays live after review, free edits anytime.'
          const next = document.getElementById('wizard-next')
          if (next) next.textContent = 'Continue — create my listing'
        })
        await page.waitForTimeout(200)
        files.push(await shot(page, 'rollback-first-screen-multi', width, height, { fullPage: true }))
      }

      // Promote multi_step
      await seedPromote(page, base, 'multi_step')
      if (phase === 'after') {
        await page.evaluate(() => {
          document.querySelector('[data-boost-plan-cards]')?.scrollIntoView({ block: 'center' })
        })
        await page.waitForTimeout(200)
        files.push(await shot(page, 'promote-multi', width, 900, { fullPage: true }))
      } else {
        files.push(await shot(page, 'promote-multi', width, 900))
      }

      // Done screens (publish fee pending / unconfirmed)
      if (phase === 'after') {
        await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, {
          waitUntil: 'networkidle',
          timeout: 60_000,
        })
        await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
        await page.evaluate(() => {
          document.getElementById('wizard')?.classList.add('hidden')
          document.getElementById('wizard-progress')?.classList.add('hidden')
          const done = document.getElementById('state-done')
          done?.classList.remove('hidden')
          const heading = document.getElementById('done-heading')
          if (heading) {
            heading.textContent = 'Your listing is saved — finish your €19 listing to send it for review'
          }
          const title = document.getElementById('done-title')
          if (title) title.textContent = 'Harbor Desk Coworking'
          document.getElementById('done-publish-fee-pending')?.classList.remove('hidden')
          const pay = document.getElementById('done-complete-payment')
          if (pay) {
            pay.hidden = false
            pay.textContent = 'Finish my €19 listing'
          }
        })
        await page.waitForTimeout(200)
        files.push(await shot(page, 'done-publish-fee-pending', width, 900))
      }

      // Directory CTA
      await page.goto(`${base}/nomad_directory/`, { waitUntil: 'networkidle', timeout: 60_000 })
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      files.push(await shot(page, 'directory-cta', width, 900))
    }
  } finally {
    await browser.close()
  }
  return files
}

async function main() {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  if (phase === 'before') {
    const files = await captureAt(prodBase)
    await writeFile(path.join(outDir, 'before-manifest.txt'), `from ${prodBase}\n${files.join('\n')}\n`)
    console.log(JSON.stringify({ phase, files }, null, 2))
    return
  }

  let mock
  let dev
  let savedDevVars = false
  try {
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
        'STRIPE_SECRET_KEY=sk_test_value_first_capture',
        'DIRECTORY_PUBLISH_FEE_ENABLED=true',
      ].join('\n') + '\n',
    )

    dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
      cwd: root,
      env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let log = ''
    dev.stdout?.on('data', (d) => (log += d))
    dev.stderr?.on('data', (d) => (log += d))

    try {
      await waitForServer(`${localBase}/nomad-directory-add/`)
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- server log ---\n${log.slice(-4000)}`)
    }

    const files = await captureAt(localBase)
    await writeFile(path.join(outDir, 'after-manifest.txt'), `from ${localBase}\n${files.join('\n')}\n`)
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
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
