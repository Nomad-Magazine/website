/**
 * Capture Sponsored Highlight placement previews and PR screenshots.
 * Run against production build: `npx serve dist/client -l 4173` then `node scripts/capture-sponsored-highlight-previews.mjs`
 */
import { chromium } from 'playwright'
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
/** Live site for previews (needs hydrated spotlight). */
const baseUrl = process.env.CAPTURE_BASE_URL || 'http://127.0.0.1:3000'
/** Built `dist/client` for PR screenshots (no dev toolbar). */
const afterBaseUrl = process.env.CAPTURE_AFTER_BASE_URL || 'http://127.0.0.1:4173'
const previewDir = path.join(root, 'public/images/sponsored-highlight')
const prDir = path.join(root, 'pr-assets/nomad-directory-thank-you')

async function hideOverlays(page) {
  await page.addStyleTag({
    content: `
      vite-error-overlay, #vite-plugin-checker, #cursor-shadow-host { display: none !important; }
    `,
  })
  await page.evaluate(() => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    for (const el of [...document.body.querySelectorAll('*')]) {
      const style = getComputedStyle(el)
      if (style.position !== 'fixed') continue
      const rect = el.getBoundingClientRect()
      const z = parseInt(style.zIndex, 10)
      const looksLikeOverlay =
        (rect.bottom > vh - 100 && rect.height < 72 && rect.width < 360) ||
        (z >= 2147483640) ||
        (rect.left > vw * 0.25 && rect.right < vw * 0.75 && rect.bottom > vh - 80 && rect.height < 64)
      if (looksLikeOverlay) el.remove()
    }
  })
}

async function waitHomeSpotlight(page) {
  const track = page.locator('#directory-spotlight-track-home')
  await track.waitFor({ state: 'visible', timeout: 120000 })
  await page.waitForFunction(
    () => {
      const t = document.getElementById('directory-spotlight-track-home')
      return t?.getAttribute('aria-busy') === 'false' && t.querySelectorAll('a img').length >= 3
    },
    { timeout: 120000 },
  )
  await page.waitForTimeout(400)
}

async function captureHomePreview(page) {
  await page.setViewportSize({ width: 1280, height: 1200 })
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await waitHomeSpotlight(page)
  await hideOverlays(page)

  await page.evaluate(() => {
    const heading = [...document.querySelectorAll('h2')].find((e) => e.textContent?.trim() === 'Digital Nomad Directory')
    const section = document.querySelector('[data-spotlight-scroll="true"]')
    if (!heading || !section) throw new Error('Home directory block not found')
    const header = heading.closest('.mb-12')
    header?.scrollIntoView({ block: 'start', behavior: 'instant' })
    window.scrollBy(0, -32)
    const sectionBottom = section.getBoundingClientRect().bottom
    if (sectionBottom > window.innerHeight - 8) {
      window.scrollBy(0, sectionBottom - window.innerHeight + 48)
    }
  })
  await page.waitForTimeout(500)
  await hideOverlays(page)

  const clip = await page.evaluate(() => {
    const heading = [...document.querySelectorAll('h2')].find((e) => e.textContent?.trim() === 'Digital Nomad Directory')
    const section = document.querySelector('[data-spotlight-scroll="true"]')
    const header = heading?.closest('.mb-12')
    if (!heading || !section || !header) return null

    const r1 = header.getBoundingClientRect()
    const r2 = section.getBoundingClientRect()
    const left = Math.min(r1.left, r2.left)
    const right = Math.max(r1.right, r2.right)
    const top = r1.top
    const bottom = r2.bottom
    const height = bottom - top
    if (height < 200 || r2.height < 150) return null

    return {
      x: Math.max(0, Math.floor(left)),
      y: Math.max(0, Math.floor(top)),
      width: Math.ceil(right - left),
      height: Math.ceil(height),
    }
  })

  if (!clip) throw new Error('Could not compute homepage spotlight clip')

  const png = path.join(previewDir, 'preview-homepage.png')
  await page.screenshot({ path: png, clip })
  return png
}

