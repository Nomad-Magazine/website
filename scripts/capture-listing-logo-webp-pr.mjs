#!/usr/bin/env node
/**
 * Capture before/after screenshots for the owner listing logo WebP fix.
 * Renders console-edit fixtures (error before / success after) at 1280 and 390.
 */
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir =
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ||
  path.join(root, 'pr-assets/listing-logo-webp')
const artifactDir =
  process.argv.find((a) => a.startsWith('--artifacts='))?.slice(12) ||
  path.join('/opt/cursor/artifacts', 'listing-logo-webp')

function pageHtml({ mode }) {
  const error =
    mode === 'before'
      ? `<p class="notice error actions" role="alert">Logo must be a WebP image</p>`
      : `<p class="notice actions" role="status">Draft saved. You can continue editing or submit it for review.</p>`
  const help =
    mode === 'before'
      ? 'WebP, up to 2 MB. Your existing logo stays in place unless you upload a replacement.'
      : 'PNG, JPG or WebP, up to 2 MB after conversion. Your existing logo stays unless you upload a replacement. Logos appear on a black square — if yours is dark on a transparent background, use a version with a white or coloured background.'
  const accept = mode === 'before' ? 'image/webp' : 'image/png,image/jpeg,image/webp,image/svg+xml'
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Edit listing</title>
  <style>
    :root { color-scheme: light; --ink:#142033; --muted:#5b6575; --line:#d7dde7; --bg:#f6f3ee; --panel:#fff; --accent:#0f6a5c; --error:#9b1c1c; --ok:#0f6a5c; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 16px/1.5 "Iowan Old Style", "Palatino Linotype", Palatino, serif; color: var(--ink); background:
      radial-gradient(1200px 500px at 10% -10%, #dceee8 0%, transparent 55%),
      linear-gradient(180deg, #eef2f6 0%, var(--bg) 40%, #ebe4da 100%); min-height: 100vh; }
    main { max-width: 920px; margin: 0 auto; padding: 48px 20px 72px; }
    .eyebrow { text-transform: uppercase; letter-spacing: 0.08em; font-size: 12px; color: var(--muted); margin: 0 0 8px; font-family: ui-sans-serif, system-ui, sans-serif; }
    h2 { font-size: clamp(2rem, 4vw, 2.75rem); line-height: 1.1; margin: 0 0 12px; }
    .muted { color: var(--muted); }
    .notice { border: 1px solid var(--line); background: #fff; padding: 12px 14px; border-radius: 8px; margin: 20px 0; }
    .notice.error { border-color: #f0b4b4; background: #fff5f5; color: var(--error); }
    .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 22px; margin: 24px 0; box-shadow: 0 10px 30px rgba(20,32,51,0.04); }
    .field { margin-top: 18px; }
    label { display: block; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 14px; font-weight: 600; margin-bottom: 6px; }
    input[type="text"], input[type="url"], textarea, select, input[type="file"] {
      width: 100%; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; font: inherit; background: #fff;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 18px; }
    .button { appearance: none; border: 0; border-radius: 999px; padding: 12px 18px; background: var(--accent); color: #fff; font: 600 14px ui-sans-serif, system-ui, sans-serif; }
    .button.secondary { background: #e8edf3; color: var(--ink); }
    .logo { width: 80px; height: 80px; object-fit: contain; margin-top: 12px; background: #111; border-radius: 8px; padding: 8px; }
    .row { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
    .tag { font: 600 12px ui-sans-serif, system-ui, sans-serif; padding: 4px 8px; border-radius: 999px; background: #e7f6f1; color: var(--ok); }
  </style>
</head>
<body>
  <main id="main-content">
    <p class="eyebrow">Your business, your story</p>
    <h2>Keep your listing up to date.</h2>
    <p class="muted">Save a draft or send it for review. Your current published listing stays visible while changes are reviewed.</p>
    ${error}
    <form aria-label="Manage directory listing">
      <section class="panel">
        <div class="row">
          <h3 style="margin:0;font-size:1.25rem">Listing details</h3>
          <span class="tag">Live</span>
        </div>
        <div class="field">
          <label for="title">Business name</label>
          <input id="title" name="title" value="Nomad Magazine" />
        </div>
        <div class="field">
          <label for="website">Website (HTTPS)</label>
          <input id="website" name="website" type="url" value="https://nomad-magazine.com/" />
        </div>
        <div class="field">
          <label for="description">Description</label>
          <textarea id="description" rows="4">The print and digital magazine for digital nomads — destinations, remote work, and community stories.</textarea>
        </div>
        <div class="field">
          <label for="logo">Business logo (optional)</label>
          <input id="logo" name="logo" type="file" accept="${accept}" aria-describedby="logo-help" />
          <p class="muted" id="logo-help">${help}</p>
          <img class="logo" alt="Current business logo" width="80" height="80" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 80 80\"><rect width=\"80\" height=\"80\" fill=\"#111\"/><text x=\"40\" y=\"46\" text-anchor=\"middle\" fill=\"#fff\" font-size=\"12\" font-family=\"sans-serif\">NM</text></svg>')}" />
        </div>
      </section>
      <div class="actions">
        <button class="button" type="submit">Submit for review</button>
        <button class="button secondary" type="submit">Save draft</button>
      </div>
    </form>
  </main>
</body>
</html>`
}

async function main() {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactDir, { recursive: true })
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  })

  for (const mode of ['before', 'after']) {
    const htmlPath = path.join(outDir, `${mode}.html`)
    await writeFile(htmlPath, pageHtml({ mode }))
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      await page.goto('file://' + htmlPath, { waitUntil: 'load' })
      const file = `${mode}-edit-${width}.png`
      const dest = path.join(outDir, file)
      const artifact = path.join(artifactDir, file)
      await page.locator('main').screenshot({ path: dest })
      await page.locator('main').screenshot({ path: artifact })
      console.log('wrote', dest)
      await page.close()
    }
  }

  await browser.close()
  console.log('PASS: listing logo edit before/after screenshots captured')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
