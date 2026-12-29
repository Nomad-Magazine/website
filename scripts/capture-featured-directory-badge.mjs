#!/usr/bin/env node
/**
 * Capture before/after screenshots for the Featured Directory badge PR.
 * After: console badge section, light/dark badges, approval email line.
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { buildOwnerApprovalEmail } from '../src/utils/directory-console-email.ts'
import {
  FEATURED_BADGE_ALT,
  FEATURED_BADGE_PLATFORM_TIPS,
  FEATURED_BADGE_PLACEMENT_HINT,
  FEATURED_BADGE_TRUST_COPY,
  FEATURED_BADGE_OPTIONAL_NOTE,
  featuredBadgeEmbed,
} from '../src/utils/directory-featured-badge.ts'

const outDir = path.resolve('pr-assets/featured-directory-badge')
await mkdir(outDir, { recursive: true })

const lightSvg = await readFile('public/images/directory-featured-badge/featured-light.svg', 'utf8')
const darkSvg = await readFile('public/images/directory-featured-badge/featured-dark.svg', 'utf8')
const lightData = `data:image/svg+xml;base64,${Buffer.from(lightSvg).toString('base64')}`
const darkData = `data:image/svg+xml;base64,${Buffer.from(darkSvg).toString('base64')}`
const embed = featuredBadgeEmbed('demo-listing', 'light')

const consoleHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Your badges — Nomad Magazine</title>
<style>
  body{margin:0;background:#fafaf9;color:#1c1917;font-family:Arial,sans-serif}
  .shell{display:grid;grid-template-columns:220px 1fr;min-height:100vh}
  aside{background:#f5f5f4;border-right:1px solid #e7e5e4;padding:24px 16px}
  aside .brand{font-weight:700;margin-bottom:24px}
  aside a{display:block;padding:8px 10px;border-radius:6px;color:#44403c;text-decoration:none;font-size:14px;margin-bottom:2px}
  aside a[aria-current]{background:#e7e5e4;font-weight:700}
  main{padding:32px}
  .eyebrow{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#78716c;margin:0 0 8px}
  h2{margin:0 0 8px;font-size:28px}
  h3{margin:0 0 8px;font-size:20px}
  .muted{color:#78716c;line-height:1.5}
  .panel{background:#fff;border:1px solid #e7e5e4;border-radius:12px;padding:24px;margin-top:24px}
  .preview{display:inline-flex;padding:16px;border-radius:8px;background:#e7e5e4;margin:16px 0}
  .preview.dark{background:#1c1917}
  .toggles{display:flex;gap:8px;margin-bottom:16px}
  .toggles button{padding:8px 14px;border-radius:8px;border:1px solid #a8a29e;background:#fff;cursor:pointer}
  .toggles button.on{background:#1c1917;color:#fff;border-color:#1c1917}
  label{display:block;font-weight:600;margin-bottom:8px}
  textarea{width:100%;padding:12px;border:1px solid #a8a29e;border-radius:8px;font:13px/1.6 monospace;box-sizing:border-box}
  .copy{margin-top:12px;padding:12px 20px;border:0;border-radius:8px;background:#facc15;font-weight:700;cursor:pointer}
  ul{padding-left:1.2rem}
  @media(max-width:700px){.shell{grid-template-columns:1fr} aside{display:none}}
</style>
</head>
<body>
<div class="shell">
  <aside>
    <div class="brand">Nomad Magazine<br/><span style="font-size:11px;color:#78716c;font-weight:500">Directory owner workspace</span></div>
    <a href="#">My listings</a>
    <a href="#" aria-current="page">Your badges</a>
    <a href="#">Promote</a>
  </aside>
  <main>
    <p class="eyebrow">Recognition you can share</p>
    <h2>Show you’re part of the directory.</h2>
    <p class="muted">${FEATURED_BADGE_TRUST_COPY} Award winners can also share an official period badge.</p>
    <section class="panel" id="featured">
      <p class="eyebrow">Featured listing badge</p>
      <h3>Show you’re featured</h3>
      <p class="muted">${FEATURED_BADGE_TRUST_COPY}</p>
      <p class="muted" style="font-size:13px">${FEATURED_BADGE_OPTIONAL_NOTE}</p>
      <p class="muted">Badge for <strong>Harbor Desk Coliving</strong></p>
      <div class="preview"><img src="${lightData}" alt="${FEATURED_BADGE_ALT}" width="200" height="60" /></div>
      <div class="toggles"><button class="on" type="button">Light</button><button type="button">Dark</button></div>
      <label>Copy-paste HTML for your website</label>
      <textarea rows="5" readonly>${embed.replace(/</g,'&lt;')}</textarea>
      <button class="copy" type="button">Copy embed code</button>
      <p class="muted" style="margin-top:16px">${FEATURED_BADGE_PLACEMENT_HINT}</p>
      <details open>
        <summary style="font-weight:600;cursor:pointer">Instructions for WordPress, Webflow, Wix, Squarespace and Framer</summary>
        <ul>${FEATURED_BADGE_PLATFORM_TIPS.map((t)=>`<li><strong>${t.platform}:</strong> ${t.tip}</li>`).join('')}</ul>
      </details>
    </section>
  </main>
</div>
</body>
</html>`

const badgesHtml = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{margin:0;padding:40px;font-family:Arial,sans-serif;background:#f3f4f6}
.row{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px}
.card.dark{background:#111}
h1{font-size:18px;margin:0 0 16px}
</style></head>
<body>
<h1 style="margin:0 0 24px">Featured in Nomad Directory — light &amp; dark</h1>
<div class="row">
  <div class="card"><img src="${lightData}" alt="light" width="200" height="60"></div>
  <div class="card dark"><img src="${darkData}" alt="dark" width="200" height="60"></div>
</div>
</body></html>`

const approval = buildOwnerApprovalEmail({
  title: 'Harbor Desk Coliving',
  firstPublish: true,
  directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
  consoleUrl: 'https://nomad-magazine.com/console/',
})

const emailHtml = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:#f3f4f6;font-family:Georgia,serif;">
  <div style="max-width:560px;margin:32px auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e5e7eb;">
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px;">Subject: ${approval.subject}</p>
    ${approval.html}
  </div>
</body></html>`

await writeFile(path.join(outDir, 'after-console.html'), consoleHtml)
await writeFile(path.join(outDir, 'after-badges.html'), badgesHtml)
await writeFile(path.join(outDir, 'after-approval-email.html'), emailHtml)

// Minimal before: console badges page without featured section
const beforeHtml = consoleHtml
  .replace('Show you’re part of the directory.', 'Earned by your community.')
  .replace(/<section class="panel" id="featured">[\s\S]*?<\/section>/, '')
  .replace(FEATURED_BADGE_TRUST_COPY + ' Award winners can also share an official period badge.', 'Your daily, weekly, monthly and yearly wins live here.')
await writeFile(path.join(outDir, 'before-console.html'), beforeHtml)

const browser = await chromium.launch()
async function shot(file, htmlFile, width, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.goto('file://' + path.join(outDir, htmlFile), { waitUntil: 'networkidle' })
  await page.screenshot({ path: path.join(outDir, file), fullPage: true })
  await page.close()
  console.log('Wrote', file)
}

await shot('before-console-1280.png', 'before-console.html', 1280)
await shot('before-console-390.png', 'before-console.html', 390, 844)
await shot('after-console-1280.png', 'after-console.html', 1280)
await shot('after-console-390.png', 'after-console.html', 390, 844)
await shot('after-badges-1280.png', 'after-badges.html', 1280, 400)
await shot('after-badges-390.png', 'after-badges.html', 390, 500)
await shot('after-approval-email-1280.png', 'after-approval-email.html', 1280, 900)
await shot('after-approval-email-390.png', 'after-approval-email.html', 390, 900)

await browser.close()
console.log('Done')
