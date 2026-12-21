#!/usr/bin/env node
/**
 * Before/after screenshots for Spotlight direct outbound PR.
 * Usage:
 *   bun scripts/capture-spotlight-direct-outbound-pr.mjs --before-url=https://nomad-magazine.com --after-url=http://127.0.0.1:4321 --out=pr-assets/spotlight-direct-outbound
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
const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/spotlight-direct-outbound'))
const artifactsDir = '/opt/cursor/artifacts'
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
const only = onlyArg?.slice(7) // before | after | both

const viewports = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
]

async function waitForSpotlight(page) {
  await page
    .waitForFunction(
      () => {
        const track =
          document.getElementById('directory-spotlight-track-home') ||
          document.getElementById('directory-spotlight-track')
        if (!track) return false
        const count = track.querySelectorAll('a[role="listitem"]').length
        return track.getAttribute('aria-busy') === 'false' && count >= 4
      },
      { timeout: 45000 },
    )
    .catch(() => {})
}

async function capture(page, baseUrl, outfile, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.addStyleTag({
    content: `
      astro-dev-toolbar, [data-astro-dev-toolbar],
      #announcement-ticker, #sticky-cta { display: none !important; }
    `,
  })
  const section = page
    .locator('section')
    .filter({ has: page.locator('h2', { hasText: 'Digital Nomad Directory' }) })
    .first()
  await section.scrollIntoViewIfNeeded()
  await waitForSpotlight(page)
  await page.waitForTimeout(400)
  await section.screenshot({ path: outfile, animations: 'disabled' })
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactsDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })

for (const vp of viewports) {
  if (only !== 'after') {
    const beforePage = await context.newPage()
    await beforePage.route('**/api/directory-active-sponsors/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ listing_ids: [], badges: {} }),
      })
    })
    const file = path.join(outDir, `before-home-directory-${vp.name}.png`)
    await capture(beforePage, beforeBase, file, vp)
    await copyFile(file, path.join(artifactsDir, path.basename(file)))
    await beforePage.close()
  }

  if (only !== 'before') {
    const afterPage = await context.newPage()
    await afterPage.route('**/api/directory-active-sponsors/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ listing_ids: [], badges: {} }),
      })
    })
    const file = path.join(outDir, `after-home-directory-${vp.name}.png`)
    await capture(afterPage, afterBase, file, vp)
    await copyFile(file, path.join(artifactsDir, path.basename(file)))
    await afterPage.close()
  }
}

await browser.close()
console.log('done', outDir)
