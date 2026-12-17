/**
 * Before/after screenshots for newsletter default + personalised step titles.
 * Usage:
 *   bun scripts/capture-add-listing-newsletter-titles-pr.mjs before https://nomad-magazine.com
 *   bun scripts/capture-add-listing-newsletter-titles-pr.mjs after http://127.0.0.1:4321
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const phase = process.argv[2] === 'before' ? 'before' : 'after'
const base = (process.argv[3] || 'http://127.0.0.1:4321').replace(/\/$/, '')
const outDir = join(process.cwd(), 'pr-assets/add-listing-newsletter-titles')
mkdirSync(outDir, { recursive: true })

const draftBase = {
  values: {
    title: 'Harbor Coliving Lisboa',
    category: 'Coliving',
    website: 'https://harbor.example',
    description: 'Bright rooms and a shared workspace for remote workers near the river.',
    location: 'Lisbon, Portugal',
    special_offer: '',
    boost: 'monthly',
    email: 'owner@example.test',
    contact_first_name: 'Alex',
    contact_last_name: 'Smith',
    newsletter_opt_in: phase === 'after',
  },
  step: 0,
  logo: '',
  sentTo: '',
}

async function gotoStep(page, stepIndex) {
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ draft, stepIndex }) => {
      const saved = structuredClone(draft)
      saved.step = stepIndex
      // Fresh verify step: omit newsletter so after-default comes from emptyAddListing;
      // before phase forces false to match production default.
      if (stepIndex === 4 && draft.values.newsletter_opt_in === true) {
        delete saved.values.newsletter_opt_in
      }
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
    },
    { draft: draftBase, stepIndex },
  )
  await page.reload({ waitUntil: 'networkidle' })
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 900 : 1000 })
  await page.waitForTimeout(250)
  const path = join(outDir, `${phase}-${name}-${width}px.png`)
  await page.screenshot({ path, fullPage: false })
  console.log('wrote', path)
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  headless: true,
})
const page = await browser.newPage()

try {
  // Step 1 — business (retitled)
  await gotoStep(page, 0)
  await page.waitForSelector('[data-step="business"]:not([hidden])')
  await shot(page, 'step-business', 1280)
  await shot(page, 'step-business', 390)

  // Step 2 — about (retitled)
  await gotoStep(page, 1)
  await page.waitForSelector('[data-step="about"]:not([hidden])')
  await shot(page, 'step-about', 1280)
  await shot(page, 'step-about', 390)

  // Step 5 — verify (newsletter checkbox)
  await gotoStep(page, 4)
  await page.waitForSelector('[data-step="verify"]:not([hidden])')
  await page.locator('#newsletter_opt_in').scrollIntoViewIfNeeded()
  await shot(page, 'step-verify-newsletter', 1280)
  await shot(page, 'step-verify-newsletter', 390)
} finally {
  await browser.close()
}
