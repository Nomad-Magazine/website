import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertPublicHttpUrl,
  fetchLogoBytesFromUrl,
  isBlockedHostname,
  isBlockedIpAddress,
  LogoFromUrlError,
  LOGO_FROM_URL_MAX_BYTES,
} from '../src/utils/directory-logo-from-url.ts'

const tinyPng = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

describe('SSRF address checks', () => {
  test('blocks loopback, private and link-local IPv4', () => {
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true)
    expect(isBlockedIpAddress('10.0.0.1')).toBe(true)
    expect(isBlockedIpAddress('172.16.5.1')).toBe(true)
    expect(isBlockedIpAddress('192.168.1.1')).toBe(true)
    expect(isBlockedIpAddress('169.254.10.1')).toBe(true)
    expect(isBlockedIpAddress('0.0.0.0')).toBe(true)
    expect(isBlockedIpAddress('8.8.8.8')).toBe(false)
  })

  test('blocks loopback, ULA and link-local IPv6', () => {
    expect(isBlockedIpAddress('::1')).toBe(true)
    expect(isBlockedIpAddress('fc00::1')).toBe(true)
    expect(isBlockedIpAddress('fd12::1')).toBe(true)
    expect(isBlockedIpAddress('fe80::1')).toBe(true)
    expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true)
    expect(isBlockedIpAddress('2001:4860:4860::8888')).toBe(false)
  })

  test('blocks localhost-style hostnames', () => {
    expect(isBlockedHostname('localhost')).toBe(true)
    expect(isBlockedHostname('foo.localhost')).toBe(true)
    expect(isBlockedHostname('printer.local')).toBe(true)
    expect(isBlockedHostname('metadata.google.internal')).toBe(true)
    expect(isBlockedHostname('airwaily.com')).toBe(false)
  })
})

describe('assertPublicHttpUrl', () => {
  const publicResolve = async () => ['93.184.216.34']

  test('allows https with public DNS', async () => {
    const url = await assertPublicHttpUrl('https://example.com/logo.webp', { resolve: publicResolve })
    expect(url.href).toBe('https://example.com/logo.webp')
  })

  test('rejects non-http schemes and credentials', async () => {
    await expect(assertPublicHttpUrl('file:///etc/passwd', { resolve: publicResolve })).rejects.toBeInstanceOf(
      LogoFromUrlError,
    )
    await expect(
      assertPublicHttpUrl('https://user:pass@example.com/a.webp', { resolve: publicResolve }),
    ).rejects.toBeInstanceOf(LogoFromUrlError)
  })

  test('rejects private IP literals without DNS', async () => {
    await expect(assertPublicHttpUrl('http://127.0.0.1/logo.webp')).rejects.toBeInstanceOf(LogoFromUrlError)
    await expect(assertPublicHttpUrl('http://192.168.0.5/logo.webp')).rejects.toBeInstanceOf(LogoFromUrlError)
  })

  test('rejects hostnames that resolve to private IPs', async () => {
    await expect(
      assertPublicHttpUrl('https://evil.example/logo.webp', { resolve: async () => ['10.1.2.3'] }),
    ).rejects.toBeInstanceOf(LogoFromUrlError)
  })
})

