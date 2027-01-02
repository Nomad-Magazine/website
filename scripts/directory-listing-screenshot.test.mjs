import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  isAcceptedListingScreenshotUrl,
  isUnchangedListingScreenshot,
  isWebpScreenshotBytes,
  sniffListingScreenshotKind,
  LISTING_SCREENSHOT_ACCEPT,
  LISTING_SCREENSHOT_HINT,
  LISTING_SCREENSHOT_HEIGHT,
  LISTING_SCREENSHOT_UPLOAD_MAX_BYTES,
  LISTING_SCREENSHOT_WIDTH,
} from '../src/utils/directory-listing-screenshot.ts'
import { resolveListingCardScreenshot, getListingScreenshot } from '../src/utils/directory-screenshots.ts'
import { buildSpotlightListings } from '../src/utils/directory-spotlight.ts'

const root = join(import.meta.dir, '..')
const WITH_SHOT_ID = '67e582db1f229a9d1645ba45'
const MISSING_SHOT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('directory listing screenshot URL rules', () => {
  test('new screenshots must be storage:// WebP uploads; empty is allowed', () => {
    const path = 'storage://48935cbf-9a1b-47f5-89ec-e9ed8a126642/shot.webp'
    expect(isAcceptedListingScreenshotUrl('')).toBe(true)
    expect(isAcceptedListingScreenshotUrl(path)).toBe(true)
    expect(isAcceptedListingScreenshotUrl('/images/directory-shots/abc.webp')).toBe(false)
    expect(isAcceptedListingScreenshotUrl('https://cdn.example.com/a/shot.webp')).toBe(false)
    expect(isAcceptedListingScreenshotUrl('https://cdn.example.com/a/shot.png')).toBe(false)
    expect(isAcceptedListingScreenshotUrl('storage://owner/shot.png')).toBe(false)
  })

  test('public directory records only expose storage:// owner screenshots', () => {
    const directory = readFileSync(join(root, 'src/utils/directory.ts'), 'utf8')
    expect(directory).toContain("String(payload.screenshot || '').trim().startsWith('storage://')")
    const boost = readFileSync(join(root, 'src/pages/console/boost.astro'), 'utf8')
    expect(boost).toContain("ownerScreenshotRaw.startsWith('storage://')")
  })

  test('unchanged existing screenshots bypass format checks', () => {
    const legacy = 'https://cdn.example.com/legacy.png'
    expect(isUnchangedListingScreenshot(legacy, { draft: legacy, published: legacy })).toBe(true)
    expect(isUnchangedListingScreenshot('https://cdn.example.com/new.png', { draft: legacy })).toBe(false)
  })

  test('accept list and hint match the optional upload copy', () => {
    expect(LISTING_SCREENSHOT_ACCEPT).toContain('image/png')
    expect(LISTING_SCREENSHOT_ACCEPT).toContain('image/jpeg')
    expect(LISTING_SCREENSHOT_ACCEPT).toContain('image/webp')
    expect(LISTING_SCREENSHOT_ACCEPT).not.toContain('svg')
    expect(LISTING_SCREENSHOT_HINT).toMatch(/16:10/)
    expect(LISTING_SCREENSHOT_HINT).toMatch(/automatically/i)
    expect(LISTING_SCREENSHOT_HINT).toMatch(/2 MB/)
    expect(LISTING_SCREENSHOT_WIDTH).toBe(800)
    expect(LISTING_SCREENSHOT_HEIGHT).toBe(500)
  })
})

describe('directory listing screenshot sniffing', () => {
  test('sniffs PNG/JPEG/WebP and rejects SVG', async () => {
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 120, b: 200 } },
    })
      .png()
      .toBuffer()
    const jpg = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 80, b: 20 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer()
    const webp = await sharp(png).webp({ quality: 90 }).toBuffer()

    expect(sniffListingScreenshotKind(new Uint8Array(png))).toBe('png')
    expect(sniffListingScreenshotKind(new Uint8Array(jpg))).toBe('jpeg')
    expect(sniffListingScreenshotKind(new Uint8Array(webp))).toBe('webp')
    expect(sniffListingScreenshotKind(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull()
    expect(isWebpScreenshotBytes(new Uint8Array(webp))).toBe(true)
    expect(webp.byteLength).toBeLessThan(LISTING_SCREENSHOT_UPLOAD_MAX_BYTES)
  })
})

