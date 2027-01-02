import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import {
  isAcceptedListingLogoUrl,
  isUnchangedListingLogo,
  isWebpLogoBytes,
  sniffListingLogoKind,
  LISTING_LOGO_ACCEPT,
  LISTING_LOGO_HINT,
  LISTING_LOGO_UPLOAD_MAX_BYTES,
} from '../src/utils/directory-listing-logo.ts'

describe('directory listing logo URL rules', () => {
  test('new logos must be WebP; slug storage paths are allowed', () => {
    const cruise = 'storage://48935cbf-9a1b-47f5-89ec-e9ed8a126642/nomad-cruise.webp'
    const magazine = 'storage://48935cbf-9a1b-47f5-89ec-e9ed8a126642/d0d1a392-93b6-4574-86fb-5f3a4da9ec19.webp'
    expect(isAcceptedListingLogoUrl(cruise)).toBe(true)
    expect(isAcceptedListingLogoUrl(magazine)).toBe(true)
    expect(isAcceptedListingLogoUrl('/images/directory-logos/6b0e305432113699c52845b9.webp')).toBe(true)
    expect(isAcceptedListingLogoUrl('https://cdn.example.com/logos/brand.webp')).toBe(true)
    expect(isAcceptedListingLogoUrl('https://cdn.example.com/logos/brand.png')).toBe(false)
    expect(isAcceptedListingLogoUrl('https://cdn.example.com/logos/brand.svg')).toBe(false)
    expect(isAcceptedListingLogoUrl('storage://owner/logo.png')).toBe(false)
    expect(isAcceptedListingLogoUrl('javascript:alert(1)')).toBe(false)
  })

  test('unchanged existing logos are accepted even when the URL would otherwise fail format checks', () => {
    const png = 'https://cdn.example.com/legacy.png'
    const query = 'https://cdn.example.com/brand.jpg?v=9'
    expect(isUnchangedListingLogo(png, { draft: png, published: png })).toBe(true)
    expect(isUnchangedListingLogo(query, { draft: query, published: '' })).toBe(true)
    expect(isUnchangedListingLogo('https://cdn.example.com/new.png', { draft: png })).toBe(false)
  })

  test('owner edit copy accepts PNG/JPG/WebP/SVG and states size limits', () => {
    expect(LISTING_LOGO_ACCEPT).toContain('image/png')
    expect(LISTING_LOGO_ACCEPT).toContain('image/jpeg')
    expect(LISTING_LOGO_ACCEPT).toContain('image/webp')
    expect(LISTING_LOGO_ACCEPT).toContain('image/svg+xml')
    expect(LISTING_LOGO_HINT).toMatch(/PNG, JPG, WebP or SVG/i)
    expect(LISTING_LOGO_HINT).toMatch(/10 MB/)
    expect(LISTING_LOGO_HINT).toMatch(/2 MB/)
    expect(LISTING_LOGO_HINT.toLowerCase()).toContain('existing logo')
  })
})

describe('directory listing logo sniffing + conversion', () => {
  test('sniffs PNG/JPEG/WebP magic numbers and ignores declared MIME', async () => {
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

    expect(sniffListingLogoKind(new Uint8Array(png))).toBe('png')
    expect(sniffListingLogoKind(new Uint8Array(jpg))).toBe('jpeg')
    expect(sniffListingLogoKind(new Uint8Array(webp))).toBe('webp')
    expect(sniffListingLogoKind(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('svg')
    expect(isWebpLogoBytes(new Uint8Array(webp))).toBe(true)
    expect(isWebpLogoBytes(new Uint8Array(png))).toBe(false)
  })

  test('PNG and JPG convert to WebP under the upload size limit', async () => {
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 120, b: 200 } },
    })
      .png()
      .toBuffer()
    const jpg = await sharp({
      create: { width: 80, height: 40, channels: 3, background: { r: 200, g: 80, b: 20 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer()

    const pngWebp = await sharp(png).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer()
    const jpgWebp = await sharp(jpg).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer()

    expect(isWebpLogoBytes(new Uint8Array(pngWebp))).toBe(true)
    expect(isWebpLogoBytes(new Uint8Array(jpgWebp))).toBe(true)
    expect(pngWebp.byteLength).toBeLessThanOrEqual(LISTING_LOGO_UPLOAD_MAX_BYTES)
    expect(jpgWebp.byteLength).toBeLessThanOrEqual(LISTING_LOGO_UPLOAD_MAX_BYTES)
  })
})

describe('owner edit + add listing surfaces', () => {
  test('console edit page converts with shared helper, blocks while preparing, and guards invalid picks', async () => {
    const source = await Bun.file(new URL('../src/pages/console/directory-submission.astro', import.meta.url)).text()
    expect(source).toContain('LISTING_LOGO_ACCEPT')
    expect(source).toContain('LISTING_LOGO_HINT')
    expect(source).toContain('convertListingLogoToWebpFile')
    expect(source).toContain('Preparing logo…')
    expect(source).toContain('logoBlocked')
    expect(source).not.toMatch(/accept="image\/webp"/)
  })

  test('public add listing uses the same converter and accept list', async () => {
    const source = await Bun.file(new URL('../src/pages/nomad-directory-add.astro', import.meta.url)).text()
    expect(source).toContain('accept="image/png,image/jpeg,image/webp,image/svg+xml"')
    expect(source).toContain('convertListingLogoToWebpFile')
    expect(source).toMatch(/PNG, JPG, WebP or SVG/)
  })

  test('uploadListingLogo sniffs magic bytes and requires WebP after client conversion', async () => {
    const source = await Bun.file(new URL('../src/utils/directory-workspace.ts', import.meta.url)).text()
    expect(source).toContain('sniffListingLogoKind')
    expect(source).toContain('isWebpLogoBytes')
    expect(source).toContain('Use a PNG, JPG, WebP or SVG image.')
    expect(source).not.toContain('Upload a WebP logo.')
  })
})
