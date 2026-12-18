/**
 * Before screenshots for OTP verify follow-up (injects pre-change copy on live pages).
 * Usage: bun scripts/capture-otp-verify-followup-before.mjs [baseUrl]
 */
import { chromium } from 'playwright'
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const base = (process.argv[2] || 'http://127.0.0.1:4321').replace(/\/$/, '')
const outDir = join(process.cwd(), 'pr-assets/otp-verify-followup/before')
mkdirSync(outDir, { recursive: true })

const legacy = join(process.cwd(), 'pr-assets/add-listing-launch-blockers/after')
for (const w of [1280, 390]) {
  const src = join(legacy, `cross-browser-fallback-${w}.png`)
  if (existsSync(src)) {
    copyFileSync(src, join(outDir, `cross-browser-add-${w}.png`))
    console.log('copied', `cross-browser-add-${w}.png`)
  }
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `${name}-${width}.png`), fullPage: false })
  console.log('wrote', name, width)
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
try {
  await page.goto(base + '/nomad-directory-edit/?auth_notice=cross_browser', { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    const box = document.querySelector('[role="status"]')
    if (!box) return
    const ps = box.querySelectorAll('p')
    if (ps[1]) {
      ps[1].textContent =
        'Almost there — open this login link in the browser where you requested it, or enter your email below to get a new login link.'
    }
    if (ps[2]) ps[2].textContent = 'Enter your email below to resend a login link for this browser.'
  })
  await shot(page, 'cross-browser-edit', 1280)
  await shot(page, 'cross-browser-edit', 390)

  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => {
    localStorage.setItem(
      'nomad-directory-add-v1',
      JSON.stringify({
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
      }),
    )
  })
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
      err.textContent = 'That code is invalid or expired. Check it and try again, or resend.'
      err.classList.remove('hidden')
    }
    const otp = document.getElementById('email-otp')
    if (otp) otp.value = '000000'
  })
  await shot(page, 'otp-failed', 1280)
  await shot(page, 'otp-failed', 390)

  for (const w of [1280, 390]) {
    if (existsSync(join(outDir, `cross-browser-add-${w}.png`))) continue
    await page.goto(base + '/nomad-directory-add/?auth_notice=cross_browser', { waitUntil: 'networkidle' })
    await page.evaluate(() => {
      const section = document.getElementById('state-cross-browser')
      if (!section) return
      section.classList.remove('hidden')
      document.getElementById('wizard')?.classList.add('hidden')
      const ps = section.querySelectorAll('p')
      if (ps[0]) {
        ps[0].textContent =
          'Almost there — open this link in the browser where you started your listing, or enter the 6-digit code from the email there.'
      }
      if (ps[1]) {
        ps[1].textContent =
          'Your listing draft stays in the browser where you started. Go back there to enter the code, or start again here.'
      }
    })
    await shot(page, 'cross-browser-add', w)
  }
} finally {
  await browser.close()
}

console.log(JSON.stringify({ ok: true, outDir }))
