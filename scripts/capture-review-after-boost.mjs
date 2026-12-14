#!/usr/bin/env node
/**
 * Screenshot: post-Boost confirmation showing €129 page-only review offer
 * (Boost just paid; webhook may not have landed yet).
 */
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { REVIEW_OFFER_COPY, reviewOfferAfterBoostPayment } from '../src/utils/directory-review-offer.ts'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.resolve(
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ??
    path.join(root, 'pr-assets/review-after-boost'),
)
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 4341)
const base = `http://127.0.0.1:${port}`
const LISTING_ID = '30000000-0000-4000-8000-000000000001'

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

const offer = reviewOfferAfterBoostPayment('review_bundle', true)
const priceLine = offer === 'review_bundle' ? REVIEW_OFFER_COPY.bundleLine : REVIEW_OFFER_COPY.pageLine
const benefits = [...REVIEW_OFFER_COPY.benefits]

await mkdir(outDir, { recursive: true })
const dev = spawn('bun', ['run', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
  cwd: root,
  env: { ...process.env, PATH: process.env.HOME + '/.bun/bin:' + process.env.PATH },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
})
let log = ''
dev.stdout?.on('data', (d) => (log += d))
dev.stderr?.on('data', (d) => (log += d))

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/local/bin/google-chrome',
})

try {
  await waitForServer(base + '/nomad-directory-add/')
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle' })
  await page.evaluate(
    ({ listingId, copy, priceLine, benefits, offer }) => {
      const byId = (id) => document.getElementById(id)
      byId('wizard')?.classList.add('hidden')
      ;['state-submitting', 'state-check-email', 'state-missing', 'state-cross-browser'].forEach((id) =>
        byId(id)?.classList.add('hidden'),
      )
      const done = byId('state-done')
      done?.classList.remove('hidden')
      byId('done-title').textContent = 'Harbor Desk Coliving'
      byId('done-heading').textContent = 'Submitted for review'
      byId('done-boost-paid')?.classList.remove('hidden')
      byId('done-boost-paid-lead').textContent = 'Payment received'
      byId('done-boost-plan-paid').textContent = 'Monthly (€19/month)'
      ;['done-boost-canceled', 'done-boost-sold-out', 'done-boost-waitlist-confirmed', 'done-review-paid'].forEach(
        (id) => byId(id)?.classList.add('hidden'),
      )
      const pay = byId('done-complete-payment')
      if (pay) pay.hidden = true
      const mount = byId('done-review-offer')
      if (!mount) return
      mount.classList.remove('hidden')
      mount.innerHTML = `<aside class="rounded-2xl border border-yellow-300 bg-white shadow-sm p-5 md:p-6 space-y-4" data-review-offer="${offer}" data-listing-id="${listingId}">
        <div>
          <h3 class="text-lg md:text-xl font-bold text-gray-900">${copy.heading}</h3>
          <p class="mt-2 text-sm font-semibold text-gray-800">${priceLine}</p>
        </div>
        <ul class="space-y-2">${benefits
          .map(
            (line) =>
              `<li class="flex items-start gap-2 text-sm text-gray-700"><span class="mt-0.5 text-yellow-500" aria-hidden="true">✓</span><span>${line}</span></li>`,
          )
          .join('')}</ul>
        <p class="text-xs text-gray-500">${copy.finePrint}</p>
        <div class="flex flex-col sm:flex-row gap-3 pt-1">
          <button type="button" class="inline-flex items-center justify-center px-7 py-3 bg-yellow-400 text-black font-semibold rounded-lg">${copy.button}</button>
          <button type="button" class="inline-flex items-center justify-center px-5 py-3 border border-gray-300 text-gray-900 bg-white rounded-lg">${copy.dismiss}</button>
        </div>
      </aside>`
    },
    { listingId: LISTING_ID, copy: REVIEW_OFFER_COPY, priceLine, benefits, offer },
  )
  await page.waitForSelector('#done-review-offer:not(.hidden) [data-review-offer="review_page"]')
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForTimeout(400)
  const out = path.join(outDir, 'after-boost-paid-review-page-1280.png')
  await page.screenshot({ path: out, fullPage: true })
  console.log('wrote', out)
  await context.close()
} catch (err) {
  console.error(log.slice(-3000))
  throw err
} finally {
  await browser.close().catch(() => {})
  try {
    process.kill(-dev.pid, 'SIGTERM')
  } catch {
    try {
      process.kill(dev.pid, 'SIGTERM')
    } catch {}
  }
}
