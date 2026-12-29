#!/usr/bin/env node
/**
 * Generate PNG fallbacks for the Featured in Nomad Directory badges.
 * Run: bun scripts/generate-featured-badge-pngs.mjs
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const dir = path.resolve('public/images/directory-featured-badge')

for (const variant of ['light', 'dark']) {
  const svg = await readFile(path.join(dir, `featured-${variant}.svg`))
  const png = await sharp(svg, { density: 192 }).png().toBuffer()
  const out = path.join(dir, `featured-${variant}.png`)
  await writeFile(out, png)
  console.log('Wrote', out, `(${png.length} bytes)`)
}
