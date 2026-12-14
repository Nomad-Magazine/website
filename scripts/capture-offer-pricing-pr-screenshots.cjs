/**
 * Before/after pricing sections on offer pages (production preview).
 * Usage: node scripts/capture-offer-pricing-pr-screenshots.cjs --phase=after --out=pr-assets/offer-pricing-update
 */
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v ?? true]
  }),
)

const phase = args.phase || 'before'
const outDir = args.out || `pr-assets/offer-pricing-${phase}`
const base = (args.base || 'http://127.0.0.1:4321').replace(/\/$/, '')

const views = [
  { tag: 'desktop-1280', width: 1280, height: 900 },
  { tag: 'mobile-390', width: 390, height: 844 },
]

const shots =
  phase === 'before'
    ? [
        {
          slug: 'nomad-directory-boost-options',
          path: '/nomad-directory-boost-options/',
          selectors: ['.bg-gray-900.py-8', 'section.py-20.bg-gray-950'],
        },
        {
          slug: 'partners',
          path: '/partners/',
          selectors: ['#how-it-works'],
        },
        {
          slug: 'partnerships',
          path: '/partnerships/',
          selectors: ['#partnership-options'],
        },
      ]
    : [
        {
          slug: 'nomad-directory-boost-options',
          path: '/nomad-directory-boost-options/',
          selectors: ['#boost-checkout', '#pricing-sections'],
        },
        {
          slug: 'partners',
          path: '/partners/',
          selectors: ['#how-it-works'],
        },
        {
          slug: 'partnerships',
          path: '/partnerships/',
          selectors: ['#partnership-options'],
        },
      ]

const mockSearchItems = [
  { id: 'demo-listing-1', title: 'Demo Coworking Hub', category: 'Coworking' },
  { id: 'demo-listing-2', title: 'Nomad Stay Coliving', category: 'Coliving' },
]

fs.mkdirSync(outDir, { recursive: true })

async function captureSection(page, selectors) {
  const list = Array.isArray(selectors) ? selectors : [selectors]
  let union = null
  for (const selector of list) {
    const el = await page.waitForSelector(selector, { timeout: 20000 })
    await el.scrollIntoViewIfNeeded()
    const box = await el.boundingBox()
    if (!box) throw new Error(`No bounding box for ${selector}`)
    if (!union) {
      union = { ...box }
    } else {
      const x2 = Math.max(union.x + union.width, box.x + box.width)
      const y2 = Math.max(union.y + union.height, box.y + box.height)
      union.x = Math.min(union.x, box.x)
      union.y = Math.min(union.y, box.y)
      union.width = x2 - union.x
      union.height = y2 - union.y
    }
  }
  await page.waitForTimeout(300)
  return union
}

async function clipScreenshot(page, box, view, outfile) {
  await page.screenshot({
    path: outfile,
    clip: {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: Math.min(box.width, view.width),
      height: box.height,
    },
    animations: 'disabled',
  })
}

async function captureBoostPicker(page, view, outfile) {
  await page.route('**/api/directory-boost-listing-search/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: mockSearchItems }),
    })
  })
  await page.goto(`${base}/nomad-directory-boost-options/`, { waitUntil: 'networkidle', timeout: 60000 })
  await page.addStyleTag({
    content: 'astro-dev-toolbar, #astro-dev-toolbar { display: none !important; }',
  })
  const search = page.locator('#boost-listing-search')
  await search.fill('demo')
  await page.waitForTimeout(400)
  await search.press('ArrowDown')
  await page.locator('#boost-listing-results button').first().click()
  await page.waitForTimeout(200)
  const checkout = await page.locator('#boost-checkout')
  await checkout.scrollIntoViewIfNeeded()
  const box = await checkout.boundingBox()
  if (!box) throw new Error('No boost checkout box')
  await clipScreenshot(page, box, view, outfile)
}

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const saved = []

  for (const shot of shots) {
    for (const view of views) {
      const page = await browser.newPage({ viewport: { width: view.width, height: view.height } })
      const url = `${base}${shot.path}`
      await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 })
      await page.addStyleTag({
        content: 'astro-dev-toolbar, #astro-dev-toolbar { display: none !important; }',
      })
      const box = await captureSection(page, shot.selectors)
      const name = `${phase}-${shot.slug}-${view.tag}.png`
      const outfile = path.join(outDir, name)
      await clipScreenshot(page, box, view, outfile)
      saved.push(outfile)
      await page.close()
    }
  }

  if (phase === 'after') {
    for (const view of views) {
      const page = await browser.newPage({ viewport: { width: view.width, height: view.height } })
      const name = `${phase}-boost-picker-${view.tag}.png`
      const outfile = path.join(outDir, name)
      await captureBoostPicker(page, view, outfile)
      saved.push(outfile)
      await page.close()
    }
  }

  await browser.close()
  console.log(saved.join('\n'))
})().catch((err) => {
  console.error(err)
  process.exit(1)
})