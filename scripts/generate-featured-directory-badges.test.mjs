import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'public/images/directory-featured-badge')
const generatorPath = path.join(root, 'scripts/generate-featured-directory-badges.mjs')
const templatePath = path.join(root, 'scripts/featured-badge-templates/tile-template.svg')

const YEAR_TAB_START_X = 122
const CATEGORY_MAX_X = YEAR_TAB_START_X - 3 // 119

function parsePathCommands(d) {
  const cmds = []
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g
  let m
  let cur = null
  let nums = []
  const flush = () => {
    if (cur) {
      cmds.push({ c: cur, n: nums })
      cur = null
      nums = []
    }
  }
  while ((m = re.exec(d))) {
    if (m[1]) {
      flush()
      cur = m[1]
      if (cur === 'Z' || cur === 'z') {
        cmds.push({ c: cur, n: [] })
        cur = null
      }
    } else {
      nums.push(parseFloat(m[2]))
    }
  }
  flush()
  return cmds
}

function pathBBox(d) {
  let x = 0
  let y = 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const mark = (px, py) => {
    minX = Math.min(minX, px)
    minY = Math.min(minY, py)
    maxX = Math.max(maxX, px)
    maxY = Math.max(maxY, py)
  }
  for (const { c, n } of parsePathCommands(d)) {
    switch (c) {
      case 'M':
      case 'L':
        for (let i = 0; i < n.length; i += 2) {
          x = n[i]
          y = n[i + 1]
          mark(x, y)
        }
        break
      case 'H':
        for (const v of n) {
          x = v
          mark(x, y)
        }
        break
      case 'V':
        for (const v of n) {
          y = v
          mark(x, y)
        }
        break
      case 'Q':
        for (let i = 0; i < n.length; i += 4) {
          mark(n[i], n[i + 1])
          x = n[i + 2]
          y = n[i + 3]
          mark(x, y)
        }
        break
      case 'C':
        for (let i = 0; i < n.length; i += 6) {
          mark(n[i], n[i + 1])
          mark(n[i + 2], n[i + 3])
          x = n[i + 4]
          y = n[i + 5]
          mark(x, y)
        }
        break
      default:
        break
    }
  }
  return { minX, minY, maxX, maxY }
}

/** Extract category markup inserted between the N:.M mark and the year-tab path. */
function extractCategoryMarkup(tileSvg) {
  const tab = tileSvg.indexOf('M130,92 H180')
  if (tab < 0) throw new Error('Could not locate year-tab path in tile SVG')
  const band = tileSvg.slice(tileSvg.indexOf('</g>', tileSvg.indexOf('scale(0.50000)')), tab)
  const catStart = band.search(/<(?:g|path)\b/)
  if (catStart < 0) throw new Error('No category markup found')
  return band.slice(catStart).trim()
}

function categoryMarkupBBox(markup) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const merge = (b) => {
    if (!b || !Number.isFinite(b.minX)) return
    minX = Math.min(minX, b.minX)
    minY = Math.min(minY, b.minY)
    maxX = Math.max(maxX, b.maxX)
    maxY = Math.max(maxY, b.maxY)
  }

  const pathRe = /<path\b[^>]*\bd="([^"]+)"[^>]*>/g
  const groupRe = /<g\b([^>]*)>([\s\S]*?)<\/g>/g

  let gm
  while ((gm = groupRe.exec(markup))) {
    const attrs = gm[1]
    const inner = gm[2]
    const tr = /transform="([^"]+)"/.exec(attrs)
    let tx = 0
    let ty = 0
    let sx = 1
    if (tr) {
      const t = /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(tr[1])
      if (t) {
        tx = parseFloat(t[1])
        ty = parseFloat(t[2])
      }
      const s = /scale\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(tr[1])
      if (s) sx = parseFloat(s[1])
    }
    let pm
    pathRe.lastIndex = 0
    while ((pm = pathRe.exec(inner))) {
      const local = pathBBox(pm[1])
      const nested = /transform="translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)"/.exec(pm[0])
      const nx = nested ? parseFloat(nested[1]) : 0
      merge({
        minX: tx + (local.minX + nx) * sx,
        maxX: tx + (local.maxX + nx) * sx,
        minY: ty + local.minY,
        maxY: ty + local.maxY,
      })
    }
  }

  const bare = markup.replace(/<g\b[\s\S]*?<\/g>/g, '')
  pathRe.lastIndex = 0
  let pm
  while ((pm = pathRe.exec(bare))) {
    merge(pathBBox(pm[1]))
  }

  return { minX, minY, maxX, maxY }
}

describe('featured directory badge generator layout', () => {
  const template = readFileSync(templatePath, 'utf8')
  const generatorSrc = readFileSync(generatorPath, 'utf8')
  const manifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8'))
  const coworkingExact = /const COWORKING_CATEGORY_PATH =\s*\n\s*'([^']+)'/.exec(generatorSrc)?.[1]

  test('year tab starts at x=122 and generator clears x=119', () => {
    expect(template).toMatch(/H122\s+V100/)
    expect(generatorSrc).toContain('YEAR_TAB_START_X = 122')
    expect(generatorSrc).toContain('CATEGORY_MAX_X')
    expect(generatorSrc).toContain('catX: 63.42')
    expect(manifest.calibration.category.startX).toBe(63.42)
    expect(manifest.calibration.category.maxGlyphX).toBe(CATEGORY_MAX_X)
    expect(manifest.calibration.category.yearTabStartX).toBe(YEAR_TAB_START_X)
  })

  test('Coworking tile still uses the exact reference category path', () => {
    expect(coworkingExact).toBeTruthy()
    expect(coworkingExact.startsWith('M66.98 111.12')).toBe(true)
    const svg = readFileSync(path.join(outDir, 'tile-coworking.svg'), 'utf8')
    expect(svg).toContain(`d="${coworkingExact}"`)
    const coworking = manifest.categories.find((c) => c.label === 'Coworking')
    expect(coworking?.categoryFit.exact).toBe(true)
  })

  test('no category glyph bbox crosses x=119', () => {
    expect(manifest.categories.length).toBeGreaterThan(30)
    for (const entry of manifest.categories) {
      expect(entry.categoryFit.maxX).toBeLessThanOrEqual(CATEGORY_MAX_X + 1e-6)
      const svg = readFileSync(path.join(outDir, entry.files.tileSvg), 'utf8')
      const markup = extractCategoryMarkup(svg)
      const bbox = categoryMarkupBBox(markup)
      expect(bbox.maxX).toBeLessThanOrEqual(CATEGORY_MAX_X + 1e-6)
    }
  })
})
