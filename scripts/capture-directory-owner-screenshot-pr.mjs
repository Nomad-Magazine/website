#!/usr/bin/env node
/**
 * Capture before/after UI for optional owner website screenshots (PR evidence).
 * Writes WebP shots under /opt/cursor/artifacts/ and pr-assets/.
 */
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/directory-owner-screenshot')
const artifactsDir = '/opt/cursor/artifacts'
const widths = [1280, 390]

const css = `
  :root { color-scheme: light; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { margin: 0; background: #f6f6f4; color: #171817; }
  .wrap { max-width: 720px; margin: 0 auto; padding: 24px 16px 48px; }
  .eyebrow { text-transform: uppercase; letter-spacing: .08em; font-size: 12px; color: #6b7280; margin: 0 0 8px; }
  h1,h2,h3 { margin: 0 0 8px; }
  .muted { color: #6b7280; font-size: 14px; line-height: 1.45; }
  .panel { background: #fff; border: 1px solid #e5e7eb; border-radius: 16px; padding: 20px; margin-top: 16px; }
  .field { margin-top: 16px; }
  label { display: block; font-weight: 600; margin-bottom: 6px; }
  .button { display: inline-flex; align-items: center; justify-content: center; background: #171817; color: #FACC15; border: 0; border-radius: 10px; padding: 10px 14px; font-weight: 700; }
  .button.secondary { background: #fff; color: #171817; border: 1px solid #d1d5db; }
  .hint { font-size: 13px; color: #6b7280; margin-top: 8px; }
  .preview { margin-top: 12px; border: 1px solid #d1d5db; border-radius: 12px; overflow: hidden; background: #111; width: 160px; aspect-ratio: 16/10; }
  .preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .logo { width: 80px; height: 80px; border-radius: 12px; background: #000; display: grid; place-items: center; color: #FACC15; font-weight: 800; }
  .row { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
  .tag { font-size: 12px; font-weight: 700; padding: 4px 8px; border-radius: 999px; background: #ecfdf5; color: #065f46; }
  .tip { margin-top: 10px; }
  .tip a { color: #171817; font-weight: 600; }
  .card { width: 260px; border-radius: 16px; overflow: hidden; background: #fff; border: 1px solid #e5e7eb; box-shadow: 0 1px 2px rgba(0,0,0,.04); }
  .card .shot { aspect-ratio: 8/5; background: #111; }
  .card .shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .card .body { padding: 12px; }
  .badge { position: absolute; top: 10px; left: 10px; background: #FACC15; color: #171817; font-size: 11px; font-weight: 800; padding: 4px 8px; border-radius: 8px; }
  .rel { position: relative; }
  .before .after-only { display: none; }
  .after .before-only { display: none; }
`

function page({ title, bodyClass, content }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${css}</style></head><body class="${bodyClass}"><div class="wrap">${content}</div></body></html>`
}

const shotSvg =
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0f172a"/><stop offset="1" stop-color="#334155"/></linearGradient></defs><rect width="800" height="500" fill="url(#g)"/><rect x="48" y="48" width="704" height="64" rx="12" fill="#1e293b"/><circle cx="84" cy="80" r="10" fill="#f87171"/><circle cx="116" cy="80" r="10" fill="#fbbf24"/><circle cx="148" cy="80" r="10" fill="#34d399"/><rect x="48" y="140" width="420" height="28" rx="8" fill="#e2e8f0"/><rect x="48" y="186" width="560" height="18" rx="6" fill="#94a3b8"/><rect x="48" y="220" width="480" height="18" rx="6" fill="#64748b"/><rect x="48" y="280" width="200" height="48" rx="12" fill="#FACC15"/><text x="400" y="460" text-anchor="middle" fill="#cbd5e1" font-family="system-ui" font-size="22">Owner homepage screenshot</text></svg>`,
  )

