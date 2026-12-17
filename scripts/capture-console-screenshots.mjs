#!/usr/bin/env node
/**
 * Capture real /console/ pages against `bun run dev` with a local mock Supabase transport.
 * No production calls; fixture users and sample listing data only.
 *
 * Usage: node scripts/capture-console-screenshots.mjs --phase=before|after --out=pr-assets/pr-53
 *        node scripts/capture-console-screenshots.mjs --set=listing-cards --phase=after --out=pr-assets/pr-54
 *        node scripts/capture-console-screenshots.mjs --set=pr-54 --phase=after --out=pr-assets/pr-54
 *        node scripts/capture-console-screenshots.mjs --set=auto-claim --phase=before --out=pr-assets/pr-56
 *        node scripts/capture-console-screenshots.mjs --set=auto-claim --phase=after --out=pr-assets/pr-56
 *        node scripts/capture-console-screenshots.mjs --set=owner-edits --phase=after --out=pr-assets/owner-edits
 *        node scripts/capture-console-screenshots.mjs --set=copy --phase=after --out=pr-assets/console-copy
 *        node scripts/capture-console-screenshots.mjs --set=status-labels --phase=after --out=pr-assets/status-labels
 *        node scripts/capture-console-screenshots.mjs --set=review-queue --phase=after --out=pr-assets/review-queue
 *        node scripts/capture-console-screenshots.mjs --set=hide-listing --phase=after --out=pr-assets/hide-listing
 *        node scripts/capture-console-screenshots.mjs --set=confirm-listing --phase=before --out=pr-assets/listing-confirm
 *        node scripts/capture-console-screenshots.mjs --set=confirm-listing --phase=after --out=pr-assets/listing-confirm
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
const consoleCss = path.join(root, 'src/styles/console.css')
const devVars = path.join(root, '.dev.vars')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const outArg = process.argv.find((a) => a.startsWith('--out='))
const outDir = path.resolve(outArg?.slice(6) ?? path.join(root, 'pr-assets/pr-53'))
const captureSet = process.argv.find((a) => a.startsWith('--set='))?.slice(6) ?? 'full'
const touchup = process.argv.includes('--touchup')
const indexPath = path.join(root, 'src/pages/console/index.astro')
const adminDirectoryPath = path.join(root, 'src/pages/console/admin/directory.astro')
const layoutPath = path.join(root, 'src/layouts/console/ConsoleLayout.astro')
const consoleUiSets = new Set(['listing-cards', 'pr-54', 'auto-claim', 'confirm-listing'])
const base = 'http://127.0.0.1:3000'
const OWNER = '00000000-0000-4000-8000-000000000001'
const ANON = 'local-test-public-key'

const logo = (file) => `/images/directory-logos/${file}`

const autoClaimListing = {
  id: '10000000-0000-4000-8000-0000000010',
  owner_id: OWNER,
  legacy_id: 'screenshot-auto-claim-legacy',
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
  version: 1,
  updated_at: '2026-11-27T10:00:00Z',
  created_at: '2026-11-27T10:00:00Z',
}

const allListings = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    owner_id: OWNER,
    legacy_id: '655f34669bac86d0f943d777',
    draft: {
      title: 'Harbor Coliving Lisboa',
      description: 'Bright rooms and shared workspace for remote workers exploring Portugal.',
      website: 'https://example.com/harbor-coliving/',
      category: 'Coliving',
      location: 'Lisboa, Portugal',
      special_offer: '10% off the first month',
      image: logo('655f34669bac86d0f943d777.webp'),
    },
    published: {
      title: 'Harbor Coliving Lisboa',
      description: 'Bright rooms and shared workspace for remote workers exploring Portugal.',
      website: 'https://example.com/harbor-coliving/',
      category: 'Coliving',
      location: 'Lisboa, Portugal',
      special_offer: '10% off the first month',
      image: logo('655f34669bac86d0f943d777.webp'),
    },
    status: 'approved',
    review_notes: '',
    version: 3,
    updated_at: '2026-11-20T10:00:00Z',
    created_at: '2026-10-01T10:00:00Z',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    owner_id: OWNER,
    legacy_id: null,
    draft: {
      title: 'Summit Remote Hub',
      description: 'Mountain coworking with fast Wi‑Fi and weekly community events.',
      website: 'https://example.com/summit-hub/',
      category: 'Coworking',
      location: 'Bansko, Bulgaria',
      special_offer: '',
      image: logo('655f34669bac86d0f943d793.webp'),
    },
    published: null,
    status: 'pending',
    review_notes: '',
    version: 1,
    updated_at: '2026-11-25T10:00:00Z',
    created_at: '2026-11-25T10:00:00Z',
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    owner_id: OWNER,
    legacy_id: '655f34669bac86d0f943d7a8',
    draft: {
      title: 'Nomad Grove Café',
      description: 'Updated evening workshops and a new quiet room for focus sessions.',
      website: 'https://example.com/nomad-grove/',
      category: 'Café',
      location: 'Chiang Mai, Thailand',
      special_offer: 'Free coffee with day pass',
      image: logo('655f34669bac86d0f943d7a8.webp'),
    },
    published: {
      title: 'Nomad Grove Café',
      description: 'Community café with reliable Wi‑Fi and healthy lunches.',
      website: 'https://example.com/nomad-grove/',
      category: 'Café',
      location: 'Chiang Mai, Thailand',
      special_offer: 'Free coffee with day pass',
      image: logo('655f34669bac86d0f943d7a8.webp'),
    },
    status: 'pending',
    review_notes: '',
    version: 4,
    updated_at: '2026-11-26T10:00:00Z',
    created_at: '2026-09-01T10:00:00Z',
  },
]

const allPosts = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    owner_id: OWNER,
    listing_id: allListings[0].id,
    kind: 'update',
    draft: { title: 'Winter rooftop dinners', body: 'Join weekly dinners with founders and travelers.', url: 'https://example.com/events/' },
    published: { title: 'Autumn open mic nights', body: 'Live music every Thursday.', url: 'https://example.com/music/' },
    status: 'approved',
    review_notes: '',
    version: 2,
    updated_at: '2026-11-10T10:00:00Z',
    created_at: '2026-10-15T10:00:00Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    owner_id: OWNER,
    listing_id: allListings[2].id,
    kind: 'update',
    draft: { title: 'New quiet room hours', body: 'Silent focus time is now 9am–1pm daily.', url: '' },
    published: null,
    status: 'pending',
    review_notes: '',
    version: 1,
    updated_at: '2026-11-26T11:00:00Z',
    created_at: '2026-11-26T11:00:00Z',
  },
]

// Published rows the public directory RPC returns for the owner-edits capture: one owner-approved edit to an existing listing.
const ownerEditRows = [
  {
    id: '6b098148150e7b2f4c791752',
    payload: {
      title: 'ViraSIM eSim',
      description: 'Owner-approved edit: instant eSIM data for 190+ countries with a new 24/7 chat support line.',
      website: 'https://example.com/virasim/',
      category: 'eSim',
      location: '',
      special_offer: 'Use code NOMAD10 for 10% off your first plan.',
      image: '',
    },
  },
]

const statusListings = [
  { ...allListings[0], id: '10000000-0000-4000-8000-000000000011', draft: { ...allListings[0].draft, title: 'Harbor Coliving Lisboa (live, unsaved draft)', special_offer: '15% off the first month' }, status: 'draft' },
  { ...allListings[2], id: '10000000-0000-4000-8000-000000000012', draft: { ...allListings[2].draft, title: 'Nomad Grove Café (changes requested)' }, status: 'rejected', review_notes: 'Please shorten the description and add a promo code.' },
  { ...allListings[2], id: '10000000-0000-4000-8000-000000000013', draft: { ...allListings[2].draft, title: 'Nomad Grove Café (live, update in review)' }, status: 'pending' },
  { ...allListings[1], id: '10000000-0000-4000-8000-000000000014', draft: { ...allListings[1].draft, title: 'Summit Remote Hub (new, in review)' }, status: 'pending' },
  { ...allListings[1], id: '10000000-0000-4000-8000-000000000015', draft: { ...allListings[1].draft, title: 'Summit Remote Hub (new draft)' }, status: 'draft' },
  { ...allListings[0], id: '10000000-0000-4000-8000-000000000016', draft: { ...allListings[0].draft, title: 'Harbor Coliving Lisboa (live)' } },
]

const awards = [
  {
    id: '90000000-0000-4000-8000-000000000001',
    listing_id: allListings[0].legacy_id,
    listing_title: allListings[0].draft.title,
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
    Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', iat: now, exp: now + 7200 })).toString('base64url'),
    Buffer.from('local-fixture-signature').toString('base64url'),
  ].join('.')
}

const sponsorshipActive = [
  {
    listing_id: allListings[0].id,
    user_id: OWNER,
    stripe_customer_id: 'cus_fixture',
    stripe_subscription_id: 'sub_fixture_active',
    status: 'active',
    current_period_end: '2027-06-01T00:00:00Z',
    plan: 'monthly',
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-01T10:00:00Z',
  },
]

let fixtureListings = allListings
let fixturePosts = allPosts
let fixtureSponsorships = []
let autoClaimLinked = false

function applyFixture(mode) {
  if (mode === 'auto-claim') {
    fixtureListings = [autoClaimListing]
    fixturePosts = []
    autoClaimLinked = true
  } else if (mode === 'statuses') {
    fixtureListings = statusListings
    fixturePosts = []
    autoClaimLinked = true
  } else if (mode === 'single') {
    fixtureListings = [allListings[0]]
    fixturePosts = allPosts.filter((post) => post.status !== 'pending')
  } else if (mode === 'hidden') {
    fixtureListings = [{ ...allListings[0], owner_hidden: true }]
    fixturePosts = allPosts.filter((post) => post.status !== 'pending')
    fixtureSponsorships = sponsorshipActive
    autoClaimLinked = true
  } else if (mode === 'confirm') {
    fixtureListings = [
      {
        ...allListings[0],
        last_confirmed_at: null,
        updated_at: '2024-06-01T10:00:00Z',
        created_at: '2023-01-01T10:00:00Z',
      },
    ]
    fixturePosts = []
    autoClaimLinked = true
  } else if (mode === 'confirmed') {
    fixtureListings = [
      {
        ...allListings[0],
        last_confirmed_at: '2026-12-17T12:00:00Z',
        updated_at: '2024-06-01T10:00:00Z',
        created_at: '2023-01-01T10:00:00Z',
      },
      {
        ...allListings[2],
        status: 'approved',
        published: allListings[2].published,
        // Claimed legacy, never confirmed, never edited after claim → freshness null.
        version: 1,
        last_confirmed_at: null,
        updated_at: '2024-01-15T10:00:00Z',
        created_at: '2023-06-01T10:00:00Z',
      },
    ]
    fixturePosts = []
    autoClaimLinked = true
  } else if (mode === 'empty') {
    fixtureListings = []
    fixturePosts = []
    autoClaimLinked = false
  } else {
    fixtureListings = allListings.map((row) => ({ ...row, owner_hidden: false }))
    fixturePosts = allPosts
  }
}

applyFixture('multi')

let mockIsAdmin = false

function setAdminRole(admin) {
  mockIsAdmin = admin
}

function setSponsorshipFixture(mode) {
  fixtureSponsorships = mode === 'active' ? sponsorshipActive : []
}

function filterRows(rows, search) {
  for (const [key, op] of search) {
    if (key === 'order') continue
    if (key === 'select') continue
    const m = op.match(/^eq\.(.+)$/)
    if (m) return rows.filter((row) => String(row[key]) === m[1])
  }
  return rows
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
        const { email } = await bodyJson(req)
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? ''))) {
          res.statusCode = 400
          res.end(JSON.stringify({ code: 400, error_code: 'validation_failed', msg: 'Unable to validate email address: invalid format' }))
          return
        }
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
      if (url.pathname === '/rest/v1/directory_managed_listings') {
        const rows = filterRows(fixtureListings, url.searchParams)
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_posts') {
        const rows = filterRows(fixturePosts, url.searchParams)
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_is_admin') {
        res.end(mockIsAdmin ? 'true' : 'false')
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
      if (url.pathname === '/rest/v1/directory_sponsorships') {
        const rows = filterRows(fixtureSponsorships, url.searchParams)
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/directory_owner_notifications') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/directory_review_orders') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_confirm_listing') {
        const args = await bodyJson(req)
        const now = '2026-12-17T12:00:00.000Z'
        const id = String(args.p_id || '')
        fixtureListings = fixtureListings.map((row) =>
          row.id === id ? { ...row, last_confirmed_at: now } : row,
        )
        res.end(JSON.stringify(now))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_admin_listing_freshness') {
        const args = await bodyJson(req)
        const exclude = args.p_exclude_coworking_coliving !== false
        const managed = fixtureListings
          .filter((row) => row.published != null)
          .map((row) => {
            const category = row.published?.category || row.draft?.category || ''
            const draftDiffers =
              JSON.stringify(row.draft ?? null) !== JSON.stringify(row.published ?? null)
            const freshness =
              row.last_confirmed_at ||
              (row.legacy_id ? (draftDiffers ? row.updated_at : null) : row.updated_at || row.created_at)
            return {
              row_key: `managed:${row.id}`,
              source: 'managed',
              managed_id: row.id,
              legacy_id: row.legacy_id,
              title: row.published?.title || row.draft?.title || row.id,
              category,
              contact_email: 'owner@example.com',
              claimed: true,
              status: row.status,
              version: row.version || 1,
              last_confirmed_at: row.last_confirmed_at || null,
              updated_at: row.updated_at || null,
              created_at: row.created_at || null,
              freshness_at: freshness,
            }
          })
        const unclaimed = [
          {
            row_key: 'legacy:655f34669bac86d0f943d900',
            source: 'legacy_unclaimed',
            managed_id: null,
            legacy_id: '655f34669bac86d0f943d900',
            title: 'Atlas Remote Café',
            category: 'Café',
            contact_email: 'atlas@example.com',
            claimed: false,
            status: 'unclaimed',
            version: 0,
            last_confirmed_at: null,
            updated_at: null,
            created_at: null,
            freshness_at: null,
          },
          {
            row_key: 'legacy:655f34669bac86d0f943d901',
            source: 'legacy_unclaimed',
            managed_id: null,
            legacy_id: '655f34669bac86d0f943d901',
            title: 'Old Town Coworking',
            category: 'Coworking',
            contact_email: 'cowork@example.com',
            claimed: false,
            status: 'unclaimed',
            version: 0,
            last_confirmed_at: null,
            updated_at: null,
            created_at: null,
            freshness_at: null,
          },
        ]
        const rows = [...managed, ...unclaimed].filter((row) => {
          if (!exclude) return true
          const cat = String(row.category || '').toLowerCase()
          return cat !== 'coworking' && cat !== 'coliving'
        })
        res.end(JSON.stringify(rows))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_public_listings') {
        res.end(JSON.stringify(captureSet === 'owner-edits' ? ownerEditRows : []))
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_award_vote_spike_flags') {
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_auto_claim_listings') {
        if (phase === 'after' && !autoClaimLinked) {
          applyFixture('auto-claim')
          res.end(
            JSON.stringify([
              {
                listing_id: autoClaimListing.id,
                title: autoClaimListing.draft.title,
              },
            ]),
          )
          return
        }
        res.end('[]')
        return
      }
      if (url.pathname === '/rest/v1/rpc/directory_claim_listing') {
        res.statusCode = 400
        res.end(JSON.stringify({ message: 'Manual claim fixture only' }))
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

async function waitForServer(url, attempts = 90) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Dev server did not start: ${url}`)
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
  if (callback.status() !== 302) throw new Error(`Callback failed: ${callback.status()}`)
}

async function capture(page, name, route, width, height, hooks = {}) {
  applyFixture(hooks.fixture ?? 'multi')
  setAdminRole(hooks.admin ?? false)
  setSponsorshipFixture(hooks.sponsorship ?? 'inactive')
  await page.setViewportSize({ width, height })
  const response = await page.goto(`${base}${route}`, { waitUntil: 'networkidle' })
  if (!response || response.status() >= 400) throw new Error(`${route} returned ${response?.status()}`)
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
  await page.evaluate(() => document.fonts.ready)
  if (captureSet === 'auto-claim' && phase === 'after') {
    const text = await page.locator('body').textContent()
    if (!text.includes('We found your listing')) throw new Error('Expected auto-claim notice on /console/')
  }
  if (hooks.openMore) {
    await page.locator('.listing-card .console-more-trigger').first().click()
    await page.waitForSelector('.listing-card .console-more-menu:not([hidden])')
  }
  if (hooks.openHideDialog) {
    await page.locator('.listing-card .console-more-trigger').first().click()
    await page.waitForSelector('.listing-card .console-more-menu:not([hidden])')
    await page.locator('[data-hide-listing]').first().click()
    await page.waitForSelector('#visibility-listing-dialog:not([hidden])')
  }
  const out = path.join(outDir, `${phase}-${name}-${width}.png`)
  await page.screenshot({ path: out, fullPage: true })
  return out
}

const routes = [
  ['listings', '/console/'],
  ['updates', '/console/updates/'],
  ['badges', '/console/badges/'],
  ['review', '/console/admin/directory/'],
  ['award-review', '/console/admin/awards/'],
  ['form', '/console/directory-submission/?new=1'],
]

let dev
let mock
let savedCss
let savedIndex
let savedAdminDirectory
let savedLayout
let savedDevVars = false
const files = []

try {
  await mkdir(outDir, { recursive: true })
  const { execFileSync } = await import('node:child_process')
  if (phase === 'before' && consoleUiSets.has(captureSet)) {
    savedIndex = await readFile(indexPath, 'utf8')
    await writeFile(indexPath, execFileSync('git', ['show', 'origin/main:src/pages/console/index.astro'], { cwd: root, encoding: 'utf8' }))
    if (captureSet === 'confirm-listing') {
      savedAdminDirectory = await readFile(adminDirectoryPath, 'utf8')
      await writeFile(
        adminDirectoryPath,
        execFileSync('git', ['show', 'origin/main:src/pages/console/admin/directory.astro'], { cwd: root, encoding: 'utf8' }),
      )
    }
    if (captureSet === 'pr-54') {
      savedLayout = await readFile(layoutPath, 'utf8')
      await writeFile(
        layoutPath,
        execFileSync('git', ['show', 'origin/main:src/layouts/console/ConsoleLayout.astro'], { cwd: root, encoding: 'utf8' }),
      )
    }
  }
  if (phase === 'before' && captureSet === 'full') {
    savedCss = await readFile(consoleCss, 'utf8')
    await writeFile(consoleCss, execFileSync('git', ['show', 'origin/main:src/styles/console.css'], { cwd: root, encoding: 'utf8' }))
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

  dev = spawn('bun', ['run', 'dev', '--port', '3000', '--host', '127.0.0.1'], {
    cwd: root,
    env: { ...process.env, PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  dev.stdout?.on('data', (d) => (log += d))
  dev.stderr?.on('data', (d) => (log += d))

  await waitForServer(`${base}/nomad-directory-edit/`)

  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const context = await browser.newContext()
  const page = await context.newPage()

  await login(context)

  if (touchup && phase === 'after') {
    for (const [name, fixture] of [
      ['listings-multi', 'multi'],
      ['listings-single', 'single'],
      ['listings-empty', 'empty'],
    ]) {
      files.push(await capture(page, name, '/console/', 1280, 1000, { fixture, admin: false }))
      files.push(await capture(page, `${name}-mobile`, '/console/', 390, 1200, { fixture, admin: false }))
    }
    files.push(await capture(page, 'listings-more-open', '/console/', 1280, 1000, { fixture: 'multi', openMore: true, admin: true }))
    files.push(await capture(page, 'listings-more-open-mobile', '/console/', 390, 1200, { fixture: 'multi', openMore: true, admin: true }))
  } else if (captureSet === 'auto-claim') {
    applyFixture('empty')
    files.push(await capture(page, 'desktop', '/console/', 1280, 900, { fixture: 'empty' }))
    files.push(await capture(page, 'mobile', '/console/', 390, 1200, { fixture: 'empty' }))
  } else if (captureSet === 'listing-cards' || captureSet === 'pr-54') {
    if (captureSet === 'pr-54') {
      for (const [role, admin] of [
        ['owner', false],
        ['admin', true],
      ]) {
        files.push(await capture(page, `sidebar-${role}`, '/console/', 1280, 1000, { admin, fixture: 'multi' }))
        files.push(await capture(page, `sidebar-${role}-mobile`, '/console/', 390, 1200, { admin, fixture: 'multi' }))
      }
      if (phase === 'after') {
        for (const [name, route] of [
          ['boost', '/console/boost/'],
          ['partnerships', '/console/partnerships/'],
        ]) {
          files.push(await capture(page, name, route, 1280, 1000))
          files.push(await capture(page, `${name}-mobile`, route, 390, 1200))
        }
      }
    }
    for (const [name, fixture] of [
      ['listings-multi', 'multi'],
      ['listings-single', 'single'],
    ]) {
      files.push(await capture(page, name, '/console/', 1280, 1000, { fixture, admin: false }))
      files.push(await capture(page, `${name}-mobile`, '/console/', 390, 1200, { fixture, admin: false }))
    }
    if (phase === 'after') {
      files.push(await capture(page, 'listings-more-open', '/console/', 1280, 1000, { fixture: 'multi', openMore: true, admin: false }))
      files.push(await capture(page, 'listings-more-open-mobile', '/console/', 390, 1200, { fixture: 'multi', openMore: true, admin: false }))
    }
  } else if (captureSet === 'owner-edits') {
    for (const [width, height, suffix] of [[1280, 900, ''], [390, 1100, '-mobile']]) {
      const anon = await browser.newContext({ viewport: { width, height } })
      const anonPage = await anon.newPage()
      await anonPage.goto(base + '/', { waitUntil: 'load', timeout: 120000 }); await anonPage.waitForTimeout(2500)
      await anonPage.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      const homeCard = anonPage.locator('a[href*="listing-6b098148150e7b2f4c791752"]').first()
      await homeCard.scrollIntoViewIfNeeded()
      const homeOut = path.join(outDir, phase + '-home-directory' + suffix + '-' + width + '.png')
      await anonPage.screenshot({ path: homeOut })
      files.push(homeOut)
      await anonPage.goto(base + '/nomad-directory-edit/', { waitUntil: 'networkidle' })
      await anonPage.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await anonPage.fill('#listing-search', 'ViraSIM')
      await anonPage.waitForSelector('#listing-results article')
      await anonPage.locator('#listing-results').scrollIntoViewIfNeeded()
      const prevOut = path.join(outDir, phase + '-see-how-it-looks' + suffix + '-' + width + '.png')
      await anonPage.screenshot({ path: prevOut })
      files.push(prevOut)
      await anon.close()
    }
  } else if (captureSet === 'copy') {
    for (const [width, height, suffix] of [[1280, 900, ''], [390, 1300, '-mobile']]) {
      files.push(await capture(page, 'add-listing' + suffix, '/console/directory-submission/?new=1', width, height, { fixture: 'multi' }))
      const anon = await browser.newContext({ viewport: { width, height } })
      const anonPage = await anon.newPage()
      await anonPage.goto(base + '/nomad-directory-edit/', { waitUntil: 'networkidle' })
      await anonPage.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
      await anonPage.evaluate(() => { document.querySelector('form[method=POST]').noValidate = true })
      await anonPage.fill('#email', 'not-an-email@@example')
      await anonPage.click('form[method=POST] button[type=submit]')
      await anonPage.waitForSelector('[role=alert]')
      const out = path.join(outDir, phase + '-login-invalid-email' + suffix + '-' + width + '.png')
      await anonPage.screenshot({ path: out })
      files.push(out)
      await anon.close()
    }
  } else if (captureSet === 'status-labels') {
    for (const [width, suffix] of [[1280, ''], [390, '-mobile']]) {
      files.push(await capture(page, 'listings' + suffix, '/console/', width, width > 800 ? 1500 : 2600, { fixture: 'statuses' }))
      files.push(await capture(page, 'edit-draft-on-live' + suffix, '/console/directory-submission/?id=' + statusListings[0].id, width, width > 800 ? 1100 : 1900, { fixture: 'statuses' }))
      files.push(await capture(page, 'edit-changes-requested' + suffix, '/console/directory-submission/?id=' + statusListings[1].id, width, width > 800 ? 1100 : 1900, { fixture: 'statuses' }))
    }
  } else if (captureSet === 'review-queue') {
    files.push(await capture(page, 'review-queue', '/console/admin/directory/', 1280, 1000, { admin: true }))
    files.push(await capture(page, 'review-queue-mobile', '/console/admin/directory/', 390, 1400, { admin: true }))
  } else if (captureSet === 'pr-sponsorship') {
    for (const state of ['inactive', 'active']) {
      for (const [width, mobile] of [
        [1280, false],
        [390, true],
      ]) {
        const name = mobile ? `boost-${state}-mobile` : `boost-${state}`
        files.push(
          await capture(page, name, '/console/boost/', width, mobile ? 1400 : 1100, {
            fixture: 'single',
            sponsorship: state,
          }),
        )
      }
    }
  } else if (captureSet === 'hide-listing') {
    for (const [width, mobile] of [
      [1280, false],
      [390, true],
    ]) {
      const suffix = mobile ? '-mobile' : ''
      files.push(
        await capture(page, `more-menu${suffix}`, '/console/', width, mobile ? 1400 : 1100, {
          fixture: 'single',
          openMore: true,
          admin: false,
        }),
      )
      files.push(
        await capture(page, `hide-dialog${suffix}`, '/console/', width, mobile ? 1400 : 1100, {
          fixture: 'single',
          sponsorship: 'active',
          openHideDialog: true,
          admin: false,
        }),
      )
      files.push(
        await capture(page, `hidden-state${suffix}`, '/console/', width, mobile ? 1400 : 1100, {
          fixture: 'hidden',
          sponsorship: 'active',
          admin: false,
        }),
      )
    }
  } else if (captureSet === 'confirm-listing') {
    for (const [width, mobile] of [
      [1280, false],
      [390, true],
    ]) {
      const suffix = mobile ? '-mobile' : ''
      const height = mobile ? 1400 : 1100
      if (phase === 'before') {
        files.push(
          await capture(page, `owner-card${suffix}`, '/console/', width, height, {
            fixture: 'confirm',
            admin: false,
          }),
        )
        files.push(
          await capture(page, `admin-directory${suffix}`, '/console/admin/directory/', width, height, {
            fixture: 'confirmed',
            admin: true,
          }),
        )
      } else {
        files.push(
          await capture(page, `confirm-button${suffix}`, `/console/?confirm=${allListings[0].id}`, width, height, {
            fixture: 'confirm',
            admin: false,
          }),
        )
        // Click confirm for real: assert no alert dialog and thanks notice is visible.
        applyFixture('confirm')
        setAdminRole(false)
        setSponsorshipFixture('inactive')
        await page.setViewportSize({ width, height })
        page.once('dialog', (dialog) => {
          throw new Error(`Unexpected confirm dialog: ${dialog.message()}`)
        })
        const clickResponse = await page.goto(`${base}/console/?confirm=${allListings[0].id}`, {
          waitUntil: 'networkidle',
        })
        if (!clickResponse || clickResponse.status() >= 400) {
          throw new Error(`/console/ confirm click setup returned ${clickResponse?.status()}`)
        }
        await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' })
        await page.locator('[data-confirm-listing]').first().click()
        await page.waitForSelector('[data-confirm-flash]', { timeout: 5000 })
        const flashText = await page.locator('[data-confirm-flash]').first().textContent()
        if (!/still accurate/i.test(flashText || '')) {
          throw new Error(`Expected thanks notice after confirm, got: ${flashText}`)
        }
        const confirmedLabel = await page.locator('[data-listing-confirmed-on]').first().textContent()
        if (!/Confirmed on/i.test(confirmedLabel || '')) {
          throw new Error(`Expected Confirmed on label, got: ${confirmedLabel}`)
        }
        const confirmedOut = path.join(outDir, `${phase}-confirmed-state${suffix}-${width}.png`)
        await page.screenshot({ path: confirmedOut, fullPage: true })
        files.push(confirmedOut)
        files.push(
          await capture(
            page,
            `admin-stale${suffix}`,
            '/console/admin/directory/?stale_before=2025-01-01',
            width,
            height + 400,
            {
              fixture: 'confirmed',
              admin: true,
            },
          ),
        )
      }
    }
  } else {
    for (const [name, route] of routes) {
      files.push(await capture(page, name, route, 1280, 1000))
      files.push(await capture(page, `${name}-mobile`, route, 390, 1200))
    }
  }

  await browser.close()
} finally {
  if (dev && !dev.killed) dev.kill('SIGTERM')
  if (mock) await new Promise((r) => mock.close(r))
  if (savedIndex) await writeFile(indexPath, savedIndex)
  if (savedAdminDirectory) await writeFile(adminDirectoryPath, savedAdminDirectory)
  if (savedLayout) await writeFile(layoutPath, savedLayout)
  if (phase === 'before' && savedCss) await writeFile(consoleCss, savedCss)
  if (savedDevVars) await copyFile(`${devVars}.capture-bak`, devVars).then(() => unlink(`${devVars}.capture-bak`))
  else {
    try {
      await unlink(devVars)
    } catch {}
  }
}

console.log(JSON.stringify({ phase, outDir, files }))