import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import {
  isAcceptedListingLogoUrl,
  isUnchangedListingLogo,
  isWebpLogoBytes,
  listingLogoValidationError,
  shouldAcceptListingLogoUrl,
  LISTING_LOGO_ACCEPT,
  LISTING_LOGO_HINT,
  LISTING_LOGO_UPLOAD_MAX_BYTES,
} from '../src/utils/directory-listing-logo.ts'

describe('directory listing logo URL rules', () => {
  test('accepts slug-named storage WebP paths that the old hex-only regex rejected', () => {
    const cruise = 'storage://48935cbf-9a1b-47f5-89ec-e9ed8a126642/nomad-cruise.webp'
    const magazine = 'storage://48935cbf-9a1b-47f5-89ec-e9ed8a126642/d0d1a392-93b6-4574-86fb-5f3a4da9ec19.webp'
    expect(isAcceptedListingLogoUrl(cruise)).toBe(true)
    expect(isAcceptedListingLogoUrl(magazine)).toBe(true)
    expect(isAcceptedListingLogoUrl('/images/directory-logos/6b0e305432113699c52845b9.webp')).toBe(true)
    expect(isAcceptedListingLogoUrl('https://cdn.example.com/logos/brand.png')).toBe(true)
    expect(isAcceptedListingLogoUrl('https://cdn.example.com/logos/brand.jpg')).toBe(true)
    expect(isAcceptedListingLogoUrl('storage://owner/logo.png')).toBe(false)
    expect(isAcceptedListingLogoUrl('javascript:alert(1)')).toBe(false)
  })

  test('unchanged existing logos are accepted even when the URL would otherwise fail format checks', () => {
    const legacy = 'storage://owner/legacy-name.webp'
    // Simulate a path that is already stored on the listing.
    expect(
      shouldAcceptListingLogoUrl(legacy, {
        draft: legacy,
        published: legacy,
      }),
    ).toBe(true)
    expect(isUnchangedListingLogo(legacy, { draft: legacy, published: '' })).toBe(true)
    expect(listingLogoValidationError(legacy, { draft: legacy })).toBeNull()
    expect(listingLogoValidationError('https://evil.example/x.gif')).toMatch(/PNG, JPG or WebP/i)
  })

  test('owner edit copy accepts PNG/JPG/WebP and points at conversion', () => {
    expect(LISTING_LOGO_ACCEPT).toContain('image/png')
    expect(LISTING_LOGO_ACCEPT).toContain('image/jpeg')
    expect(LISTING_LOGO_ACCEPT).toContain('image/webp')
    expect(LISTING_LOGO_HINT).toMatch(/PNG, JPG or WebP/i)
    expect(LISTING_LOGO_HINT.toLowerCase()).toContain('existing logo')
  })
})

describe('directory listing logo conversion', () => {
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
    expect(isWebpLogoBytes(new Uint8Array(png))).toBe(false)
  })
})

describe('owner edit + add listing surfaces', () => {
  test('console edit page accepts convertible formats and converts before upload', async () => {
    const source = await Bun.file(new URL('../src/pages/console/directory-submission.astro', import.meta.url)).text()
    expect(source).toContain('LISTING_LOGO_ACCEPT')
    expect(source).toContain('LISTING_LOGO_HINT')
    expect(source).toContain('fileToWebp')
    expect(source).not.toMatch(/accept="image\/webp"/)
    expect(source).toMatch(/PNG, JPG or WebP|LISTING_LOGO_HINT/)
  })

  test('public add listing already converts PNG/JPG to WebP before submit', async () => {
    const source = await Bun.file(new URL('../src/pages/nomad-directory-add.astro', import.meta.url)).text()
    expect(source).toContain('accept="image/png,image/jpeg,image/webp"')
    expect(source).toContain('convertLogo')
    expect(source).toContain('canvas.toDataURL(')
    expect(source).toMatch(/PNG, JPG or WebP/)
  })

  test('uploadListingLogo requires WebP bytes after client conversion', async () => {
    const source = await Bun.file(new URL('../src/utils/directory-workspace.ts', import.meta.url)).text()
    expect(source).toContain('isWebpLogoBytes')
    expect(source).toContain('Use a PNG, JPG or WebP image.')
    expect(source).not.toContain('Upload a WebP logo.')
  })
})
