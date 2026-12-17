#!/usr/bin/env node
/**
 * Before/after screenshots for Test 1 publish fee (gated categories).
 * Usage:
 *   bun scripts/capture-directory-publish-fee-pr.mjs --phase=before
 *   bun scripts/capture-directory-publish-fee-pr.mjs --phase=after
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'pr-assets/directory-publish-fee')
const phase = process.argv.includes('--phase=before') ? 'before' : 'after'
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 3021)
const base = `http://127.0.0.1:${port}`

const feeNotice =
  phase === 'after'
    ? `<aside id="publish-fee-notice" class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 mb-4" role="status" data-publish-fee-notice>
  <p class="font-semibold">Publishing fee for this category</p>
  <p class="mt-1">This category is crowded. Publishing a new listing here is a one-time €19 fee. You pay securely with Stripe after confirming your email. We review every listing before it goes live — no guaranteed traffic, ranking, or indexing.</p>
</aside>`
    : ''

const intro =
  phase === 'after'
    ? 'List your business in the Nomad Directory. It takes about 3 minutes. Publishing in some crowded categories is a one-time €19 fee; other categories stay free. Every listing is reviewed before it goes live.'
    : 'List your business in the Nomad Directory. It takes about 3 minutes and listing is free. Every listing is reviewed before it goes live.'

const freePlanCard =
  phase === 'after'
    ? `<div class="rounded-xl border-2 border-gray-200 p-4"><div class="font-semibold">Standard listing</div><div class="text-xs text-gray-600 mt-0.5">One-time €19 publish fee · no Featured spot</div><div class="text-lg font-bold mt-2">€19</div></div>`
    : `<div class="rounded-xl border-2 border-gray-200 p-4"><div class="font-semibold">Free listing</div><div class="text-xs text-gray-600 mt-0.5">Standard listing, no Featured spot</div><div class="text-lg font-bold mt-2">€0</div></div>`

function addListingPage(options) {
  const { category, showFee } = options
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Add listing ${category}</title>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-stone-50 text-gray-900">
<main class="container mx-auto px-4 max-w-2xl pt-12 pb-20">
  <h1 class="text-3xl md:text-5xl font-bold mb-3">Add your business</h1>
  <p class="text-gray-600 mb-8">${intro}</p>
  <form class="rounded-2xl border border-gray-200 bg-white shadow-sm p-5 md:p-8 space-y-4">
    <h2 class="text-2xl font-bold">Boost step preview</h2>
    <p class="text-sm text-gray-600">Category: <strong>${category}</strong></p>
    ${showFee ? feeNotice : ''}
    <div class="grid gap-3 sm:grid-cols-3">
      <div class="rounded-xl border-2 border-yellow-400 p-4 bg-yellow-50"><div class="font-semibold">Monthly Spotlight</div><div class="text-lg font-bold mt-2">€19 <span class="text-xs font-normal">/ month</span></div></div>
      <div class="rounded-xl border-2 border-gray-200 p-4"><div class="font-semibold">Annual Spotlight</div><div class="text-lg font-bold mt-2">€15.83</div></div>
      ${freePlanCard}
    </div>
  </form>
</main>
</body></html>`
}

function adminPage() {
  const badge =
    phase === 'after'
      ? `<p class="muted" style="margin-top:0.35rem" data-publish-fee-badge="paid">Publish fee: <span class="inline-block rounded bg-green-100 text-green-800 text-xs font-semibold px-2 py-0.5 ml-1" data-publish-fee="paid">Publish fee paid</span> · eSim · €19</p>
         <p class="text-sm text-gray-600 mt-1">One-time publish fee paid. Reject and refund returns the €19; Request changes keeps the payment.</p>`
      : ''
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Admin review</title>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-stone-50 text-gray-900 p-8">
<section class="max-w-2xl mx-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
  <div class="flex items-center gap-2 mb-2"><h3 class="text-xl font-bold">Airalo Nomad eSIM</h3><span class="text-xs rounded bg-yellow-100 text-yellow-800 px-2 py-0.5">New listing</span></div>
  <p class="text-sm text-gray-600">Submitted 17 Dec 2026, 13:40</p>
  <p class="text-sm text-gray-600 mt-2">Boost plan: <strong>free</strong></p>
  ${badge}
  <dl class="mt-4 space-y-2 text-sm">
    <div><dt class="text-gray-500">Category</dt><dd>eSim</dd></div>
    <div><dt class="text-gray-500">Website</dt><dd>https://example.com/</dd></div>
  </dl>
  <div class="mt-6 flex gap-2">
    <button class="px-4 py-2 rounded-lg bg-yellow-400 font-semibold">Approve</button>
    <button class="px-4 py-2 rounded-lg border">${phase === 'after' ? 'Reject and refund' : 'Reject'}</button>
  </div>
</section>
</body></html>`
}

const routes = {
  '/gated/': addListingPage({ category: 'eSim', showFee: phase === 'after' }),
  '/free/': addListingPage({ category: 'Coworking', showFee: false }),
  '/admin/': adminPage(),
}

await mkdir(outDir, { recursive: true })

const server = createServer((req, res) => {
  const html = routes[req.url] || '<h1>Not found</h1>'
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(html)
})
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  headless: true,
})
const page = await browser.newPage()

async function shot(name, width, route) {
  await page.setViewportSize({ width, height: width === 390 ? 900 : 1000 })
  await page.goto(base + route, { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  const file = path.join(outDir, `${phase}-${name}-${width}px.png`)
  await page.screenshot({ path: file, fullPage: false })
  console.log('wrote', file)
}

try {
  await shot('gated-fee-notice', 1280, '/gated/')
  await shot('gated-fee-notice', 390, '/gated/')
  await shot('free-category', 1280, '/free/')
  await shot('free-category', 390, '/free/')
  await shot('admin-publish-fee-badge', 1280, '/admin/')
  await shot('admin-publish-fee-badge', 390, '/admin/')
  await writeFile(path.join(outDir, `${phase}-manifest.txt`), `${phase} screenshots captured\n`, 'utf8')
} finally {
  await browser.close()
  server.close()
}
