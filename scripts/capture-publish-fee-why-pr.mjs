#!/usr/bin/env node
/**
 * Before/after screenshots for the Why €19 publish-fee explanation on /nomad-directory-add/.
 *
 * Usage:
 *   bun scripts/capture-publish-fee-why-pr.mjs --phase=before
 *   bun scripts/capture-publish-fee-why-pr.mjs --phase=after
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/publish-fee-why')
const artifactsDir = '/opt/cursor/artifacts'
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3035)
const base = `http://127.0.0.1:${port}`
const ANON = 'local-test-public-key'
const SERVICE = 'local-test-service-key'

function createMock() {
  return createServer((req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1`)
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (url.pathname.includes('/auth/v1/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ access_token: 'x', token_type: 'bearer', expires_in: 3600, user: null }))
      return
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('[]')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{}')
  })
}

async function waitForServer(url, attempts = 90) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: 'manual' })
      if (res.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Server not ready: ${url}`)
}

async function jumpToBoostStep(page) {
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate(() => {
    localStorage.setItem('nomad-directory-add-form-variant', 'multi_step')
    localStorage.setItem(
      'nomad-directory-add-v1',
      JSON.stringify({
        values: {
          title: 'Harbor Desk Coworking',
          category: 'Coworking',
          website: 'https://example.com/',
          description: 'A listing used for Why €19 publish-fee screenshots.',
          location: 'Lisbon, Portugal',
          special_offer: '',
          email: 'owner@example.com',
          contact_first_name: 'Ada',
          contact_last_name: 'Nomad',
          newsletter_opt_in: false,
          boost: 'free',
        },
        step: 3,
        logo: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
        sentTo: '',
      }),
    )
  })
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForSelector('[data-step="boost"]:not([hidden])', { timeout: 15_000 })
  await page.waitForSelector('[data-publish-fee-notice]:not(.hidden)', { timeout: 10_000 })
}

async function jumpToHero(page) {
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate(() => {
    localStorage.setItem('nomad-directory-add-form-variant', 'multi_step')
    localStorage.removeItem('nomad-directory-add-v1')
  })
  await page.goto(`${base}/nomad-directory-add/?form_variant=multi_step`, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.waitForSelector('#add-listing-intro', { timeout: 10_000 })
}

async function shot(page, name, width, height) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  await page.waitForTimeout(300)
  const file = path.join(outDir, `${phase}-${name}-${width}px.png`)
  const artifact = path.join(artifactsDir, `why19-${phase}-${name}-${width}px.png`)
  await page.screenshot({ path: file, fullPage: false, animations: 'disabled' })
  await copyFile(file, artifact)
  console.log('wrote', file)
  return artifact
}

let savedDevVars = false
let dev
let mock
const files = []

try {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

  const devVars = path.join(root, '.dev.vars')
  try {
    await readFile(devVars)
    savedDevVars = true
    await copyFile(devVars, `${devVars}.capture-bak`)
  } catch {}
  await writeFile(
    devVars,
    [
      `SUPABASE_URL=http://127.0.0.1:${mockPort}`,
      `SUPABASE_ANON_KEY=${ANON}`,
      `SUPABASE_SERVICE_ROLE_KEY=${SERVICE}`,
      'STRIPE_SECRET_KEY=sk_test_publish_fee_capture',
      'DIRECTORY_PUBLISH_FEE_ENABLED=true',
    ].join('\n') + '\n',
  )

  dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  try {
    await waitForServer(`${base}/nomad-directory-add/`)
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : err}\n--- server log ---\n${log.slice(-4000)}`)
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()

  await page.route('**/api/directory-boost-availability/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sold_out: false }),
    })
  })

  await jumpToHero(page)
  files.push(await shot(page, 'add-hero', 1280, 900))
  files.push(await shot(page, 'add-hero', 390, 900))

  await jumpToBoostStep(page)
  await page.evaluate(() => {
    document.querySelector('[data-publish-fee-notice]')?.scrollIntoView({ block: 'center' })
  })
  files.push(await shot(page, 'fee-explanation', 1280, 1000))
  files.push(await shot(page, 'fee-explanation', 390, 1000))

  await browser.close()
  console.log(JSON.stringify({ phase, files }, null, 2))
} finally {
  if (dev?.pid) {
    try {
      process.kill(-dev.pid, 'SIGTERM')
    } catch {
      try {
        dev.kill('SIGTERM')
      } catch {}
    }
  }
  if (mock) await new Promise((resolve) => mock.close(resolve))
  const devVars = path.join(root, '.dev.vars')
  if (savedDevVars) {
    try {
      await copyFile(`${devVars}.capture-bak`, devVars)
      await unlink(`${devVars}.capture-bak`)
    } catch {}
  } else {
    try {
      await unlink(devVars)
    } catch {}
  }
}
