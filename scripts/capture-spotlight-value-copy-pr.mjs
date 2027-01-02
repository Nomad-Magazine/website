#!/usr/bin/env node
/**
 * Before/after screenshots for Spotlight value-first copy PR.
 * before = production, after = local preview (or --after-url).
 *
 * bun scripts/capture-spotlight-value-copy-pr.mjs \
 *   --before-url=https://nomad-magazine.com \
 *   --after-url=http://127.0.0.1:4321 \
 *   --out=/opt/cursor/artifacts/spotlight-value-copy
 */
import { createRequire } from 'node:module'
import { mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outArg = process.argv.find((a) => a.startsWith('--out='))
const beforeArg = process.argv.find((a) => a.startsWith('--before-url='))
const afterArg = process.argv.find((a) => a.startsWith('--after-url='))
const outDir = path.resolve(outArg?.slice(6) ?? '/opt/cursor/artifacts/spotlight-value-copy')
const repoOut = path.join(root, 'pr-assets/spotlight-value-copy')
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')

const viewports = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 1200 },
]

async function fulfillAvailability(page) {
  await page.route('**/api/directory-boost-availability/', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false, max: 4, occupied: 0, spots_left: 4 }),
    })
  })
}

async function shot(page, dest) {
  await page.screenshot({ path: dest, fullPage: false, animations: 'disabled' })
  await copyFile(dest, path.join(repoOut, path.basename(dest)))
  console.log('wrote', path.basename(dest))
}

async function captureFeature(page, base, label, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await fulfillAvailability(page)
  const res = await page.goto(`${base}/feature-your-business/`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  })
  if (!res?.ok() && res?.status() !== 304) {
    throw new Error(`${base}/feature-your-business/ → ${res?.status()}`)
  }
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.waitForSelector('h1, [data-boost-plan-cards]', { timeout: 20000 })
  await page.waitForTimeout(500)
  await shot(page, path.join(outDir, `${label}-feature-your-business-${viewport.name}.png`))
  await page.unroute('**/api/directory-boost-availability/').catch(() => {})
}

async function captureCard(page, base, label, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  const res = await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  if (!res?.ok() && res?.status() !== 304) throw new Error(`${base}/ → ${res?.status()}`)
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  // Wait for injected spotlight CTA card
  await page.waitForFunction(
    () => Boolean(document.querySelector('[data-spotlight-cta="want-to-be-here"]')),
    { timeout: 30000 },
  )
  const card = page.locator('[data-spotlight-cta="want-to-be-here"]').first()
  await card.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const dest = path.join(outDir, `${label}-want-to-be-here-card-${viewport.name}.png`)
  await card.screenshot({ path: dest, animations: 'disabled' })
  await copyFile(dest, path.join(repoOut, path.basename(dest)))
  console.log('wrote', path.basename(dest))
}

await mkdir(outDir, { recursive: true })
await mkdir(repoOut, { recursive: true })

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()

for (const viewport of viewports) {
  await captureFeature(page, beforeBase, 'before', viewport)
  await captureCard(page, beforeBase, 'before', viewport)
}
for (const viewport of viewports) {
  await captureFeature(page, afterBase, 'after', viewport)
  await captureCard(page, afterBase, 'after', viewport)
}

await context.close()
await browser.close()
console.log('done', outDir)
