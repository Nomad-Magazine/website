import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'pr-assets/post-confirm-upsell')
const fixtures = join(outDir, 'fixtures')
mkdirSync(outDir, { recursive: true })

const shots = [
  { file: 'before.html', name: 'before-thankyou', widths: [1280, 390] },
  { file: 'after.html', name: 'after-thankyou-upsell', widths: [1280, 390] },
]

const browser = await chromium.launch({ headless: true })
for (const shot of shots) {
  for (const width of shot.widths) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
      deviceScaleFactor: 1,
    })
    await page.goto(`file://${join(fixtures, shot.file)}`, { waitUntil: 'networkidle' })
    const suffix = width === 390 ? 'mobile-390' : 'desktop-1280'
    const path = join(outDir, `${shot.name}-${suffix}.png`)
    await page.screenshot({ path, fullPage: true })
    console.log('wrote', path)
    await page.close()
  }
}
await browser.close()
