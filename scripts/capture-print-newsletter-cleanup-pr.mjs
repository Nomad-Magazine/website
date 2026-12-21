#!/usr/bin/env node
/**
 * Before/after screenshots for outdated print/newsletter cleanup PR.
 * Usage:
 *   bun scripts/capture-print-newsletter-cleanup-pr.mjs --before-url=https://nomad-magazine.com --only=before
 *   bun scripts/capture-print-newsletter-cleanup-pr.mjs --after-url=http://127.0.0.1:4321 --only=after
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
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/print-newsletter-cleanup'))
const artifactsDir = '/opt/cursor/artifacts'
const beforeBase = (beforeArg?.slice(13) ?? 'https://nomad-magazine.com').replace(/\/$/, '')
const afterBase = (afterArg?.slice(12) ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
const only = onlyArg?.slice(7) // before | after | both

const viewports = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
]

const pages = [
  { key: 'home-header', path: '/', clip: 'header' },
  { key: 'home-footer', path: '/', clip: 'footer' },
  { key: 'partners', path: '/partners/', clip: 'page' },
  { key: 'writers', path: '/writers/', clip: 'page' },
  { key: 'directory-edit', path: '/nomad-directory-edit/', clip: 'page' },
  { key: 'newsletter', path: '/newsletter/', clip: 'page' },
]

async function hideChrome(page) {
  await page.addStyleTag({
    content: `
      astro-dev-toolbar, [data-astro-dev-toolbar],
      #announcement-ticker, #sticky-cta { display: none !important; }
    `,
  }).catch(() => {})
}

async function captureOne(page, baseUrl, pageSpec, viewport, outfile) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.goto(`${baseUrl}${pageSpec.path}`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await hideChrome(page)
  await page.waitForTimeout(500)

  if (pageSpec.clip === 'header') {
    const header = page.locator('header').first()
    await header.screenshot({ path: outfile, animations: 'disabled' })
  } else if (pageSpec.clip === 'footer') {
    const footer = page.locator('footer').first()
    await footer.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    await footer.screenshot({ path: outfile, animations: 'disabled' })
  } else {
    await page.screenshot({ path: outfile, fullPage: false, animations: 'disabled' })
  }
  console.log('wrote', path.relative(root, outfile))
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactsDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ reducedMotion: 'reduce' })

async function runPhase(phase, base) {
  for (const pageSpec of pages) {
    for (const vp of viewports) {
      const name = `${phase}-${pageSpec.key}-${vp.name}.png`
      const outfile = path.join(outDir, name)
      const page = await context.newPage()
      try {
        await captureOne(page, base, pageSpec, vp, outfile)
        await copyFile(outfile, path.join(artifactsDir, name)).catch(() => {})
      } finally {
        await page.close()
      }
    }
  }
}

if (only !== 'after') await runPhase('before', beforeBase)
if (only !== 'before') await runPhase('after', afterBase)

await browser.close()
console.log('done', outDir)
