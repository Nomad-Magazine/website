#!/usr/bin/env node
/**
 * Before/after Spotlight pricing screenshots for PR.
 * Usage:
 *   bun scripts/capture-spotlight-pricing-pr.mjs \
 *     --before-url=https://nomad-magazine.com \
 *     --after-url=http://127.0.0.1:4321 \
 *     --out=/opt/cursor/artifacts/spotlight-pricing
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
const outDir = path.resolve(outArg?.slice(6) ?? '/opt/cursor/artifacts/spotlight-pricing')
const repoOut = path.join(root, 'pr-assets/spotlight-pricing')
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')

const viewports = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 1200 },
]

async function captureFeature(page, base, label, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.route('**/api/directory-boost-availability/', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false, max: 4, occupied: 0, spots_left: 4 }),
    })
  })
  const res = await page.goto(`${base}/feature-your-business/`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  })
  if (!res?.ok() && res?.status() !== 304) {
    throw new Error(`${base}/feature-your-business/ returned ${res?.status()}`)
  }
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.waitForSelector('[data-boost-plan-cards], input[name="feature-boost-plan"]', {
    timeout: 20000,
  })
  await page.waitForTimeout(500)
  const file = `${label}-feature-your-business-${viewport.name}.png`
  const dest = path.join(outDir, file)
  await page.screenshot({ path: dest, fullPage: false, animations: 'disabled' })
  await copyFile(dest, path.join(repoOut, file))
  console.log('wrote', file)
  await page.unroute('**/api/directory-boost-availability/').catch(() => {})
}

async function capturePlans(page, base, label, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.route('**/api/directory-boost-availability/', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false, max: 4, occupied: 0, spots_left: 4 }),
    })
  })
  const res = await page.goto(`${base}/feature-your-business/`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  })
  if (!res?.ok() && res?.status() !== 304) {
    throw new Error(`${base}/feature-your-business/ returned ${res?.status()}`)
  }
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  const cards = page.locator('[data-boost-plan-cards]').first()
  await cards.waitFor({ timeout: 20000 })
  await cards.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const file = `${label}-spotlight-plans-${viewport.name}.png`
  const dest = path.join(outDir, file)
  await cards.screenshot({ path: dest, animations: 'disabled' })
  await copyFile(dest, path.join(repoOut, file))
  console.log('wrote', file)
  await page.unroute('**/api/directory-boost-availability/').catch(() => {})
}

await mkdir(outDir, { recursive: true })
await mkdir(repoOut, { recursive: true })

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()

for (const viewport of viewports) {
  await captureFeature(page, beforeBase, 'before', viewport)
  await capturePlans(page, beforeBase, 'before', viewport)
}
for (const viewport of viewports) {
  await captureFeature(page, afterBase, 'after', viewport)
  await capturePlans(page, afterBase, 'after', viewport)
}

await context.close()
await browser.close()
console.log('done', outDir)
