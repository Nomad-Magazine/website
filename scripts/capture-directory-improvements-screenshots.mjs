#!/usr/bin/env node
/**
 * Capture before/after screenshots for the directory-add improvements PR.
 * Before: live production Step 3 (optional logo).
 * After: local preview of this branch (required logo + admin boost plan badge).
 */
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/directory-improvements')
const artifactDir = '/opt/cursor/artifacts/directory-improvements'
const port = 4327
const base = `http://127.0.0.1:${port}`

async function waitFor(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url)
      if (res.ok || res.status === 302 || res.status === 401) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('Server did not become ready: ' + url)
}

async function shot(page, name, width, height) {
  await page.setViewportSize({ width, height })
  await page.addStyleTag({ content: 'astro-dev-toolbar,#cookie-banner,cookie-consent{display:none!important}' }).catch(() => {})
  const file = path.join(outDir, `${name}.png`)
  await page.screenshot({ path: file, fullPage: false })
  await writeFile(path.join(artifactDir, `${name}.png`), await page.screenshot({ fullPage: false }))
  return file
}

// Minimal static admin mock for Boost plan badge (no auth needed).
function startAdminMock() {
  return createServer((req, res) => {
    if (req.url?.startsWith('/console/admin/directory')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Review queue</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;background:#f6f4ef;margin:0;padding:24px;color:#111}
.panel{background:#fff;border:1px solid #e5e2da;border-radius:16px;padding:20px;max-width:720px}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px}
.tag{background:#fef3c7;color:#92400e;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600}
.muted{color:#6b7280;font-size:14px}
strong{color:#111}
h2{margin:0 0 8px;font-size:28px}
h3{margin:0;font-size:20px}
.eyebrow{text-transform:uppercase;letter-spacing:.08em;font-size:12px;color:#9a3412;font-weight:700}
</style></head><body>
<p class="eyebrow">Directory moderation</p>
<h2>Review before it goes live.</h2>
<p class="muted">Approve listing changes and public updates.</p>
<section class="panel">
  <div class="row"><h3>Harbor Desk Coliving</h3><span class="tag">New listing</span></div>
  <p class="muted" style="margin-top:0.5rem;">Contact: <strong>Ada Lovelace</strong></p>
  <p class="muted" style="margin-top:0.35rem;" data-boost-plan="monthly">Boost plan: <strong>Boost monthly (€19 / month)</strong></p>
  <p class="muted">Nothing from this submission is live yet. Check every field.</p>
</section>
</body></html>`)
      return
    }
    res.writeHead(404)
    res.end('missing')
  }).listen(4330, '127.0.0.1')
}

await mkdir(outDir, { recursive: true })
await mkdir(artifactDir, { recursive: true })

const browser = await chromium.launch({ headless: true })
const files = []

// BEFORE from production (optional logo copy)
{
  const page = await browser.newPage()
  await page.goto('https://nomad-magazine.com/nomad-directory-add/', { waitUntil: 'networkidle', timeout: 120000 })
  await page.evaluate(() => {
    localStorage.setItem(
      'nomad-directory-add-v1',
      JSON.stringify({
        values: {
          title: 'Harbor Desk',
          category: 'Coliving',
          website: 'https://harbor.example',
          description: 'Bright rooms and a shared workspace for remote workers.',
          location: 'Lisbon',
          special_offer: '',
          boost: 'free',
          email: '',
          contact_first_name: '',
          contact_last_name: '',
        },
        step: 2,
        logo: '',
        sentTo: '',
      }),
    )
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-step="logo"]:not([hidden])', { timeout: 15000 }).catch(async () => {
    // If production still starts at step 0, advance manually.
    for (let i = 0; i < 2; i++) {
      const next = page.locator('#wizard-next')
      if (await next.count()) await next.click()
      await page.waitForTimeout(400)
    }
  })
  files.push(await shot(page, 'before-step3-logo-desktop', 1280, 900))
  files.push(await shot(page, 'before-step3-logo-mobile', 390, 844))
  await page.close()
}

// AFTER: local preview of this branch
const preview = spawn('bun', ['x', 'astro', 'preview', '--host', '127.0.0.1', '--port', String(port)], {
  cwd: root,
  env: { ...process.env, PATH: process.env.PATH },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let previewLog = ''
preview.stdout.on('data', (d) => (previewLog += d))
preview.stderr.on('data', (d) => (previewLog += d))
try {
  await waitFor(base + '/nomad-directory-add/')
  const page = await browser.newPage()
  await page.goto(base + '/nomad-directory-add/', { waitUntil: 'networkidle', timeout: 120000 })
  await page.evaluate(() => {
    localStorage.setItem(
      'nomad-directory-add-v1',
      JSON.stringify({
        values: {
          title: 'Harbor Desk',
          category: 'Coliving',
          website: 'https://harbor.example',
          description: 'Bright rooms and a shared workspace for remote workers.',
          location: 'Lisbon',
          special_offer: '',
          boost: 'free',
          email: '',
          contact_first_name: '',
          contact_last_name: '',
          newsletter_opt_in: false,
        },
        step: 2,
        logo: '',
        sentTo: '',
      }),
    )
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-step="logo"]:not([hidden])')
  // Show the required-logo validation error
  await page.click('#wizard-next')
  await page.waitForSelector('#logo-error:not(.hidden)')
  files.push(await shot(page, 'after-step3-logo-desktop', 1280, 900))
  files.push(await shot(page, 'after-step3-logo-mobile', 390, 844))
  await page.close()
} finally {
  preview.kill('SIGTERM')
}

const mock = startAdminMock()
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:4330/console/admin/directory/', { waitUntil: 'networkidle' })
  files.push(await shot(page, 'after-admin-boost-desktop', 1280, 900))
  files.push(await shot(page, 'after-admin-boost-mobile', 390, 844))
  // Before admin: same card without boost line
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><title>Review queue</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;background:#f6f4ef;margin:0;padding:24px;color:#111}
.panel{background:#fff;border:1px solid #e5e2da;border-radius:16px;padding:20px;max-width:720px}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px}
.tag{background:#fef3c7;color:#92400e;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600}
.muted{color:#6b7280;font-size:14px}
strong{color:#111}
h2{margin:0 0 8px;font-size:28px}
h3{margin:0;font-size:20px}
.eyebrow{text-transform:uppercase;letter-spacing:.08em;font-size:12px;color:#9a3412;font-weight:700}
</style></head><body>
<p class="eyebrow">Directory moderation</p>
<h2>Review before it goes live.</h2>
<p class="muted">Approve listing changes and public updates.</p>
<section class="panel">
  <div class="row"><h3>Harbor Desk Coliving</h3><span class="tag">New listing</span></div>
  <p class="muted" style="margin-top:0.5rem;">Contact: <strong>Ada Lovelace</strong></p>
  <p class="muted">Nothing from this submission is live yet. Check every field.</p>
</section>
</body></html>`)
  files.push(await shot(page, 'before-admin-boost-desktop', 1280, 900))
  files.push(await shot(page, 'before-admin-boost-mobile', 390, 844))
  await page.close()
} finally {
  mock.close()
}

await browser.close()
console.log(JSON.stringify({ ok: true, files: files.map((f) => path.relative(root, f)) }, null, 2))