describe('screenshot display precedence', () => {
  test('resolveListingCardScreenshot prefers owner upload over auto capture', () => {
    const auto = getListingScreenshot(WITH_SHOT_ID)
    expect(auto).toBeTruthy()
    const owner = 'https://cdn.example.com/custom-shot.webp'
    expect(resolveListingCardScreenshot(WITH_SHOT_ID, owner)).toBe(owner)
    expect(resolveListingCardScreenshot(WITH_SHOT_ID, '')).toBe(auto)
    expect(resolveListingCardScreenshot(MISSING_SHOT_ID, '')).toBeNull()
    expect(resolveListingCardScreenshot(MISSING_SHOT_ID, owner)).toBe(owner)
  })

  test('buildSpotlightListings keeps organic listings with only an owner screenshot', () => {
    const listings = buildSpotlightListings(
      [
        {
          id: MISSING_SHOT_ID,
          title: 'Owner Shot Co',
          category: 'App',
          description: 'Has an owner-uploaded website screenshot only.',
          offer: '',
          website: 'https://example.com/',
          image: '/images/directory-logos/x.webp',
          screenshot: 'https://cdn.example.com/owner-shot.webp',
          location: '',
          country: '',
        },
      ],
      new Map(),
    )
    expect(listings).toHaveLength(1)
    expect(listings[0].screenshot).toBe('https://cdn.example.com/owner-shot.webp')
  })

  test('buildSpotlightListings still drops organic listings with neither shot', () => {
    const listings = buildSpotlightListings(
      [
        {
          id: MISSING_SHOT_ID,
          title: 'No Shot Co',
          category: 'App',
          description: 'Missing both owner and auto screenshot.',
          offer: '',
          website: 'https://example.com/',
          image: '/images/directory-logos/x.webp',
          location: '',
          country: '',
        },
      ],
      new Map(),
    )
    expect(listings).toHaveLength(0)
  })
})

describe('forms, console tip, and admin review wire screenshot', () => {
  test('add + edit forms include optional screenshot field and converter', () => {
    const add = readFileSync(join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    const edit = readFileSync(join(root, 'src/pages/console/directory-submission.astro'), 'utf8')
    expect(add).toContain('Website screenshot (optional)')
    expect(add).toContain("we'll capture one automatically")
    expect(add).toContain('convertListingScreenshotToWebpFile')
    expect(add).toContain("body.set('screenshot'")
    expect(edit).toContain('Website screenshot (optional)')
    expect(edit).toContain('LISTING_SCREENSHOT_HINT')
    expect(edit).toContain('uploadListingScreenshot')
    expect(edit).toContain('convertListingScreenshotToWebpFile')
    expect(edit).toContain('screenshot-remove')
  })

  test('console Promote tip replaces the hard requirement copy', () => {
    const boost = readFileSync(join(root, 'src/pages/console/boost.astro'), 'utf8')
    expect(boost).not.toContain('A website screenshot is still needed before this listing can appear in Spotlight.')
    expect(boost).toContain('Tip:')
    expect(boost).toContain('add a website screenshot')
    expect(boost).toContain('otherwise we show your logo')
    // Visible tip copy must not say “boost”.
    expect(boost).toContain(
      'Tip: <a href={editHref} class="link">add a website screenshot</a> so your Spotlight card shows your site (otherwise we show your logo).',
    )
    expect(boost).toContain('resolveListingCardScreenshot')
  })

  test('admin review queue previews screenshot like logo', () => {
    const admin = readFileSync(join(root, 'src/pages/console/admin/directory.astro'), 'utf8')
    expect(admin).toContain("screenshot: 'Website screenshot'")
    expect(admin).toContain("key === 'screenshot'")
    expect(admin).toContain('Submitted website screenshot')
  })
})
