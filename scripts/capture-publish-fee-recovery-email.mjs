/**
 * Renders desktop + mobile screenshots of BOTH publish-fee recovery email variants for the PR.
 * Usage: bun scripts/capture-publish-fee-recovery-email.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import {
  buildPublishFeeRecoveryEmail,
  publishFeeRecoveryEmailSanityCheck,
} from '../src/utils/directory-publish-fee-recovery.ts'

const outDir = path.join('pr-assets', 'publish-fee-recovery-email')
await mkdir(outDir, { recursive: true })

const variants = [
  { key: 'failed', variant: 'failed' },
  { key: 'abandoned', variant: 'abandoned' },
]

const browser = await chromium.launch({ headless: true })
try {
  for (const { key, variant } of variants) {
    const content = buildPublishFeeRecoveryEmail({
      company: 'OnwardSky',
      firstName: 'Bilal',
      listingCount: 280,
      variant,
    })
    publishFeeRecoveryEmailSanityCheck(content)

    const emailHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${content.subject}</title>
</head>
<body style="margin:0;background:#e5e7eb;">
  <div style="max-width:640px;margin:24px auto;background:#fff;border:1px solid #d1d5db;border-radius:12px;overflow:hidden;">
    <div style="padding:12px 20px;background:#f9fafb;border-bottom:1px solid #e5e7eb;font:12px/1.4 system-ui,sans-serif;color:#6b7280;">
      Subject: ${content.subject.replace(/</g, '&lt;')}
    </div>
    ${content.html}
  </div>
</body>
</html>`

    await writeFile(path.join(outDir, `recovery-email-${key}.html`), emailHtml)
    await writeFile(path.join(outDir, `recovery-email-${key}.txt`), content.text)

    for (const [name, width, height] of [
      ['desktop', 1280, 900],
      ['mobile', 390, 844],
    ]) {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.setContent(emailHtml, { waitUntil: 'load' })
      const out = path.join(outDir, `recovery-email-${key}-${name}.png`)
      await page.screenshot({ path: out, fullPage: true })
      console.log('wrote', out)
      await context.close()
    }
  }
} finally {
  await browser.close()
}

console.log('done')
