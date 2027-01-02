#!/usr/bin/env node
/**
 * Before/after screenshots for homepage spotlight “I want to be here” CTA.
 * Usage:
 *   node scripts/capture-spotlight-want-to-be-here-cta.mjs \
 *     --before-url=https://nomad-magazine.com \
 *     --after-url=http://127.0.0.1:4321 \
 *     --out=pr-assets/spotlight-want-to-be-here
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
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/spotlight-want-to-be-here'))
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')

const viewports = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 844 },
]

async function waitForSpotlight(page) {
  await page
    .waitForFunction(() => {
      const track =
        document.getElementById('directory-spotlight-track-home') ||
        document.getElementById('directory-spotlight-track')
      if (!track) return false
      const count = track.querySelectorAll('a[role="listitem"]').length
      return track.getAttribute('aria-busy') === 'false' && count >= 4
    }, { timeout: 45000 })
    .catch(() => {})
}

async function cropBox(page) {
  return page.evaluate(() => {
    const section = [...document.querySelectorAll('section')].find((s) =>
      s.querySelector('h2')?.textContent?.includes('Digital Nomad Directory'),
    )
    const track =
      document.getElementById('directory-spotlight-track-home') ||
      document.getElementById('directory-spotlight-track')
    if (!section || !track) return null
    const sr = section.getBoundingClientRect()
    const tr = track.getBoundingClientRect()
    return {
      x: Math.max(0, sr.x),
      y: Math.max(0, sr.y),
      width: Math.min(sr.width, window.innerWidth - Math.max(0, sr.x)),
      height: Math.min(tr.bottom - sr.top + 16, window.innerHeight - Math.max(0, sr.y)),
    }
  })
}

async function capture(page, baseUrl, outfile, viewport, { scrollToCta }) {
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
  await waitForSpotlight(page)

  if (scrollToCta) {
    await page.evaluate(() => {
      const track =
        document.getElementById('directory-spotlight-track-home') ||
        document.getElementById('directory-spotlight-track')
      const cta = track?.querySelector('[data-spotlight-cta="want-to-be-here"]')
      if (!track || !cta) return
      track.scrollLeft = track.scrollWidth
      cta.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    })
    await page.waitForTimeout(450)
  } else {
    await page.waitForTimeout(350)
  }

  const box = await cropBox(page)
  if (box) await page.screenshot({ path: outfile, clip: box, animations: 'disabled' })
  else await section.screenshot({ path: outfile, animations: 'disabled' })
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })

for (const vp of viewports) {
  const beforePage = await context.newPage()
  await beforePage.route('**/api/directory-active-sponsors/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ listing_ids: [], badges: {} }),
    })
  })
  await capture(
    beforePage,
    beforeBase,
    path.join(outDir, `before-home-spotlight-${vp.name}.png`),
    vp,
    { scrollToCta: false },
  )
  await beforePage.close()

  const afterPage = await context.newPage()
  await afterPage.route('**/api/directory-active-sponsors/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ listing_ids: [], badges: {} }),
    })
  })
  await capture(
    afterPage,
    afterBase,
    path.join(outDir, `after-home-spotlight-${vp.name}.png`),
    vp,
    { scrollToCta: true },
  )
  await afterPage.close()
}

await browser.close()
console.log('done')
