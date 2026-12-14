/**
 * Playwright screenshots for add-listing launch-blocker PR (before/after folders).
 * Usage: node scripts/capture-add-listing-launch-blockers.mjs [before|after] [baseUrl]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const phase = process.argv[2] === 'before' ? 'before' : 'after'
const base = (process.argv[3] || 'http://127.0.0.1:4321').replace(/\/$/, '')
const outDir = join(
  process.cwd(),
  'pr-assets/add-listing-launch-blockers',
  phase,
)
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
  await page.waitForTimeout(200)
  const path = join(outDir, `${name}-${width}.png`)
  await page.screenshot({ path, fullPage: false })
  console.log('wrote', path)
}

async function gotoWizard(page, boost = 'free') {
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ draft, boost }) => {
      const saved = structuredClone(draft)
      saved.values.boost = boost
      if (boost !== 'free') saved.sentTo = saved.values.email
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
    },
    { draft, boost },
  )
  await page.reload({ waitUntil: 'networkidle' })
}

async function showCheckEmail(page, paid) {
  await gotoWizard(page, paid ? 'yearly' : 'free')
  await page.evaluate(() => {
    document.getElementById('wizard')?.classList.add('hidden')
    document.getElementById('wizard-progress')?.classList.remove('hidden')
    for (const id of ['check-email', 'submitting', 'done', 'missing', 'cross-browser']) {
      document.getElementById(`state-${id}`)?.classList.toggle('hidden', id !== 'check-email')
    }
    const paidHint = document.getElementById('check-email-paid-hint')
    if (paidHint) paidHint.classList.toggle('hidden', !document.getElementById('sent-to'))
  })
  // Prefer real UI path when available
  await page.evaluate((paid) => {
    const sent = document.getElementById('sent-to')
    if (sent) sent.textContent = 'owner@example.test'
    const hint = document.getElementById('check-email-paid-hint')
    if (hint) hint.classList.toggle('hidden', !paid)
  }, paid)
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()

try {
  // Check inbox free / paid
  for (const paid of [false, true]) {
    await showCheckEmail(page, paid)
    await shot(page, paid ? 'check-inbox-paid' : 'check-inbox-free', 1280)
    await shot(page, paid ? 'check-inbox-paid' : 'check-inbox-free', 390)
  }

  // Code entry focus
  await showCheckEmail(page, false)
  await page.locator('#email-otp').fill('123456').catch(() => {})
  await page.locator('#email-otp').focus().catch(() => {})
  await shot(page, 'code-entry', 1280)
  await shot(page, 'code-entry', 390)

  // Cross-browser fallback
  await page.goto(base + '/nomad-directory-add/?auth_notice=cross_browser', { waitUntil: 'networkidle' })
  // Fallback if query handler missing (before): force show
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
  await shot(page, 'cross-browser-fallback', 1280)
  await shot(page, 'cross-browser-fallback', 390)

  // Verify step with paid plan
  await gotoWizard(page, 'yearly')
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('nomad-directory-add-v1') || '{}')
    saved.step = 4
    saved.values.boost = 'yearly'
    saved.sentTo = ''
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-step="verify"]:not([hidden])', { timeout: 8000 }).catch(() => {})
  await shot(page, 'verify-paid', 1280)
  await shot(page, 'verify-paid', 390)

  // Inline email error
  await gotoWizard(page, 'free')
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('nomad-directory-add-v1') || '{}')
    saved.step = 4
    saved.values.boost = 'free'
    saved.values.email = ''
    saved.values.contact_first_name = 'Alex'
    saved.values.contact_last_name = 'Smith'
    saved.sentTo = ''
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-step="verify"]:not([hidden])', { timeout: 8000 }).catch(() => {})
  await page.locator('#email').fill('')
  await page.locator('#wizard-next').click()
  await page.waitForTimeout(300)
  await shot(page, 'inline-email-error', 1280)
  await shot(page, 'inline-email-error', 390)
} finally {
  await browser.close()
}

console.log(JSON.stringify({ ok: true, phase, outDir }))
