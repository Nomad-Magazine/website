/**
 * Playwright screenshots for OTP verify follow-up PR (before/after folders).
 * Usage: bun scripts/capture-otp-verify-followup.mjs [before|after] [baseUrl]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const phase = process.argv[2] === 'before' ? 'before' : 'after'
const base = (process.argv[3] || 'http://127.0.0.1:4321').replace(/\/$/, '')
const outDir = join(process.cwd(), 'pr-assets/otp-verify-followup', phase)
mkdirSync(outDir, { recursive: true })

const draft = {
  values: {
    title: 'Harbor Coliving Lisboa',
    category: 'Coliving',
    website: 'https://harbor.example',
    description: 'Bright rooms and a shared workspace for remote workers near the river.',
    location: 'Lisbon, Portugal',
    special_offer: '',
    boost: 'free',
    email: 'owner@example.test',
    contact_first_name: 'Alex',
    contact_last_name: 'Smith',
    newsletter_opt_in: false,
  },
  step: 4,
  logo: '',
  sentTo: 'owner@example.test',
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.waitForTimeout(250)
  const path = join(outDir, `${name}-${width}.png`)
  await page.screenshot({ path, fullPage: false })
  console.log('wrote', path)
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()

try {
  // Cross-browser fallback on add
  await page.goto(base + '/nomad-directory-add/?auth_notice=cross_browser', { waitUntil: 'networkidle' })
  const visible = await page.locator('#state-cross-browser:not(.hidden)').count()
  if (!visible) {
    await page.evaluate(() => {
      document.getElementById('wizard')?.classList.add('hidden')
      document.getElementById('wizard-progress')?.classList.add('hidden')
      for (const id of ['check-email', 'submitting', 'done', 'missing', 'cross-browser']) {
        const el = document.getElementById(`state-${id}`)
        if (el) el.classList.toggle('hidden', id !== 'cross-browser')
      }
    })
  }
  await shot(page, 'cross-browser-add', 1280)
  await shot(page, 'cross-browser-add', 390)

  // Owner-login cross-browser fallback
  await page.goto(base + '/nomad-directory-edit/?auth_notice=cross_browser', { waitUntil: 'networkidle' })
  await shot(page, 'cross-browser-edit', 1280)
  await shot(page, 'cross-browser-edit', 390)

  // Code entry with failed-OTP message
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'domcontentloaded' })
  await page.evaluate((draft) => {
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(draft))
  }, draft)
  await page.reload({ waitUntil: 'networkidle' })
  await page.evaluate(() => {
    document.getElementById('wizard')?.classList.add('hidden')
    document.getElementById('wizard-progress')?.classList.remove('hidden')
    for (const id of ['check-email', 'submitting', 'done', 'missing', 'cross-browser']) {
      document.getElementById(`state-${id}`)?.classList.toggle('hidden', id !== 'check-email')
    }
    const sent = document.getElementById('sent-to')
    if (sent) sent.textContent = 'owner@example.test'
    const err = document.getElementById('email-otp-error')
    if (err) {
      err.textContent = "That code didn't work. Check it, or tap Resend code to get a new one."
      err.classList.remove('hidden')
    }
    const otp = document.getElementById('email-otp')
    if (otp) otp.value = '000000'
  })
  await shot(page, 'otp-failed', 1280)
  await shot(page, 'otp-failed', 390)
} finally {
  await browser.close()
}

console.log(JSON.stringify({ ok: true, phase, outDir }))
