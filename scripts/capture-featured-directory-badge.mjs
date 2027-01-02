#!/usr/bin/env node
/**
 * Real /console/ screenshots for the Featured Directory badge PR.
 * Uses a local mock Supabase transport + `astro dev` (same pattern as other console captures).
 *
 *   bun scripts/capture-featured-directory-badge.mjs --phase=before
 *   bun scripts/capture-featured-directory-badge.mjs --phase=after
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { readFile, writeFile, unlink, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const outArg = process.argv.find((a) => a.startsWith('--out='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/featured-directory-badge'))
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3022)
const base = `http://127.0.0.1:${port}`
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'
const devVars = path.join(root, '.dev.vars')

const trackedForBefore = [
  'src/pages/console/badges.astro',
  'src/pages/console/index.astro',
  'src/components/AwardEmbed.astro',
  'src/layouts/console/ConsoleLayout.astro',
  'src/utils/directory-console-email.ts',
]

const newForBefore = [
  'src/components/FeaturedDirectoryBadgeEmbed.astro',
  'src/utils/directory-featured-badge.ts',
  'src/utils/directory-featured-badge-analytics.ts',
  'src/utils/console-ga4.ts',
]

const logo = (file) => `/images/directory-logos/${file}`

const liveListing = {
  id: '10000000-0000-4000-8000-000000000001',
  owner_id: OWNER,
  legacy_id: '655f34669bac86d0f943d777',
  draft: {
    title: 'Harbor Desk Coliving',
    description: 'A friendly coliving space for remote workers with quiet desks, weekly community meals and strong Wi‑Fi.',
    website: 'https://example.com/harbor-desk/',
    category: 'Coliving',
    location: 'Lisbon, Portugal',
    special_offer: 'One free community dinner for new guests.',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  published: {
    title: 'Harbor Desk Coliving',
    description: 'A friendly coliving space for remote workers with quiet desks, weekly community meals and strong Wi‑Fi.',
    website: 'https://example.com/harbor-desk/',
    category: 'Coliving',
    location: 'Lisbon, Portugal',
    special_offer: 'One free community dinner for new guests.',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  status: 'approved',
  review_notes: '',
  version: 3,
  boost_plan: 'free',
  updated_at: '2026-11-20T10:00:00Z',
  created_at: '2026-10-01T10:00:00Z',
}

const awards = [
  {
    id: '90000000-0000-4000-8000-000000000001',
    listing_id: liveListing.legacy_id,
    listing_title: liveListing.draft.title,
    vote_count: 42,
    tied_winners: 1,
    kind: 'month',
    starts_at: '2026-10-01T00:00:00Z',
    ends_at: '2026-10-31T23:59:59Z',
    finalized_at: '2026-11-01T00:10:00Z',
    revoked_at: null,
  },
]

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

function sessionToken() {
  const now = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 }),
    ).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let filtered = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select') continue
    const eq = String(op).match(/^eq\.(.+)$/)
    if (eq) filtered = filtered.filter((row) => String(row[key]) === eq[1])
  }
  return filtered
}

async function bodyJson(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  return body ? JSON.parse(body) : {}
}

function createMock() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }
    try {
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
      if (url.pathname === '/rest/v1/rpc/directory_public_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_owner_hidden_listing_ids') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_auto_claim_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_partnership_unread_count') {
        res.end('0')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_public_awards') {
        const args = await bodyJson(req)
        if (args.p_award_id) {
          res.end(JSON.stringify(awards.filter((a) => a.id === args.p_award_id)))
          return
        }
        if (args.p_listing_id) {
          res.end(JSON.stringify(awards.filter((a) => a.listing_id === args.p_listing_id)))
          return
        }
        res.end(JSON.stringify(awards))
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        res.end(JSON.stringify(filterRows([liveListing], url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_verified_orders') {
        res.end('[]')
        return
      }
      if (url.pathname.startsWith('/rest/v1/rpc/') || url.pathname.startsWith('/rest/v1/')) {
        res.end('[]')
        return
      }
      res.end('{}')
    } catch (err) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(err) }))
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
  throw new Error('Dev server did not start: ' + url)
}

async function login(context) {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email: 'owner@example.com' },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-featured-badge`, {
    maxRedirects: 0,
  })
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

const restored = []

async function snapshotBeforeFiles() {
  for (const relative of trackedForBefore) {
    const filePath = path.join(root, relative)
    const previous = await readFile(filePath, 'utf8')
    const main = execFileSync('git', ['show', `origin/main:${relative}`], { cwd: root, encoding: 'utf8' })
    await writeFile(filePath, main)
    restored.push({ filePath, previous })
  }
  for (const relative of newForBefore) {
    const filePath = path.join(root, relative)
    const previous = await readFile(filePath, 'utf8').catch(() => null)
    if (previous != null) {
      await unlink(filePath)
      restored.push({ filePath, previous })
    }
  }
}

async function undoRestores() {
  for (const item of restored.reverse()) {
    if (item.previous == null) await unlink(item.filePath).catch(() => {})
    else await writeFile(item.filePath, item.previous)
  }
  restored.length = 0
}

async function renderApprovalEmailShot(page, outfile, width, height) {
  // Load email builder from whatever source is currently on disk (main or branch).
  const { buildOwnerApprovalEmail } = await import(
    path.join(root, 'src/utils/directory-console-email.ts') + `?t=${Date.now()}`
  )
  const approval = buildOwnerApprovalEmail({
    title: 'Harbor Desk Coliving',
    firstPublish: true,
    directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
    consoleUrl: 'https://nomad-magazine.com/console/',
  })
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f3f4f6;font-family:Georgia,serif;">
  <div style="max-width:560px;margin:32px auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e5e7eb;">
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px;">Subject: ${approval.subject}</p>
    ${approval.html}
  </div>
</body></html>`
  await page.setViewportSize({ width, height })
  await page.setContent(html, { waitUntil: 'networkidle' })
  await page.screenshot({ path: outfile, fullPage: true, animations: 'disabled' })
}

/** Contact sheet of every category award tile at 1×. */
async function renderCategoryContactSheet(page, outfile) {
  const manifest = JSON.parse(
    await readFile(path.join(root, 'public/images/directory-featured-badge/manifest.json'), 'utf8'),
  )
  const cells = []
  for (const entry of manifest.categories) {
    const svg = await readFile(
      path.join(root, 'public/images/directory-featured-badge', entry.files.tileSvg),
      'utf8',
    )
    cells.push(
      `<figure style="margin:0;padding:8px;background:#fff;border:1px solid #e7e5e4;border-radius:8px;text-align:center;">
        <div style="line-height:0;display:flex;justify-content:center;">${svg}</div>
        <figcaption style="margin-top:8px;font:12px/1.3 system-ui,sans-serif;color:#444;">${entry.label}</figcaption>
      </figure>`,
    )
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f5f5f4;padding:24px;font-family:system-ui,sans-serif;">
  <h1 style="margin:0 0 8px;font-size:18px;">Featured Directory badge — all category tiles (1×)</h1>
  <p style="margin:0 0 20px;font-size:13px;color:#666;">Year ${manifest.year} · ${manifest.categories.length} categories · Inter Display Medium</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;">
    ${cells.join('\n')}
  </div>
</body></html>`
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.setContent(html, { waitUntil: 'networkidle' })
  await page.screenshot({ path: outfile, fullPage: true, animations: 'disabled' })
}

/** Real-size tile + bar on a sample footer (light or dark). */
async function renderFooterBadgeShot(page, outfile, theme) {
  const tile = path.join(root, 'public/images/directory-featured-badge/tile-coliving.svg')
  const bar = path.join(root, 'public/images/directory-featured-badge/bar-coliving.svg')
  const tileSvg = await readFile(tile, 'utf8')
  const barSvg = await readFile(bar, 'utf8')
  const bg = theme === 'dark' ? '#171817' : '#f5f5f4'
  const fg = theme === 'dark' ? '#e7e5e4' : '#29251b'
  const muted = theme === 'dark' ? '#a8a29e' : '#78716c'
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:${bg};font-family:Georgia,serif;color:${fg};">
  <footer style="max-width:720px;margin:0 auto;padding:48px 32px 40px;">
    <p style="margin:0 0 8px;font-size:18px;font-weight:700;">Harbor Desk Coliving</p>
    <p style="margin:0 0 28px;font-size:14px;color:${muted};">Quiet desks · Lisbon</p>
    <p style="margin:0 0 12px;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${muted};">Award tile</p>
    <div style="margin:0 0 28px;line-height:0;">${tileSvg}</div>
    <p style="margin:0 0 12px;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${muted};">Compact bar</p>
    <div style="margin:0;line-height:0;">${barSvg}</div>
  </footer>
</body></html>`
  await page.setViewportSize({ width: 800, height: 700 })
  await page.setContent(html, { waitUntil: 'networkidle' })
  await page.screenshot({ path: outfile, fullPage: true, animations: 'disabled' })
}

await mkdir(outDir, { recursive: true })
// Drop leftover mockup HTML from the first pass.
for (const stale of [
  'after-console.html',
  'before-console.html',
  'after-badges.html',
  'after-approval-email.html',
]) {
  await unlink(path.join(outDir, stale)).catch(() => {})
}

if (phase === 'before') await snapshotBeforeFiles()

let mock
let dev
let savedDevVars = false
const files = []
let log = ''

try {
  mock = createMock()
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const mockPort = mock.address().port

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
      'SUPABASE_SERVICE_ROLE_KEY=local-test-service-key',
    ].join('\n') + '\n',
  )

  execFileSync('bun', ['x', 'wrangler', 'types'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: 'ignore',
  })

  // Do not commit wrangler-generated types from captures.
  const wranglerTypes = path.join(root, 'worker-configuration.d.ts')
  const wranglerTypesBak = await readFile(wranglerTypes, 'utf8').catch(() => null)

  dev = spawn('bun', ['x', 'astro', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  await waitForServer(`${base}/`)

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  await login(context)
  const page = await context.newPage()

  for (const [width, height, suffix] of [
    [1280, 1600, '1280'],
    [390, 2200, '390'],
  ]) {
    await page.setViewportSize({ width, height })

    // Full badges page
    {
      const response = await page.goto(`${base}/console/badges/`, { waitUntil: 'networkidle', timeout: 120000 })
      if (!response || response.status() >= 400) {
        throw new Error(`/console/badges/ returned ${response?.status()}`)
      }
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await page.waitForTimeout(400)
      const name = `${phase}-badges-${suffix}.png`
      await page.screenshot({ path: path.join(outDir, name), fullPage: true, animations: 'disabled' })
      files.push(name)
      console.log('wrote', name)

      // Award embed crop when present
      const award = page.locator('.award-embed').first()
      if ((await award.count()) > 0) {
        const awardName = `${phase}-award-embed-${suffix}.png`
        await award.screenshot({ path: path.join(outDir, awardName), animations: 'disabled' })
        files.push(awardName)
        console.log('wrote', awardName)
      }
    }

    // Listing card on console home
    {
      const response = await page.goto(`${base}/console/`, { waitUntil: 'networkidle', timeout: 120000 })
      if (!response || response.status() >= 400) {
        throw new Error(`/console/ returned ${response?.status()}`)
      }
      await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await page.waitForTimeout(400)
      const card = page.locator('.listing-card').first()
      await card.waitFor({ state: 'visible' })
      const cardName = `${phase}-listing-card-${suffix}.png`
      await card.screenshot({ path: path.join(outDir, cardName), animations: 'disabled' })
      files.push(cardName)
      console.log('wrote', cardName)
    }

    // Approval email (template render of whatever is on disk for this phase)
    {
      const emailName = `${phase}-approval-email-${suffix}.png`
      await renderApprovalEmailShot(page, path.join(outDir, emailName), width, Math.max(height, 900))
      files.push(emailName)
      console.log('wrote', emailName)
    }
  }

  if (phase === 'after') {
    for (const theme of ['light', 'dark']) {
      const name = `after-footer-${theme}.png`
      await renderFooterBadgeShot(page, path.join(outDir, name), theme)
      files.push(name)
      console.log('wrote', name)
    }
    {
      const name = 'after-category-tiles-contact-sheet.png'
      await renderCategoryContactSheet(page, path.join(outDir, name))
      files.push(name)
      console.log('wrote', name)
    }
  }

  await browser.close()

  if (wranglerTypesBak != null) await writeFile(wranglerTypes, wranglerTypesBak)
  else await unlink(wranglerTypes).catch(() => {})
} catch (err) {
  console.error(log.slice(-6000))
  throw err
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (phase === 'before') await undoRestores()
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}

console.log(JSON.stringify({ phase, outDir, files }, null, 2))
