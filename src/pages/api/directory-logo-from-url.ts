import type { APIRoute } from 'astro'
import { fetchLogoBytesFromUrl, LogoFromUrlError } from '~/utils/directory-logo-from-url'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/**
 * Proxy a public logo image URL for the add-listing wizard.
 * Returns base64 image bytes so the browser can run the same convertLogo path as file upload.
 */
export const POST: APIRoute = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const rawUrl = typeof body === 'object' && body && 'url' in body ? String((body as { url: unknown }).url || '') : ''
  if (!rawUrl.trim()) return json({ error: 'Paste a link to your logo.' }, 400)

  try {
    const logo = await fetchLogoBytesFromUrl(rawUrl)
    return json({
      ok: true,
      contentType: logo.contentType,
      base64: bytesToBase64(logo.bytes),
    })
  } catch (error) {
    const message =
      error instanceof LogoFromUrlError
        ? error.message
        : 'We couldn’t fetch that logo. Try another link or upload a file.'
    return json({ error: message }, 400)
  }
}
