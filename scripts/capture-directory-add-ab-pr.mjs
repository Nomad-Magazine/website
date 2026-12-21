#!/usr/bin/env node
/**
 * Before/after screenshots for directory-add A/B + Promote copy PR.
 * Usage:
 *   bun scripts/capture-directory-add-ab-pr.mjs --before-url=https://nomad-magazine.com --after-url=http://127.0.0.1:4321 --out=pr-assets/directory-add-ab
 */
import { createRequire } from 'node:module'
import { mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outArg = process.argv.find((a) => a.startsWith('--out='))
const beforeArg = process.argv.find((a) => a.startsWith('--before-url='))
const afterArg = process.argv.find((a) => a.startsWith('--after-url='))
const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/directory-add-ab'))
const artifactsDir = '/opt/cursor/artifacts'
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
const only = onlyArg?.slice(7)

const viewports = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
]

async function prepare(page) {
  await page.addStyleTag({
    content: `
      astro-dev-toolbar, [data-astro-dev-toolbar],
      #announcement-ticker, #sticky-cta { display: none !important; }
    `,
  })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
}

async function captureForm(page, url, outfile) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await prepare(page)
  await page.waitForSelector('#add-listing', { timeout: 30000 })
  await page.waitForTimeout(400)
  const target = page.locator('#add-listing')
  await target.screenshot({ path: outfile, animations: 'disabled' })
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactsDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })

const shots = []

for (const vp of viewports) {
  if (only !== 'after') {
    const page = await context.newPage()
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const file = path.join(outDir, `before-multi-step-${vp.name}.png`)
    await captureForm(page, `${beforeBase}/nomad-directory-add/`, file)
    shots.push(file)
    await page.close()
  }

  if (only !== 'before') {
    for (const variant of ['multi_step', 'single_page']) {
      const page = await context.newPage()
      await page.setViewportSize({ width: vp.width, height: vp.height })
      const file = path.join(outDir, `after-${variant.replace('_', '-')}-${vp.name}.png`)
      await captureForm(page, `${afterBase}/nomad-directory-add/?form_variant=${variant}`, file)
      shots.push(file)
      await page.close()
    }
  }
}

await browser.close()

for (const file of shots) {
  await copyFile(file, path.join(artifactsDir, path.basename(file)))
}
console.log('copied', shots.length, 'screenshots to', artifactsDir)
