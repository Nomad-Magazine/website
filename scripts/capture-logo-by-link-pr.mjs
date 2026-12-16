#!/usr/bin/env node
/**
 * Capture logo-step before/after screenshots and smoke-test paste-link / upload.
 * Usage:
 *   bun scripts/capture-logo-by-link-pr.mjs --base=http://127.0.0.1:4321 --out=/opt/cursor/artifacts/logo-by-link
 */
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir =
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ||
  path.join('/opt/cursor/artifacts', 'logo-by-link')
const base =
  process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:4321'
const beforeBase =
  process.argv.find((a) => a.startsWith('--before-base='))?.slice(14) ||
  'https://nomad-magazine.com'

const AIRWAILY = 'https://airwaily.com/assets/home-alternative/mascot-96.webp'
const AIRWAILY_HOME = 'https://airwaily.com/'
const BAD = 'https://example.com/'

const draft = {
  values: {
    title: 'Airwaily',
    category: 'eSim',
    website: 'https://airwaily.com/',
    description: 'eSIM for digital nomads with fair data and easy setup worldwide.',
    location: '',
    special_offer: '',
    boost: 'monthly',
    email: '',
    contact_first_name: '',
    contact_last_name: '',
    newsletter_opt_in: false,
  },
  step: 2,
  logo: '',
  sentTo: '',
}

async function gotoLogoStep(page, urlBase) {
  await page.goto(urlBase.replace(/\/$/, '') + '/nomad-directory-add/', { waitUntil: 'networkidle' })
  await page.evaluate((payload) => {
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(payload))
  }, draft)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('section[data-step="logo"]:not([hidden])')
}

async function shot(page, file) {
  const target = path.join(outDir, file)
  await page.locator('section[data-step="logo"]').screenshot({ path: target })
  console.log('wrote', target)
}

async function main() {
  await mkdir(outDir, { recursive: true })
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const results = []

  // Before (production)
  for (const [name, width] of [
    ['before-desktop-1280', 1280],
    ['before-mobile-390', 390],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await gotoLogoStep(page, beforeBase)
    await shot(page, `${name}.png`)
    await page.close()
  }

  // After + functional checks on local
  for (const [label, width] of [
    ['desktop', 1280],
    ['mobile', 390],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 1100 } })
    await gotoLogoStep(page, base)

    // Empty after UI
    await shot(page, `after-${label}-${width}.png`)

    // Bad link
    await page.fill('#logo-url', BAD)
    await page.click('#logo-url-apply')
    await page.waitForSelector('#logo-error:not(.hidden)')
    const badMsg = (await page.locator('#logo-error').textContent()).trim()
    results.push({
      label,
      case: 'bad-link',
      ok: /couldn.t use that page|direct link/i.test(badMsg) && !/too large/i.test(badMsg),
      msg: badMsg,
    })
    await shot(page, `after-${label}-bad-link.png`)

    // Homepage (large HTML with og:image)
    await page.fill('#logo-url', AIRWAILY_HOME)
    await page.click('#logo-url-apply')
    await page.waitForSelector('#logo-image:not(.hidden)', { timeout: 20000 })
    const homeSrc = await page.locator('#logo-image').getAttribute('src')
    results.push({
      label,
      case: 'airwaily-home',
      ok: Boolean(homeSrc?.startsWith('data:image/webp')),
      src: homeSrc?.slice(0, 32),
    })
    await shot(page, `after-${label}-homepage.png`)
    await page.click('#logo-remove')

    // Direct Airwaily image link
    await page.fill('#logo-url', AIRWAILY)
    await page.click('#logo-url-apply')
    await page.waitForSelector('#logo-image:not(.hidden)', { timeout: 20000 })
    const src = await page.locator('#logo-image').getAttribute('src')
    results.push({ label, case: 'airwaily', ok: Boolean(src?.startsWith('data:image/webp')), src: src?.slice(0, 32) })
    await shot(page, `after-${label}-airwaily.png`)

    // Continue to next step
    await page.click('#wizard-next')
    await page.waitForSelector('section[data-step="boost"]:not([hidden])')
    results.push({ label, case: 'next-after-link', ok: true })

    // Back and test file upload still works (boost step hides wizard-nav on small screens)
    const back = page.locator('#boost-mobile-back:visible, #wizard-back:visible').first()
    await back.click()
    await page.waitForSelector('section[data-step="logo"]:not([hidden])')
    await page.click('#logo-remove')
    const logoPath = path.join(root, 'public/images/directory-logos')
    const { readdirSync } = await import('node:fs')
    const files = readdirSync(logoPath).filter((f) => f.endsWith('.webp'))
    if (!files.length) throw new Error('No logo fixtures')
    await page.setInputFiles('#logo', path.join(logoPath, files[0]))
    await page.waitForSelector('#logo-image:not(.hidden)')
    const uploadSrc = await page.locator('#logo-image').getAttribute('src')
    results.push({
      label,
      case: 'file-upload',
      ok: Boolean(uploadSrc?.startsWith('data:image/webp')),
    })
    await shot(page, `after-${label}-upload.png`)
    await page.click('#wizard-next')
    await page.waitForSelector('section[data-step="boost"]:not([hidden])')
    results.push({ label, case: 'next-after-upload', ok: true })

    await page.close()
  }

  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify(results, null, 2))
  const failed = results.filter((r) => !r.ok)
  await browser.close()
  if (failed.length) {
    console.error('FAILED', failed)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