describe('fetchLogoBytesFromUrl', () => {
  const publicResolve = async () => ['93.184.216.34']

  test('returns image bytes for a direct image response', async () => {
    const result = await fetchLogoBytesFromUrl('https://cdn.example/logo.png', {
      resolve: publicResolve,
      fetch: async () =>
        new Response(tinyPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
    })
    expect(result.contentType).toBe('image/png')
    expect(result.bytes.byteLength).toBe(tinyPng.byteLength)
  })

  test('accepts .webp URL when CDN sends application/octet-stream and bytes are an image', async () => {
    const result = await fetchLogoBytesFromUrl('https://cdn.example/logo.webp', {
      resolve: publicResolve,
      fetch: async () =>
        new Response(tinyPng, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
    })
    // Magic bytes win over the .webp extension (fixture is a PNG).
    expect(result.contentType).toBe('image/png')
    expect(result.bytes.byteLength).toBe(tinyPng.byteLength)
  })

  test('rejects .webp URL when the server returns text/html (no og:image)', async () => {
    await expect(
      fetchLogoBytesFromUrl('https://cdn.example/logo.webp', {
        resolve: publicResolve,
        fetch: async () =>
          new Response('<html><body>login wall</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      }),
    ).rejects.toThrow(/couldn.t use that page|direct link/i)
  })

  test('follows og:image when a .webp URL actually returns HTML with a preview', async () => {
    const html = `<!doctype html><html><head>
      <meta property="og:image" content="https://cdn.example/real.webp" />
    </head><body>soft 404</body></html>`
    const result = await fetchLogoBytesFromUrl('https://cdn.example/fake.webp', {
      resolve: publicResolve,
      fetch: async (input) => {
        const href = String(input)
        if (href.endsWith('/fake.webp')) {
          return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } })
        }
        return new Response(tinyPng, { status: 200, headers: { 'Content-Type': 'image/webp' } })
      },
    })
    expect(result.finalUrl).toBe('https://cdn.example/real.webp')
    expect(result.contentType).toBe('image/png')
  })

  test('rejects octet-stream body that is not an image even with a .webp URL', async () => {
    await expect(
      fetchLogoBytesFromUrl('https://cdn.example/logo.webp', {
        resolve: publicResolve,
        fetch: async () =>
          new Response('not-an-image', {
            status: 200,
            headers: { 'Content-Type': 'application/octet-stream' },
          }),
      }),
    ).rejects.toThrow(/doesn.t look like an image/i)
  })

  test('follows a limited redirect and re-checks the next URL', async () => {
    let calls = 0
    const result = await fetchLogoBytesFromUrl('https://cdn.example/start', {
      resolve: publicResolve,
      fetch: async (input) => {
        calls += 1
        const href = String(input)
        if (href.endsWith('/start')) {
          return new Response(null, { status: 302, headers: { Location: 'https://cdn.example/logo.webp' } })
        }
        return new Response(tinyPng, { status: 200, headers: { 'Content-Type': 'image/webp' } })
      },
    })
    expect(calls).toBe(2)
    expect(result.contentType).toBe('image/png')
  })

  test('uses og:image when the URL is an HTML page', async () => {
    const html = `<!doctype html><html><head>
      <meta property="og:image" content="https://cdn.example/preview.webp" />
    </head><body>hello</body></html>`
    const result = await fetchLogoBytesFromUrl('https://cdn.example/about', {
      resolve: publicResolve,
      fetch: async (input) => {
        const href = String(input)
        if (href.endsWith('/about')) {
          return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        }
        return new Response(tinyPng, { status: 200, headers: { 'Content-Type': 'image/webp' } })
      },
    })
    expect(result.finalUrl).toBe('https://cdn.example/preview.webp')
    expect(result.contentType).toBe('image/png')
  })

  test('large HTML still uses og:image from the readable prefix', async () => {
    const head = `<!doctype html><html><head>
      <meta property="og:image" content="https://cdn.example/from-prefix.jpg" />
    </head><body>`
    const padding = 'x'.repeat(700 * 1024)
    const html = `${head}${padding}</body></html>`
    expect(html.length).toBeGreaterThan(512 * 1024)

    const result = await fetchLogoBytesFromUrl('https://cdn.example/huge-page', {
      resolve: publicResolve,
      fetch: async (input) => {
        const href = String(input)
        if (href.endsWith('/huge-page')) {
          return new Response(html, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Length': String(html.length),
            },
          })
        }
        expect(href).toBe('https://cdn.example/from-prefix.jpg')
        return new Response(tinyPng, { status: 200, headers: { 'Content-Type': 'image/jpeg' } })
      },
    })
    expect(result.finalUrl).toBe('https://cdn.example/from-prefix.jpg')
    // Bytes are PNG; sniff wins over the declared JPEG Content-Type.
    expect(result.contentType).toBe('image/png')
  })

  test('asks for a direct image link when HTML has no preview image', async () => {
    await expect(
      fetchLogoBytesFromUrl('https://cdn.example/page', {
        resolve: publicResolve,
        fetch: async () =>
          new Response('<html><body>no image</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
      }),
    ).rejects.toThrow(/couldn.t use that page|direct link/i)
  })

  test('oversized HTML without a preview does not say the image is too large', async () => {
    const html = `<html><body>${'y'.repeat(600 * 1024)}</body></html>`
    let err
    try {
      await fetchLogoBytesFromUrl('https://cdn.example/bloated', {
        resolve: publicResolve,
        fetch: async () =>
          new Response(html, {
            status: 200,
            headers: { 'Content-Type': 'text/html', 'Content-Length': String(html.length) },
          }),
      })
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(LogoFromUrlError)
    expect(String(err.message)).toMatch(/couldn.t use that page/i)
    expect(String(err.message)).not.toMatch(/too large/i)
  })

  test('rejects responses over the size limit', async () => {
    await expect(
      fetchLogoBytesFromUrl('https://cdn.example/huge.webp', {
        resolve: publicResolve,
        fetch: async () =>
          new Response(new Uint8Array(LOGO_FROM_URL_MAX_BYTES + 1), {
            status: 200,
            headers: { 'Content-Type': 'image/webp' },
          }),
      }),
    ).rejects.toThrow(/too large/i)
  })

  test('refuses a redirect to a private IP', async () => {
    await expect(
      fetchLogoBytesFromUrl('https://cdn.example/start', {
        resolve: publicResolve,
        fetch: async () =>
          new Response(null, {
            status: 302,
            headers: { Location: 'http://127.0.0.1/secret.webp' },
          }),
      }),
    ).rejects.toBeInstanceOf(LogoFromUrlError)
  })
})

describe('logo-from-url wiring', () => {
  test('API route and wizard UI expose the paste-link path', () => {
    const api = readFileSync(join(import.meta.dir, '../src/pages/api/directory-logo-from-url.ts'), 'utf8')
    expect(api).toContain('fetchLogoBytesFromUrl')
    expect(api).toContain("request.headers.get('origin') !== url.origin")

    const page = readFileSync(join(import.meta.dir, '../src/pages/nomad-directory-add.astro'), 'utf8')
    const logoStep = page.slice(page.indexOf('data-step="logo"'), page.indexOf('data-step="boost"'))
    expect(logoStep).toContain('id="logo-url"')
    expect(logoStep).toContain('id="logo-url-apply"')
    expect(logoStep).toContain('Or paste a logo link')
    expect(page).toContain('/api/directory-logo-from-url/')
    expect(page).toContain('applyLogoFromUrl')
  })
})
