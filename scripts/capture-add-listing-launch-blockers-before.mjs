import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const base = 'http://127.0.0.1:4322'
const outDir = '/agent/repos/website/pr-assets/add-listing-launch-blockers/before'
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

async function seed(page, boost) {
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ draft, boost }) => {
      const saved = structuredClone(draft)
      saved.values.boost = boost
      saved.step = 4
      saved.sentTo = boost === 'free' ? 'owner@example.test' : 'owner@example.test'
      localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
    },
    { draft, boost },
  )
  await page.reload({ waitUntil: 'networkidle' })
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
try {
  for (const paid of [false, true]) {
    await seed(page, paid ? 'yearly' : 'free')
    // Force check-email view
    await page.evaluate(() => {
      document.getElementById('wizard')?.classList.add('hidden')
      document.getElementById('wizard-progress')?.classList.remove('hidden')
      for (const id of ['check-email', 'submitting', 'done', 'missing']) {
        document.getElementById(`state-${id}`)?.classList.toggle('hidden', id !== 'check-email')
      }
      const sent = document.getElementById('sent-to')
      if (sent) sent.textContent = 'owner@example.test'
    })
    await shot(page, paid ? 'check-inbox-paid' : 'check-inbox-free', 1280)
    await shot(page, paid ? 'check-inbox-paid' : 'check-inbox-free', 390)
  }

  // Before: no OTP field — same check-inbox as "code entry" baseline
  await seed(page, 'free')
  await page.evaluate(() => {
    document.getElementById('wizard')?.classList.add('hidden')
    for (const id of ['check-email', 'submitting', 'done', 'missing']) {
      document.getElementById(`state-${id}`)?.classList.toggle('hidden', id !== 'check-email')
    }
    const sent = document.getElementById('sent-to')
    if (sent) sent.textContent = 'owner@example.test'
  })
  await shot(page, 'code-entry', 1280)
  await shot(page, 'code-entry', 390)

  // Before: raw PKCE error on owner login
  await page.goto(
    base + '/nomad-directory-edit/?error=' + encodeURIComponent('PKCE code verifier not found in storage.'),
    { waitUntil: 'networkidle' },
  )
  await shot(page, 'cross-browser-fallback', 1280)
  await shot(page, 'cross-browser-fallback', 390)

  // Verify paid
  await seed(page, 'yearly')
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('nomad-directory-add-v1') || '{}')
    saved.step = 4
    saved.values.boost = 'yearly'
    saved.sentTo = ''
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  await shot(page, 'verify-paid', 1280)
  await shot(page, 'verify-paid', 390)

  // Inline email error — before may only show top alert
  await seed(page, 'free')
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('nomad-directory-add-v1') || '{}')
    saved.step = 4
    saved.values.email = ''
    saved.values.contact_first_name = 'Alex'
    saved.values.contact_last_name = 'Smith'
    saved.sentTo = ''
    localStorage.setItem('nomad-directory-add-v1', JSON.stringify(saved))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('#email').fill('')
  await page.locator('#wizard-next').click()
  await page.waitForTimeout(400)
  await shot(page, 'inline-email-error', 1280)
  await shot(page, 'inline-email-error', 390)
} finally {
  await browser.close()
}
console.log('before done', outDir)
