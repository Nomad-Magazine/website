#!/usr/bin/env node
/**
 * Before/after screenshots of home page Nomad Directory section (spotlight strip).
 * Usage: node scripts/capture-home-directory-spotlight-pr.mjs --before-url=http://127.0.0.1:4321 --after-url=http://127.0.0.1:4322 --out=pr-assets/pr-62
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
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/pr-62'))
const beforeBase = (beforeArg?.slice(13) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4322').replace(/\/$/, '')

const viewports = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
]

const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const only = onlyArg?.slice(7) // before | after | both
const sponsorArg = process.argv.find((a) => a.startsWith('--sponsors='))
const sponsorIds = sponsorArg?.slice('--sponsors='.length).split(',').filter(Boolean) ?? []

async function waitForSpotlight(page, { expectScrollStrip }) {
  await page
    .waitForFunction(
      (scrollStrip) => {
        const track =
          document.getElementById('directory-spotlight-track-home') ||
          document.getElementById('directory-spotlight-track')
        if (!track) return false
        const count = track.querySelectorAll('a[role="listitem"]').length
        if (track.getAttribute('aria-busy') !== 'false' || count < 4) return false
        if (!scrollStrip) return true
        return count >= 8 || track.scrollWidth > track.clientWidth + 8
      },
      expectScrollStrip,
      { timeout: 45000 },
    )
    .catch(() => {})
}

async function capture(page, baseUrl, outfile, viewport, { expectSpotlight, expectScrollStrip }) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.evaluate(() => document.fonts.ready)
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
  if (expectSpotlight) await waitForSpotlight(page, { expectScrollStrip })
  await page.waitForTimeout(350)
  await section.screenshot({ path: outfile, animations: 'disabled' })
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })

for (const vp of viewports) {
  if (only !== 'after') {
    const beforePage = await context.newPage()
    await beforePage.route('**/api/directory-active-sponsors/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ listing_ids: sponsorIds }),
      })
    })
    await capture(
      beforePage,
      beforeBase,
      path.join(outDir, `before-home-directory-${vp.name}.png`),
      vp,
      { expectSpotlight: false, expectScrollStrip: false },
    )
    await beforePage.close()
  }

  if (only !== 'before') {
    const afterPage = await context.newPage()
    await afterPage.route('**/api/directory-active-sponsors/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ listing_ids: sponsorIds }),
      })
    })
    await capture(
      afterPage,
      afterBase,
      path.join(outDir, `after-home-directory-no-sponsored-${vp.name}.png`),
      vp,
      { expectSpotlight: true, expectScrollStrip: true },
    )
    await afterPage.close()
  }
}

await browser.close()