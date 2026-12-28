#!/usr/bin/env node
/**
 * Before/after screenshots for listing description 300-char limit PR.
 * Usage:
 *   bun scripts/capture-description-max-pr.mjs --before-url=https://nomad-magazine.com --after-url=http://127.0.0.1:4321 --out=pr-assets/description-max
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
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/description-max'))
const artifactsDir = '/opt/cursor/artifacts'
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
const only = onlyArg?.slice(7)

const viewports = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
]

const sample =
  'Harbor Coliving Lisboa is a community home for remote workers near the river, with desks, fast WiFi, and weekly dinners.'

async function prepare(page) {
  await page.addStyleTag({
    content: `
      astro-dev-toolbar, [data-astro-dev-toolbar],
      #announcement-ticker, #sticky-cta { display: none !important; }
    `,
  })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
}

async function openAboutStep(page, base, variant) {
  await page.goto(`${base}/nomad-directory-add/?form_variant=${variant}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  })
  await prepare(page)
  await page.waitForSelector('#add-listing', { timeout: 30000 })
  await page.waitForFunction(
    (expected) => document.querySelector('#add-listing')?.dataset?.formVariant === expected,
    variant,
    { timeout: 30000 },
  )

  if (variant === 'multi_step') {
    await page.fill('#title', 'Harbor Coliving Lisboa')
    await page.selectOption('#category', { label: 'Coliving' })
    await page.fill('#website', 'harbor.example')
    await page.click('#wizard-next')
  }

  await page.waitForFunction(() => {
    const about = document.querySelector('[data-step="about"]')
    const desc = document.querySelector('#description')
    return Boolean(about && !about.hidden && desc && desc.offsetParent !== null)
  }, { timeout: 30000 })

  await page.fill('#description', sample)
  await page.waitForTimeout(200)
}

async function capture(page, outfile) {
  const field = page.locator('#description').locator('xpath=ancestor::div[1]')
  await field.screenshot({ path: outfile, animations: 'disabled' })
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactsDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const shots = []

async function withFreshPage(viewport, run) {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: viewport.width, height: viewport.height },
  })
  const page = await context.newPage()
  await run(page)
  await context.close()
}

for (const vp of viewports) {
  if (only !== 'after') {
    await withFreshPage(vp, async (page) => {
      await openAboutStep(page, beforeBase, 'multi_step')
      const file = path.join(outDir, `before-${vp.name}.png`)
      await capture(page, file)
      shots.push(file)
    })
  }

  if (only !== 'before') {
    for (const variant of ['multi_step', 'single_page']) {
      await withFreshPage(vp, async (page) => {
        await openAboutStep(page, afterBase, variant)
        // Over-limit state shows counter feedback (e.g. 340 / 300)
        if (variant === 'multi_step') {
          await page.fill('#description', `${sample} ${'a'.repeat(220)}`)
          await page.waitForTimeout(150)
        }
        const file = path.join(outDir, `after-${variant.replace('_', '-')}-${vp.name}.png`)
        await capture(page, file)
        shots.push(file)
      })
    }
  }
}

await browser.close()

for (const file of shots) {
  await copyFile(file, path.join(artifactsDir, path.basename(file)))
}
console.log('copied', shots.length, 'shots to', artifactsDir)