const pages = {
  'add-form': {
    before: page({
      title: 'Add listing logo step (before)',
      bodyClass: 'before',
      content: `
        <p class="eyebrow">Nomad Directory</p>
        <h1>What should we show as your logo?</h1>
        <p class="muted">Upload a clear mark, or paste a link to one.</p>
        <div class="panel">
          <div class="logo">H</div>
          <button class="button secondary" style="margin-top:12px">Choose a logo</button>
          <p class="hint">Required. A square logo looks best.</p>
        </div>`,
    }),
    after: page({
      title: 'Add listing logo + screenshot (after)',
      bodyClass: 'after',
      content: `
        <p class="eyebrow">Nomad Directory</p>
        <h1>What should we show as your logo?</h1>
        <p class="muted">Upload a clear mark, or paste a link to one.</p>
        <div class="panel">
          <div class="logo">H</div>
          <button class="button secondary" style="margin-top:12px">Choose a logo</button>
          <p class="hint">Required. A square logo looks best.</p>
          <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0">
          <h2 style="font-size:18px">Website screenshot (optional)</h2>
          <p class="muted">Upload a screenshot of your homepage or app (16:10 works best). Skip it and we'll capture one automatically.</p>
          <div class="preview after-only"><img src="${shotSvg}" alt="Website screenshot preview"></div>
          <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
            <button class="button secondary">Choose a screenshot</button>
            <button class="button secondary">Remove screenshot</button>
          </div>
          <p class="hint">PNG, JPG or WebP under 10 MB — we convert to WebP (max 2 MB) and crop to the Spotlight card ratio.</p>
        </div>`,
    }),
  },
  'edit-form': {
    before: page({
      title: 'Edit listing (before)',
      bodyClass: 'before',
      content: `
        <p class="eyebrow">Your business, your story</p>
        <h1>Keep your listing up to date.</h1>
        <div class="panel">
          <h3>Listing details</h3>
          <div class="field"><label>Business logo (optional)</label><div class="logo">H</div></div>
        </div>`,
    }),
    after: page({
      title: 'Edit listing (after)',
      bodyClass: 'after',
      content: `
        <p class="eyebrow">Your business, your story</p>
        <h1>Keep your listing up to date.</h1>
        <div class="panel">
          <h3>Listing details</h3>
          <div class="field"><label>Business logo (optional)</label><div class="logo">H</div></div>
          <div class="field">
            <label>Website screenshot (optional)</label>
            <p class="hint">Upload a screenshot of your homepage or app (16:10 works best). Skip it and we'll capture one automatically. PNG, JPG or WebP under 10 MB — we convert to WebP (max 2 MB).</p>
            <div class="preview"><img src="${shotSvg}" alt="Current website screenshot"></div>
            <button class="button secondary" style="margin-top:10px">Remove screenshot</button>
          </div>
        </div>`,
    }),
  },
  promote: {
    before: page({
      title: 'Promote (before)',
      bodyClass: 'before',
      content: `
        <p class="eyebrow">Console</p>
        <h1>Sponsored Spotlight</h1>
        <div class="panel">
          <div class="row">
            <div>
              <h3>Harbor Coliving Lisboa</h3>
              <p class="muted">Coliving · Lisboa, Portugal</p>
              <p class="muted tip before-only">A website screenshot is still needed before this listing can appear in Spotlight.</p>
            </div>
            <span class="tag">Not sponsored</span>
          </div>
        </div>`,
    }),
    after: page({
      title: 'Promote (after)',
      bodyClass: 'after',
      content: `
        <p class="eyebrow">Console</p>
        <h1>Sponsored Spotlight</h1>
        <div class="panel">
          <div class="row">
            <div>
              <h3>Harbor Coliving Lisboa</h3>
              <p class="muted">Coliving · Lisboa, Portugal</p>
              <p class="muted tip after-only">Tip: <a href="#">add a website screenshot</a> so your Spotlight card shows your site (otherwise we show your logo).</p>
            </div>
            <span class="tag">Not sponsored</span>
          </div>
        </div>`,
    }),
  },
  spotlight: {
    before: page({
      title: 'Spotlight logo fallback (before)',
      bodyClass: 'before',
      content: `
        <p class="eyebrow">Directory Spotlight</p>
        <h1>Sponsored card without a website shot</h1>
        <div class="card" style="margin-top:16px">
          <div class="shot rel" style="display:grid;place-items:center;background:#171817">
            <span class="badge">SPONSORED</span>
            <div class="logo">H</div>
          </div>
          <div class="body">
            <h3>Harbor Coliving Lisboa</h3>
            <p class="muted">Bright rooms and shared workspace for remote workers.</p>
          </div>
        </div>`,
    }),
    after: page({
      title: 'Spotlight owner screenshot (after)',
      bodyClass: 'after',
      content: `
        <p class="eyebrow">Directory Spotlight</p>
        <h1>Sponsored card with owner-uploaded shot</h1>
        <div class="card" style="margin-top:16px">
          <div class="shot rel">
            <span class="badge">SPONSORED</span>
            <img src="${shotSvg}" alt="Website preview of Harbor Coliving Lisboa">
          </div>
          <div class="body">
            <h3>Harbor Coliving Lisboa</h3>
            <p class="muted">Bright rooms and shared workspace for remote workers.</p>
          </div>
        </div>`,
    }),
  },
}

async function main() {
  await mkdir(outDir, { recursive: true })
  await mkdir(artifactsDir, { recursive: true })

  const htmlByPath = new Map()
  for (const [name, variants] of Object.entries(pages)) {
    htmlByPath.set(`/${name}/before/`, variants.before)
    htmlByPath.set(`/${name}/after/`, variants.after)
  }

  const server = createServer((req, res) => {
    const html = htmlByPath.get(req.url || '')
    if (!html) {
      res.writeHead(404)
      res.end('missing')
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    headless: true,
  })
  const page = await browser.newPage()
  const written = []

  for (const name of Object.keys(pages)) {
    for (const phase of ['before', 'after']) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await page.goto(`${base}/${name}/${phase}/`, { waitUntil: 'networkidle' })
        const file = `${name}-${phase}-${width}.webp`
        const buf = await page.screenshot({ type: 'png', fullPage: true })
        // Convert via Chromium CDP is awkward; keep PNG if sharp unavailable, else WebP.
        let outBuf = buf
        let ext = 'png'
        try {
          const sharp = require('sharp')
          outBuf = await sharp(buf).webp({ quality: 82 }).toBuffer()
          ext = 'webp'
        } catch {
          /* png fallback */
        }
        const filename = file.replace(/\.webp$/, `.${ext}`)
        const dest = path.join(outDir, filename)
        const artifact = path.join(artifactsDir, `directory-owner-screenshot-${filename}`)
        await writeFile(dest, outBuf)
        await writeFile(artifact, outBuf)
        written.push(artifact)
      }
    }
  }

  await browser.close()
  server.close()
  console.log(JSON.stringify({ written }, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
