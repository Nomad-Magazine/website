#!/usr/bin/env node
/**
 * Capture real /console/directory-submission/ screenshots against a production
 * `astro build` + `wrangler dev --local` preview (no Astro dev toolbar) and a
 * local mock Supabase. Mocked logo PNG bytes are served so the current logo loads.
 *
 * Usage:
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=all
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=before
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=after-saved
 *   bun scripts/capture-listing-logo-webp-pr.mjs --phase=after-converted
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const phaseArg = process.argv.find((a) => a.startsWith('--phase='))?.slice(8) || 'all'
const phases =
  phaseArg === 'all' ? ['before', 'after-saved', 'after-converted'] : [phaseArg]
const outDir =
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ||
  path.join(root, 'pr-assets/listing-logo-webp')
const artifactDir =
  process.argv.find((a) => a.startsWith('--artifacts='))?.slice(12) ||
  path.join('/opt/cursor/artifacts', 'listing-logo-webp')
const base = 'http://127.0.0.1:3000'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'
const LISTING_ID = '103d909a-82d7-4a07-8c03-a38164ce9cea'
const pagePath = path.join(root, 'src/pages/console/directory-submission.astro')
const pageBackup = `${pagePath}.capture-bak`
const uploadPngPath = path.join(outDir, 'upload-logo.png')
const bunPath = `${process.env.HOME}/.bun/bin:${process.env.PATH}`

const fixtureUser = {
  id: OWNER,
  email: 'owner@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
}

let fixtureLogoUrl = ''
let listing
let failSave = false

function resetListing() {
  listing = {
    id: LISTING_ID,
    owner_id: OWNER,
    legacy_id: '6b1fe4637a949be792e3c186',
    draft: {
      title: 'Nomad Magazine',
      description:
        'The print and digital magazine for digital nomads — destinations, remote work, and community stories.',
      website: 'https://nomad-magazine.com/',
      category: 'Media',
      location: '',
      special_offer: '',
      image: fixtureLogoUrl,
    },
    published: {
      title: 'Nomad Magazine',
      description:
        'The print and digital magazine for digital nomads — destinations, remote work, and community stories.',
      website: 'https://nomad-magazine.com/',
      category: 'Media',
      location: '',
      special_offer: '',
      image: fixtureLogoUrl,
    },
    status: 'approved',
    review_notes: '',
    version: 3,
    updated_at: '2026-12-10T10:00:00Z',
    created_at: '2026-10-01T10:00:00Z',
  }
}

function sessionToken() {
  const t = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: t, exp: t + 7200 }),
    ).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select' || key === 'limit') continue
    const eq = op.match(/^eq\.(.+)$/)
    if (eq) out = out.filter((row) => String(row[key]) === eq[1])
  }
  return out
}

async function bodyJson(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  return body ? JSON.parse(body) : {}
}

function createMock(fixturePngBytes) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }
    try {
      if (url.pathname === '/fixture-logo.png' || url.pathname === '/upload-logo.png') {
        res.setHeader('Content-Type', 'image/png')
        res.setHeader('Cache-Control', 'no-store')
        res.end(fixturePngBytes)
        return
      }
      res.setHeader('Content-Type', 'application/json')
      if (url.pathname === '/auth/v1/otp') {
        res.end('{}')
        return
      }
      if (url.pathname === '/auth/v1/token') {
        const token = sessionToken()
        res.end(
          JSON.stringify({
            access_token: token,
            refresh_token: 'local-refresh',
            expires_in: 7200,
            token_type: 'bearer',
            user: fixtureUser,
          }),
        )
        return
      }
      if (url.pathname === '/auth/v1/user') {
        res.end(JSON.stringify(fixtureUser))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_is_admin') {
        res.end('false')
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        res.end(JSON.stringify(filterRows([listing], url.searchParams)))
        return
      }
      if (
        url.pathname === '/rest/v1/directory_owner_posts' ||
        url.pathname === '/rest/v1/directory_sponsorships' ||
        url.pathname === '/rest/v1/directory_owner_notifications'
      ) {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_save_listing') {
        await bodyJson(req)
        if (failSave) {
          res.statusCode = 400
          res.end(JSON.stringify({ message: 'Logo must be a WebP image', code: 'P0001' }))
          return
        }
        listing.version += 1
        listing.status = 'draft'
        res.end(JSON.stringify(LISTING_ID))
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/storage/v1/')) {
        res.statusCode = 200
        res.end('{}')
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: `Unhandled mock route ${req.method} ${url.pathname}` }))
    } catch (error) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ message: String(error) }))
    }
  })
}

async function waitForServer(url, attempts = 240) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Preview server did not start: ${url}`)
}

async function login(context) {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: 'owner@example.com' },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-console-capture`, { maxRedirects: 0 })
  if (callback.status() !== 302) {
    throw new Error(`Callback failed: ${callback.status()} ${await callback.text()}`)
  }
}

function build(label) {
  console.log(`building (${label})…`)
  // Skip cache-directory-logos (CI-managed assets) and astro check for capture speed.
  execFileSync('bun', ['x', 'wrangler', 'types'], {
    cwd: root,
    env: { ...process.env, PATH: bunPath },
    stdio: 'inherit',
  })
  execFileSync('bun', ['x', 'astro', 'build'], {
    cwd: root,
    env: { ...process.env, PATH: bunPath },
    stdio: 'inherit',
  })
}

async function writeShot(page, name) {
  await page.locator('#logo').scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)
  const toolbar = await page.locator('astro-dev-toolbar, #dev-toolbar-root').count()
  if (toolbar) throw new Error(`Astro dev toolbar present while capturing ${name}`)
  // Notices (error / saved) sit above the form, outside it — capture from the page
  // heading through the form so before/after banners are visible.
  const heading = page.getByRole('heading', { name: 'Keep your listing up to date.' })
  const form = page.locator('form[aria-label="Manage directory listing"]').first()
  await heading.waitFor()
  await form.waitFor()
  const headBox = await heading.boundingBox()
  const formBox = await form.boundingBox()
  if (!headBox || !formBox) throw new Error(`missing bounds for ${name}`)
  const pad = 16
  const clip = {
    x: Math.max(0, Math.min(headBox.x, formBox.x) - pad),
    y: Math.max(0, headBox.y - pad),
    width: Math.max(headBox.width, formBox.width) + pad * 2,
    height: formBox.y + formBox.height - headBox.y + pad * 2,
  }
  const dest = path.join(outDir, `${name}.png`)
  const artifact = path.join(artifactDir, `${name}.png`)
  await page.screenshot({ path: dest, clip })
  await copyFile(dest, artifact)
  console.log('wrote', dest)
  return dest
}

async function waitForLogoImage(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector('img[alt="Current business logo"]')
    return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0
  }, null, { timeout: 15000 })
}

async function withPreview(fixturePngBytes, run) {
  let savedDevVars = false
  let preview
  let mock
  let log = ''
  const devVars = path.join(root, '.dev.vars')
  try {
    mock = createMock(fixturePngBytes)
    await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
    const mockPort = mock.address().port
    fixtureLogoUrl = `http://127.0.0.1:${mockPort}/fixture-logo.png`
    resetListing()

    try {
      await readFile(devVars)
      savedDevVars = true
      await copyFile(devVars, `${devVars}.capture-bak`)
    } catch {}
    await writeFile(devVars, `SUPABASE_URL=http://127.0.0.1:${mockPort}\nSUPABASE_ANON_KEY=${ANON}\n`)

    preview = spawn(
      'bun',
      ['x', 'wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', '3000'],
      {
        cwd: root,
        env: { ...process.env, PATH: bunPath },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    preview.stdout?.on('data', (d) => (log += d))
    preview.stderr?.on('data', (d) => (log += d))
    await waitForServer(`${base}/nomad-directory-edit/`)

    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    })
    const context = await browser.newContext()
    await login(context)
    const files = await run({ context, log })
    await browser.close()
    return files
  } finally {
    if (preview && !preview.killed) {
      preview.kill('SIGTERM')
      await new Promise((r) => setTimeout(r, 1000))
      if (!preview.killed) preview.kill('SIGKILL')
    }
    if (mock) await new Promise((r) => mock.close(r))
    if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
    else {
      try {
        await unlink(devVars)
      } catch {}
    }
  }
}

async function openEdit(context, log) {
  resetListing()
  const page = await context.newPage()
  const response = await page.goto(`${base}/console/directory-submission/?id=${LISTING_ID}`, {
    waitUntil: 'networkidle',
  })
  if (!response || response.status() >= 400) {
    throw new Error(`edit page returned ${response?.status()}\n${log.slice(-3000)}`)
  }
  await page.evaluate(() => document.fonts.ready)
  try {
    await page.getByRole('heading', { name: 'Keep your listing up to date.' }).waitFor({ timeout: 20000 })
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => '')
    throw new Error(`edit heading missing\nurl=${page.url()}\nbody=${body.slice(0, 1500)}\nlog=${log.slice(-2000)}`)
  }
  await waitForLogoImage(page)
  return page
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactDir, { recursive: true })

const fixturePngBytes = await sharp({
  create: { width: 160, height: 160, channels: 3, background: { r: 18, g: 92, b: 78 } },
})
  .png()
  .composite([
    {
      input: Buffer.from(
        `<svg width="160" height="160" xmlns="http://www.w3.org/2000/svg"><text x="80" y="92" text-anchor="middle" fill="#fff" font-size="42" font-family="Arial,sans-serif">NM</text></svg>`,
      ),
      top: 0,
      left: 0,
    },
  ])
  .png()
  .toBuffer()
await writeFile(uploadPngPath, fixturePngBytes)
await writeFile(path.join(outDir, 'fixture-logo.png'), fixturePngBytes)

const allFiles = []

if (phases.includes('before')) {
  await copyFile(pagePath, pageBackup)
  try {
    const mainSource = execFileSync('git', ['show', 'origin/main:src/pages/console/directory-submission.astro'], {
      cwd: root,
      encoding: 'utf8',
    })
    await writeFile(pagePath, mainSource)
    build('before / main page')
    failSave = true
    const files = await withPreview(fixturePngBytes, async ({ context, log }) => {
      const out = []
      for (const width of [1280, 390]) {
        const page = await openEdit(context, log)
        await page.setViewportSize({ width, height: width === 1280 ? 1200 : 1800 })
        await Promise.all([
          page.waitForSelector('text=Logo must be a WebP image', { timeout: 15000 }),
          page.getByRole('button', { name: 'Save draft', exact: true }).click(),
        ])
        out.push(await writeShot(page, `before-edit-${width}`))
        await page.close()
      }
      return out
    })
    allFiles.push(...files)
  } finally {
    await copyFile(pageBackup, pagePath)
    await unlink(pageBackup)
  }
}

const needsAfterBuild = phases.includes('after-saved') || phases.includes('after-converted')
if (needsAfterBuild) {
  build('after / current page')
  failSave = false
}

if (phases.includes('after-saved')) {
  const files = await withPreview(fixturePngBytes, async ({ context, log }) => {
    const out = []
    for (const width of [1280, 390]) {
      const page = await openEdit(context, log)
      await page.setViewportSize({ width, height: width === 1280 ? 1200 : 1800 })
      await Promise.all([
        page.waitForURL(/saved=1/, { timeout: 15000 }),
        page.getByRole('button', { name: 'Save draft', exact: true }).click(),
      ])
      await page.getByRole('status').waitFor()
      await page.getByText(/PNG, JPG, WebP or SVG/i).waitFor()
      await waitForLogoImage(page)
      out.push(await writeShot(page, `after-edit-${width}`))
      await page.close()
    }
    return out
  })
  allFiles.push(...files)
}

if (phases.includes('after-converted')) {
  const files = await withPreview(fixturePngBytes, async ({ context, log }) => {
    const out = []
    for (const width of [1280, 390]) {
      const page = await openEdit(context, log)
      await page.setViewportSize({ width, height: width === 1280 ? 1200 : 1800 })
      await page.getByText(/PNG, JPG, WebP or SVG/i).waitFor()
      await page.locator('#logo').setInputFiles(uploadPngPath)
      await page.waitForFunction(() => {
        const input = document.getElementById('logo')
        const status = document.getElementById('logo-convert-status')
        const preparing = status && !status.hidden && /Preparing/i.test(status.textContent || '')
        return input instanceof HTMLInputElement && input.files?.[0]?.name === 'logo.webp' && !preparing
      }, null, { timeout: 20000 })
      const err = page.locator('#logo-convert-error')
      if (await err.isVisible().catch(() => false)) {
        throw new Error(`logo conversion failed: ${await err.textContent()}`)
      }
      out.push(await writeShot(page, `after-converted-${width}`))
      await page.close()
    }
    return out
  })
  allFiles.push(...files)
}

console.log(JSON.stringify({ phases, outDir, files: allFiles }, null, 2))
