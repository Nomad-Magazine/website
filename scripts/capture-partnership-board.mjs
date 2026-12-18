#!/usr/bin/env node
/**
 * Capture partnership console before/after screenshots (member feed, composer, gate, admin, intro).
 *
 * Usage:
 *   bun scripts/capture-partnership-board.mjs --phase=before
 *   bun scripts/capture-partnership-board.mjs --phase=after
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
const outDir = path.join(root, 'pr-assets/partnership-board')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3021)
const base = `http://127.0.0.1:${port}`
const OWNER = '00000000-0000-4000-8000-000000000001'
const NON_MEMBER = '00000000-0000-4000-8000-000000000002'
const ADMIN = '00000000-0000-4000-8000-000000000099'
const ANON = 'local-test-public-key'
const partnershipsPath = path.join(root, 'src/pages/console/partnerships.astro')
const formPath = path.join(root, 'src/components/PartnershipPostForm.astro')
const devVars = path.join(root, '.dev.vars')

const logo = (file) => `/images/directory-logos/${file}`

const listing = {
  id: '10000000-0000-4000-8000-000000000001',
  owner_id: OWNER,
  legacy_id: '655f34669bac86d0f943d777',
  contact_first_name: 'Alex',
  contact_last_name: 'Rivera',
  draft: {
    title: 'Harbor Desk Coliving',
    description: 'A friendly coliving space for remote workers with quiet desks and strong Wi‑Fi.',
    website: 'https://example.com/harbor-desk/',
    category: 'Coliving',
    location: 'Lisbon, Portugal',
    special_offer: '',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  published: {
    title: 'Harbor Desk Coliving',
    description: 'A friendly coliving space for remote workers with quiet desks and strong Wi‑Fi.',
    website: 'https://example.com/harbor-desk/',
    category: 'Coliving',
    location: 'Lisbon, Portugal',
    special_offer: '',
    image: logo('655f34669bac86d0f943d777.webp'),
  },
  status: 'approved',
  review_notes: '',
  version: 1,
  updated_at: '2026-12-10T10:00:00Z',
  created_at: '2026-11-01T10:00:00Z',
  owner_hidden: false,
}

const listing2 = {
  ...listing,
  id: '10000000-0000-4000-8000-000000000002',
  legacy_id: '655f34669bac86d0f943d778',
  draft: {
    ...listing.draft,
    title: 'Nomad Cover Insurance',
    category: 'Insurance',
  },
  published: {
    ...listing.published,
    title: 'Nomad Cover Insurance',
    category: 'Insurance',
  },
}

const unpublishedListing = {
  ...listing,
  id: '10000000-0000-4000-8000-000000000003',
  owner_id: NON_MEMBER,
  legacy_id: '655f34669bac86d0f943d779',
  published: null,
  status: 'pending',
  draft: { ...listing.draft, title: 'Draft Only Coworking' },
}

const partnershipPosts = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    listing_id: listing.id,
    owner_id: OWNER,
    kind: 'partnership',
    draft: {
      type: 'barter',
      headline: 'Looking for a coworking swap in Asia',
      offer: 'We can offer free desk days and a guest room for visiting teams in Lisbon.',
      looking_for: 'Quiet meeting rooms or day passes in Chiang Mai or Bangkok.',
      commission: '',
      url: 'https://example.com/harbor-desk/partners/',
    },
    published: null,
    status: 'pending',
    review_notes: '',
    version: 1,
    updated_at: '2026-12-17T10:00:00Z',
    created_at: '2026-12-17T10:00:00Z',
    published_at: null,
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    listing_id: listing2.id,
    owner_id: OWNER,
    kind: 'partnership',
    draft: {
      type: 'affiliate',
      headline: 'Join our travel insurance affiliate programme',
      offer: 'Promote nomad-friendly cover with tracked links and monthly payouts.',
      looking_for: '',
      commission: '30% recurring for 12 months',
      url: 'https://example.com/affiliates/',
    },
    published: {
      type: 'affiliate',
      headline: 'Join our travel insurance affiliate programme',
      offer: 'Promote nomad-friendly cover with tracked links and monthly payouts.',
      looking_for: '',
      commission: '30% recurring for 12 months',
      url: 'https://example.com/affiliates/',
    },
    status: 'approved',
    review_notes: '',
    version: 2,
    updated_at: '2026-12-15T10:00:00Z',
    created_at: '2026-10-01T10:00:00Z',
    published_at: '2026-10-02T12:00:00Z',
  },
]

const memberFeed = [
  {
    id: '20000000-0000-4000-8000-000000000010',
    listing_id: listing.legacy_id,
    listing_title: listing.published.title,
    category: 'Coliving',
    image: listing.published.image,
    payload: {
      type: 'barter',
      headline: 'Looking for a coworking swap in Asia',
      offer: 'We can offer free desk days and a guest room for visiting teams in Lisbon.',
      looking_for: 'Quiet meeting rooms or day passes in Chiang Mai or Bangkok.',
      commission: '',
      url: 'https://example.com/harbor-desk/partners/',
    },
    published_at: '2026-12-10T10:00:00Z',
    expires_at: '2027-03-10T10:00:00Z',
    is_own: false,
  },
  {
    id: partnershipPosts[1].id,
    listing_id: listing2.legacy_id,
    listing_title: listing2.published.title,
    category: 'Insurance',
    image: listing2.published.image,
    payload: partnershipPosts[1].published,
    published_at: '2026-10-02T12:00:00Z',
    expires_at: '2026-12-31T12:00:00Z',
    is_own: true,
  },
]

const intros = [
  {
    id: '30000000-0000-4000-8000-000000000001',
    post_id: partnershipPosts[1].id,
    requester_name: 'Maya Chen',
    requester_email: 'maya@example.com',
    requester_company: 'Bali Desk Collective',
    message: 'We run a coliving in Canggu and would love to swap member perks for insurance referrals.',
    created_at: '2026-12-16T12:00:00Z',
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

let mockIsAdmin = false
let mockUserId = OWNER

function sessionToken(sub = OWNER) {
  const now = Math.floor(Date.now() / 1000)
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 })).toString(
      'base64url',
    ),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

function filterRows(rows, search) {
  let out = rows
  for (const [key, op] of search) {
    if (key === 'order' || key === 'select') continue
    const m = op.match(/^eq\.(.+)$/)
    if (m) out = out.filter((row) => String(row[key]) === m[1])
    const inn = op.match(/^in\.\((.+)\)$/)
    if (inn) {
      const values = inn[1].split(',').map((v) => v.replace(/^"|"$/g, ''))
      out = out.filter((row) => values.includes(String(row[key])))
    }
  }
  return out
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
        const token = sessionToken(mockUserId)
        const user =
          mockUserId === ADMIN
            ? { ...fixtureUser, id: ADMIN, email: 'hey@nomadgossip.com' }
            : mockUserId === NON_MEMBER
              ? { ...fixtureUser, id: NON_MEMBER, email: 'draft@example.com' }
              : fixtureUser
        res.end(
          JSON.stringify({
            access_token: token,
            refresh_token: 'local-refresh',
            expires_in: 7200,
            token_type: 'bearer',
            user,
          }),
        )
        return
      }
      if (url.pathname === '/auth/v1/user') {
        const user =
          mockUserId === ADMIN
            ? { ...fixtureUser, id: ADMIN, email: 'hey@nomadgossip.com' }
            : mockUserId === NON_MEMBER
              ? { ...fixtureUser, id: NON_MEMBER, email: 'draft@example.com' }
              : fixtureUser
        res.end(JSON.stringify(user))
        return
      }
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        const all = mockUserId === NON_MEMBER ? [unpublishedListing] : [listing, listing2]
        res.end(JSON.stringify(filterRows(all, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        const prefer = url.searchParams.get('prefer') || ''
        if (req.method === 'HEAD' || prefer.includes('count=exact')) {
          const pending = partnershipPosts.filter((p) => p.status === 'pending')
          res.setHeader('content-range', `0-${Math.max(pending.length - 1, 0)}/${pending.length}`)
          res.end()
          return
        }
        const owned = mockUserId === NON_MEMBER ? [] : partnershipPosts
        res.end(JSON.stringify(filterRows(owned, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_partnership_intros') {
        res.end(JSON.stringify(mockUserId === NON_MEMBER ? [] : filterRows(intros, url.searchParams)))
        return
      }
      if (url.pathname === '/rest/v1/directory_partnership_reads') {
        // No prior cursor → all others' invites count as new / unread.
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_review_orders') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_is_admin') {
        res.end(mockIsAdmin ? 'true' : 'false')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_is_member') {
        const member = mockIsAdmin || mockUserId === OWNER
        res.end(member ? 'true' : 'false')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_member_partnerships') {
        res.end(JSON.stringify(mockUserId === OWNER || mockIsAdmin ? memberFeed : []))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_partnership_unread_count') {
        // One unread other-member invite in the seeded feed.
        const unread = mockUserId === OWNER || mockIsAdmin ? 1 : 0
        res.end(String(unread))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_partnership_mark_seen') {
        res.end('null')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_auto_claim_listings') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_claim_listing') {
        res.statusCode = 400
        res.end(JSON.stringify({ message: 'Manual claim fixture only' }))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_public_updates') {
        res.end('[]')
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
      if (url.pathname === '/rest/v1/rpc/directory_public_active_sponsorships') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_admin_listing_freshness') {
        res.end('[]')
        return
      }
      // Keep capture screenshots clean: unknown authenticated RPCs return empty JSON.
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.end('[]')
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: `Unhandled mock route ${req.method} ${url.pathname}` }))
    } catch (error) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: String(error) }))
    }
  })
}

async function waitForServer(url, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Dev server did not start: ${url}`)
}

async function login(context, email = 'owner@example.com') {
  const loginUrl = `${base}/nomad-directory-edit/?next=%2Fconsole%2F`
  const response = await context.request.post(loginUrl, {
    headers: { Origin: base },
    form: { email },
    maxRedirects: 0,
  })
  if (response.status() >= 400) throw new Error(`Login failed: ${response.status()} ${await response.text()}`)
  const callback = await context.request.get(`${base}/auth/callback/?code=fixture-partnership-capture`, { maxRedirects: 0 })
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

async function shot(page, name, width, height) {
  await page.setViewportSize({ width, height })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' }).catch(() => {})
  await page.evaluate(() => document.fonts.ready).catch(() => {})
  const out = path.join(outDir, `${phase}-${name}-${width}.png`)
  await page.screenshot({ path: out, fullPage: true })
  return out
}

async function clipShot(page, selector, name, width, height) {
  await page.setViewportSize({ width, height })
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' }).catch(() => {})
  const loc = page.locator(selector).first()
  await loc.scrollIntoViewIfNeeded()
  await page.waitForTimeout(150)
  const box = await loc.boundingBox()
  if (!box) throw new Error(`Missing clip target: ${selector}`)
  const out = path.join(outDir, `${phase}-${name}-${width}.png`)
  await page.screenshot({
    path: out,
    clip: {
      x: Math.max(0, box.x - 8),
      y: Math.max(0, box.y - 8),
      width: Math.min(width - 8, box.width + 16),
      height: Math.min(height - 40, box.height + 16),
    },
  })
  return out
}

let dev
let mock
let savedPartnerships
let savedForm
let savedDevVars = false
const files = []

try {
  await mkdir(outDir, { recursive: true })

  if (phase === 'before') {
    savedPartnerships = await readFile(partnershipsPath, 'utf8')
    await writeFile(
      partnershipsPath,
      execFileSync('git', ['show', 'origin/main:src/pages/console/partnerships.astro'], { cwd: root, encoding: 'utf8' }),
    )
    try {
      savedForm = await readFile(formPath, 'utf8')
    } catch {}
  }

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
      `SUPABASE_SERVICE_ROLE_KEY=local-test-service-key`,
    ].join('\n') + '\n',
  )

  dev = spawn('bun', ['run', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  await waitForServer(`${base}/nomad-directory-edit/`)

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })

  if (phase === 'before') {
    mockIsAdmin = false
    mockUserId = OWNER
    const context = await browser.newContext()
    const page = await context.newPage()
    await login(context)
    await page.goto(`${base}/console/partnerships/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForSelector('text=coming soon', { timeout: 30000 })
    files.push(await shot(page, 'console-placeholder', 1280, 900))
    files.push(await shot(page, 'console-placeholder', 390, 1100))
    await context.close()
  } else {
    // Unread badge on console nav (/console/)
    mockIsAdmin = false
    mockUserId = OWNER
    {
      const context = await browser.newContext()
      const page = await context.newPage()
      await login(context)
      await page.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForSelector('[data-partnership-unread]', { timeout: 30000 })
      for (const [width, height] of [
        [1280, 900],
        [390, 1100],
      ]) {
        files.push(await shot(page, 'console-nav-badge', width, height))
      }
      await context.close()
    }

    // Member feed (includes New tags when last_seen is empty)
    mockIsAdmin = false
    mockUserId = OWNER
    {
      const context = await browser.newContext()
      const page = await context.newPage()
      await login(context)
      await page.goto(`${base}/console/partnerships/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForSelector('[data-partnership-feed]', { timeout: 30000 })
      await page.waitForSelector('[data-partnership-new]', { timeout: 30000 })
      await page.waitForSelector('text=Looking for a coworking swap', { timeout: 30000 })
      for (const [width, height] of [
        [1280, 1400],
        [390, 1800],
      ]) {
        files.push(await clipShot(page, '[data-partnership-feed]', 'console-feed', width, height))
        files.push(await clipShot(page, '[data-partnership-form]', 'console-composer-barter', width, height))
        await page.locator('input[name="type"][value="affiliate"]').check()
        await page.waitForTimeout(150)
        files.push(await clipShot(page, '[data-partnership-form]', 'console-composer-affiliate', width, height))
        await page.locator('input[name="type"][value="barter"]').check()
        await page.locator('[data-intro-open]').first().click()
        await page.waitForSelector('[data-intro-form]:not(.hidden)')
        files.push(
          await clipShot(
            page,
            '[data-partnership-card]:has([data-intro-form]:not(.hidden))',
            'console-intro-form',
            width,
            height,
          ),
        )
        await page.locator('[data-intro-form]:not(.hidden)').evaluate((el) => el.classList.add('hidden'))
        await page.waitForSelector('text=Renew')
        files.push(await clipShot(page, '[data-partnership-posts]', 'console-own-posts', width, height))
      }
      await context.close()
    }

    // Non-member gate
    mockUserId = NON_MEMBER
    mockIsAdmin = false
    {
      const context = await browser.newContext()
      const page = await context.newPage()
      await login(context, 'draft@example.com')
      await page.goto(`${base}/console/partnerships/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForSelector('[data-partnership-gate]', { timeout: 30000 })
      files.push(await shot(page, 'console-non-member', 1280, 900))
      files.push(await shot(page, 'console-non-member', 390, 1100))
      await context.close()
    }

    // Admin queue
    mockIsAdmin = true
    mockUserId = ADMIN
    {
      const context = await browser.newContext()
      const page = await context.newPage()
      await login(context, 'hey@nomadgossip.com')
      await page.goto(`${base}/console/admin/directory/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForSelector('text=Partnership', { timeout: 30000 })
      files.push(await shot(page, 'admin-queue', 1280, 1400))
      files.push(await shot(page, 'admin-queue', 390, 1600))
      await context.close()
    }
  }

  await browser.close()
  console.log(`Captured ${files.length} screenshots → ${outDir}`)
  for (const f of files) console.log(' -', path.relative(root, f))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  if (savedPartnerships) await writeFile(partnershipsPath, savedPartnerships)
  if (savedForm) await writeFile(formPath, savedForm)
  if (savedDevVars) {
    await copyFile(`${devVars}.capture-bak`, devVars)
    await unlink(`${devVars}.capture-bak`).catch(() => {})
  } else {
    await unlink(devVars).catch(() => {})
  }
  if (dev) {
    try {
      process.kill(-dev.pid, 'SIGTERM')
    } catch {
      dev.kill('SIGTERM')
    }
  }
  if (mock) await new Promise((resolve) => mock.close(resolve))
}
