#!/usr/bin/env node
/**
 * Capture before/after screenshots for the feature-your-business PR.
 * Usage:
 *   node scripts/capture-feature-your-business-pr.mjs \
 *     --before-url=https://nomad-magazine.com \
 *     --after-url=http://127.0.0.1:4321 \
 *     --out=pr-assets/feature-your-business
 */
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outArg = process.argv.find((a) => a.startsWith('--out='))
const beforeArg = process.argv.find((a) => a.startsWith('--before-url='))
const afterArg = process.argv.find((a) => a.startsWith('--after-url='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/feature-your-business'))
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')

const viewports = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 1200 },
]

async function waitSpotlight(page) {
  await page
    .waitForFunction(
      () => {
        const track = document.getElementById('directory-spotlight-track')
        return track?.getAttribute('aria-busy') === 'false' && track.children.length >= 3
      },
      { timeout: 25000 },
    )
    .catch(() => {})
}

async function scrollSpotlight(page) {
  const heading = page.locator('#directory-spotlight-heading').first()
  if (await heading.count()) {
    await heading.scrollIntoViewIfNeeded()
    await page.evaluate(() => {
      const el = document.querySelector('#directory-spotlight-heading')
      if (!el) return
      const y = el.getBoundingClientRect().top + scrollY - 72
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' })
    })
  }
  await page.waitForTimeout(400)
}

async function captureSpotlight(page, base, label, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  const response = await page.goto(`${base}/nomad_directory/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  if (!response?.ok()) throw new Error(`/nomad_directory/ returned ${response?.status()}`)
  await page.evaluate(() => document.fonts.ready)
  await waitSpotlight(page)
  await scrollSpotlight(page)
  const outfile = path.join(outDir, `${label}-spotlight-${viewport.name}.png`)
  await page.screenshot({ path: outfile, fullPage: false, animations: 'disabled' })
  console.log('wrote', path.basename(outfile))
}

async function captureFeaturePage(page, base, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  const response = await page.goto(`${base}/feature-your-business/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  if (!response?.ok()) throw new Error(`/feature-your-business/ returned ${response?.status()}`)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(600)
  const outfile = path.join(outDir, `after-feature-page-${viewport.name}.png`)
  await page.screenshot({ path: outfile, fullPage: false, animations: 'disabled' })
  console.log('wrote', path.basename(outfile))
}

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()

for (const viewport of viewports) {
  await captureSpotlight(page, beforeBase, 'before', viewport)
}
for (const viewport of viewports) {
  await captureSpotlight(page, afterBase, 'after', viewport)
  await captureFeaturePage(page, afterBase, viewport)
}

await context.close()
await browser.close()
console.log('done', outDir)