async function captureDirectoryPreview(page) {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`${baseUrl}/nomad_directory/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.locator('#directory-spotlight-heading').waitFor({ state: 'visible', timeout: 120000 })
  await page.waitForFunction(
    () => {
      const t = document.getElementById('directory-spotlight-track')
      return t?.getAttribute('aria-busy') === 'false' && t.querySelectorAll('a img').length >= 2
    },
    { timeout: 120000 },
  )
  await hideOverlays(page)
  await page.locator('#directory-spotlight-heading').scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, -24))
  await page.waitForTimeout(400)
  await hideOverlays(page)

  const section = page.locator('.directory-spotlight').filter({ has: page.locator('#directory-spotlight-heading') })
  const png = path.join(previewDir, 'preview-directory.png')
  await section.screenshot({ path: png })
  return png
}

async function toWebp(pngPath, webpPath, maxW = 960) {
  for (const q of [80, 72, 65, 58]) {
    await sharp(pngPath).resize({ width: maxW, withoutEnlargement: true }).webp({ quality: q }).toFile(webpPath)
    const kb = fs.statSync(webpPath).size / 1024
    if (kb <= 150) break
  }
  fs.unlinkSync(pngPath)
  const meta = await sharp(webpPath).metadata()
  return meta
}

async function capturePrPages(browser) {
  const beforeBase = 'https://nomad-magazine.com'
  for (const [tag, w, h] of [
    ['desktop-1280', 1280, 900],
    ['mobile-390', 390, 844],
  ]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await page.goto(`${beforeBase}/nomad-directory-confirmation/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await hideOverlays(page)
    await page.screenshot({ path: path.join(prDir, `before-confirmation-${tag}.png`), fullPage: true })

    await page.goto(`${afterBaseUrl}/nomad-directory-confirmation/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await page.locator('img[alt*="Homepage Digital Nomad Directory"]').first().waitFor({ state: 'visible', timeout: 60000 })
    await hideOverlays(page)
    await page.waitForTimeout(200)
    await hideOverlays(page)
    await page.screenshot({ path: path.join(prDir, `after-confirmation-${tag}.png`), fullPage: true })

    await page.goto(`${afterBaseUrl}/nomad-directory-boost-options/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await page.locator('text=Homepage').first().waitFor({ state: 'visible', timeout: 60000 })
    await hideOverlays(page)
    await page.waitForTimeout(200)
    await hideOverlays(page)
    await page.screenshot({ path: path.join(prDir, `after-boost-options-${tag}.png`), fullPage: true })
    await page.close()
  }
}

async function assertHomePreview(webpPath) {
  const meta = await sharp(webpPath).metadata()
  if ((meta.height ?? 0) < 200) throw new Error(`Home preview too short: ${meta.width}x${meta.height}`)
  const { data, info } = await sharp(webpPath).raw().toBuffer({ resolveWithObject: true })
  let dark = 0
  let bright = 0
  const step = 4
  for (let y = 0; y < info.height; y += step) {
    for (let x = 0; x < info.width; x += step) {
      const i = (y * info.width + x) * info.channels
      const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
      if (lum > 40) bright++
      if (lum < 20) dark++
    }
  }
  if (bright < 50) throw new Error('Home preview lacks visible card content')
  return meta
}

async function main() {
  fs.mkdirSync(previewDir, { recursive: true })
  fs.mkdirSync(prDir, { recursive: true })

  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })

  const homePng = await captureHomePreview(page)
  const dirPng = await captureDirectoryPreview(page)

  const homeMeta = await toWebp(homePng, path.join(previewDir, 'preview-homepage.webp'))
  await assertHomePreview(path.join(previewDir, 'preview-homepage.webp'))
  const dirMeta = await toWebp(dirPng, path.join(previewDir, 'preview-directory.webp'))

  await page.close()
  await capturePrPages(browser)
  await browser.close()

  console.log('preview-homepage.webp', `${homeMeta.width}x${homeMeta.height}`, fs.statSync(path.join(previewDir, 'preview-homepage.webp')).size)
  console.log('preview-directory.webp', `${dirMeta.width}x${dirMeta.height}`, fs.statSync(path.join(previewDir, 'preview-directory.webp')).size)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})