#!/usr/bin/env node
/**
 * Capture Review Page upsell screenshots (confirmation + console card + approval email)
 * at 1280 and 390. Does not create real Stripe charges.
 *
 * Usage:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome \
 *   bun scripts/capture-review-offer.mjs --prefix=after --out=pr-assets/review-offer
 */
import { createRequire } from 'node:module'
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  REVIEW_OFFER_COPY,
} from '../src/utils/directory-review-offer.ts'
import { buildOwnerApprovalEmail } from '../src/utils/directory-console-email.ts'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.resolve(
  process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'pr-assets/review-offer'),
)
const prefix = process.argv.find((a) => a.startsWith('--prefix='))?.slice(9) ?? 'after'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined

const offerCard = (offer, { dismiss = false, consoleTheme = false } = {}) => {
  const priceLine = offer === 'review_bundle' ? REVIEW_OFFER_COPY.bundleLine : REVIEW_OFFER_COPY.pageLine
  const benefits = [...REVIEW_OFFER_COPY.benefits]
  if (offer === 'review_bundle') benefits.push(REVIEW_OFFER_COPY.bundleBenefit)
  return `<aside style="border:1px solid ${consoleTheme ? '#e5e7eb' : '#fde047'};background:${consoleTheme ? '#f9fafb' : '#fff'};border-radius:16px;padding:20px;max-width:560px;font-family:system-ui,sans-serif;">
  <h3 style="margin:0;font-size:20px;font-weight:700;color:#111827;">${REVIEW_OFFER_COPY.heading}</h3>
  <p style="margin:8px 0 0;font-size:14px;font-weight:600;color:#1f2937;">${priceLine}</p>
  <ul style="margin:16px 0;padding:0;list-style:none;">
    ${benefits.map((b) => `<li style="display:flex;gap:8px;margin:8px 0;font-size:14px;color:#374151;"><span style="color:#eab308;">✓</span><span>${b}</span></li>`).join('')}
  </ul>
  <p style="font-size:12px;color:#6b7280;margin:0 0 12px;">${REVIEW_OFFER_COPY.finePrint}</p>
  <div style="display:flex;gap:12px;flex-wrap:wrap;">
    <button style="background:#facc15;border:0;border-radius:8px;padding:12px 20px;font-weight:600;">${REVIEW_OFFER_COPY.button}</button>
    ${dismiss ? `<button style="background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:12px 20px;">${REVIEW_OFFER_COPY.dismiss}</button>` : ''}
  </div>
</aside>`
}

const confirmationHtml = (withOffer) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f9fafb;font-family:system-ui,sans-serif;">
  <main style="max-width:720px;margin:40px auto;padding:24px;border:1px solid #fde047;background:#fefce8;border-radius:16px;">
    <div style="width:44px;height:44px;border-radius:999px;background:#facc15;display:flex;align-items:center;justify-content:center;font-weight:700;">✓</div>
    <h1 style="font-size:28px;margin:16px 0 8px;">Submitted for review</h1>
    <p><strong>Harbor Desk Coliving</strong> is with our team. We review every listing before it goes live and will email you when it's published.</p>
    ${withOffer ? `<div style="margin-top:20px;">${offerCard('review_bundle', { dismiss: true })}</div>` : ''}
    <div style="margin-top:20px;display:flex;gap:12px;">
      <a href="#" style="display:inline-block;padding:12px 20px;border:1px solid #d1d5db;border-radius:8px;text-decoration:none;color:#111;background:#fff;">Go to my listings</a>
    </div>
  </main>
</body></html>`

const consoleHtml = (withOffer) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#fff;font-family:system-ui,sans-serif;">
  <main style="max-width:720px;margin:40px auto;padding:24px;">
    <section style="border:1px solid #e5e7eb;border-radius:12px;padding:20px;">
      <span style="display:inline-block;background:#dbeafe;color:#1e40af;font-size:12px;padding:4px 8px;border-radius:999px;">In review</span>
      <h2 style="margin:12px 0 4px;">Harbor Desk Coliving</h2>
      <p style="color:#6b7280;margin:0;">Coliving · Lisbon, Portugal</p>
      ${withOffer ? `<div style="margin-top:16px;">${offerCard('review_bundle', { consoleTheme: true })}</div>` : ''}
      <div style="margin-top:16px;"><a href="#" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;">Edit listing</a></div>
    </section>
  </main>
</body></html>`

const approval = buildOwnerApprovalEmail({
  title: 'Harbor Desk Coliving',
  firstPublish: true,
  directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
  consoleUrl: 'https://nomad-magazine.com/console/',
  reviewOffer: 'review_bundle',
  reviewCtaUrl: 'https://nomad-magazine.com/console/?review_listing=demo',
})

const emailHtml = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:#f3f4f6;font-family:Georgia,serif;">
  <div style="max-width:560px;margin:32px auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e5e7eb;">
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px;">Subject: ${approval.subject}</p>
    ${approval.html}
  </div>
</body></html>`

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch({
  executablePath,
  headless: true,
})
const page = await browser.newPage()

async function shot(name, html, width) {
  await page.setViewportSize({ width, height: 900 })
  await page.setContent(html, { waitUntil: 'load' })
  const file = path.join(outDir, `${prefix}-${name}-${width}.png`)
  await page.screenshot({ path: file, fullPage: true })
  console.log('wrote', file)
}

if (prefix === 'before') {
  await shot('confirmation', confirmationHtml(false), 1280)
  await shot('confirmation', confirmationHtml(false), 390)
  await shot('console', consoleHtml(false), 1280)
  await shot('console', consoleHtml(false), 390)
} else {
  await shot('confirmation', confirmationHtml(true), 1280)
  await shot('confirmation', confirmationHtml(true), 390)
  await shot('console', consoleHtml(true), 1280)
  await shot('console', consoleHtml(true), 390)
  await shot('approval-email', emailHtml, 1280)
  await writeFile(path.join(outDir, `${prefix}-approval-email.html`), emailHtml)
}

await browser.close()
console.log('done')
