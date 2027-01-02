#!/usr/bin/env bun
/**
 * Generate metallic-gold Featured Directory badges (tile + bar) per category.
 *
 * Templates:
 *   scripts/featured-badge-templates/tile-template.svg  (<!--CATEGORY-->, <!--YEAR-->)
 *   scripts/featured-badge-templates/bar-template.svg   (<!--YEAR--> only)
 *
 * Output:
 *   public/images/directory-featured-badge/tile-{slug}.svg
 *   public/images/directory-featured-badge/tile-{slug}@2x.png
 *   public/images/directory-featured-badge/bar-{slug}.svg
 *   public/images/directory-featured-badge/bar-{slug}@2x.png
 *   public/images/directory-featured-badge/manifest.json
 *
 * Run: bun scripts/generate-featured-directory-badges.mjs
 */
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { semibold, UPM } from '../src/utils/award-badge/glyphs.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'public/images/directory-featured-badge')
const TEMPLATE_DIR = path.join(__dirname, 'featured-badge-templates')

/** Labels from DIRECTORY_CATEGORIES in src/utils/smartsuite-directory.ts */
const CATEGORIES = [
  'Accommodation',
  'Accommodation App',
  'App',
  'Blog',
  'Book Store',
  'Cafe',
  'Citizenship',
  'Coaching',
  'Coliving',
  'Coliving Service',
  'Community',
  'Community Platform',
  'Conference',
  'Coworking',
  'Dating',
  'Destination',
  'Education',
  'eSim',
  'Events',
  'Freelance',
  'Fulfillment',
  'Game',
  'Health',
  'Hostel',
  'Insurance',
  'Investment',
  'Job Platform',
  'Legal & Taxes',
  'Media',
  'Other',
  'Photography',
  'Platform',
  'Podcast',
  'Publishing Software',
  'Rentals',
  'Retreats',
  'Service',
  'Software',
  'TravelTech',
]

const SHORT_ALIASES = {
  'Accommodation App': 'Accom. App',
  'Community Platform': 'Comm. Platform',
  'Publishing Software': 'Pub. Software',
  'Coliving Service': 'Coliving Svc',
  'Legal & Taxes': 'Legal & Tax',
}

const TILE = {
  w: 180,
  h: 124,
  pngW: 360,
  pngH: 248,
  catX: 66.98,
  catY: 111.0,
  catFill: '#29251B',
  catNatural: 9.3,
  catMin: 6.0,
  catMaxW: 53,
  yearX: 134.24,
  yearY: 113.09,
  yearSize: 14.35,
  yearFill: '#F1D992',
  idToken: 'E6-06-metallic-gold',
}

const BAR = {
  w: 240,
  h: 64,
  pngW: 480,
  pngH: 128,
  yearX: 203.43,
  yearY: 16.32,
  yearSize: 10.5,
  yearFill: '#F1D992',
  idToken: 'G6-06-metallic-gold',
}

/** Exact Coworking path from E6-06-metallic-gold (pixel fidelity). */
const COWORKING_CATEGORY_PATH =
  'M66.98 111.12Q65.93 111.12 65.12 110.63Q64.32 110.13 63.87 109.24Q63.42 108.35 63.42 107.19Q63.42 106.01 63.87 105.12Q64.32 104.23 65.12 103.73Q65.93 103.24 66.98 103.24Q67.6 103.24 68.14 103.42Q68.69 103.61 69.11 103.96Q69.54 104.31 69.82 104.8Q70.1 105.29 70.2 105.9H69.04Q68.96 105.51 68.77 105.21Q68.59 104.91 68.32 104.7Q68.06 104.49 67.72 104.38Q67.38 104.28 66.99 104.28Q66.24 104.28 65.69 104.64Q65.15 105.01 64.85 105.66Q64.56 106.31 64.56 107.19Q64.56 108.05 64.85 108.7Q65.15 109.35 65.69 109.72Q66.24 110.08 66.99 110.08Q67.38 110.08 67.71 109.98Q68.05 109.87 68.32 109.66Q68.58 109.46 68.77 109.15Q68.95 108.85 69.04 108.47H70.2Q70.1 109.07 69.82 109.56Q69.54 110.06 69.11 110.41Q68.69 110.75 68.14 110.94Q67.6 111.12 66.98 111.12Z M73.54 111.12Q72.76 111.12 72.18 110.76Q71.59 110.41 71.27 109.77Q70.94 109.13 70.94 108.3Q70.94 107.46 71.27 106.82Q71.59 106.19 72.18 105.82Q72.76 105.46 73.54 105.46Q74.31 105.46 74.89 105.82Q75.47 106.19 75.8 106.82Q76.12 107.46 76.12 108.3Q76.12 109.13 75.8 109.77Q75.47 110.41 74.89 110.76Q74.31 111.12 73.54 111.12ZM73.54 110.19Q74.0 110.19 74.33 109.96Q74.67 109.72 74.85 109.3Q75.03 108.87 75.03 108.3Q75.03 107.72 74.85 107.29Q74.67 106.87 74.33 106.63Q74.0 106.4 73.54 106.4Q73.07 106.4 72.74 106.63Q72.4 106.86 72.22 107.29Q72.04 107.72 72.04 108.3Q72.04 108.88 72.22 109.3Q72.4 109.72 72.74 109.96Q73.07 110.19 73.54 110.19Z M78.1 111.0 76.42 105.59H77.56L78.18 107.8Q78.33 108.36 78.48 108.95Q78.62 109.54 78.77 110.11H78.61Q78.76 109.54 78.91 108.95Q79.06 108.36 79.22 107.8L79.85 105.59H80.88L81.5 107.8Q81.66 108.36 81.8 108.95Q81.95 109.54 82.1 110.11H81.94Q82.09 109.54 82.23 108.95Q82.38 108.36 82.53 107.8L83.16 105.59H84.3L82.63 111.0H81.5L80.81 108.64Q80.71 108.29 80.62 107.93Q80.52 107.56 80.43 107.2Q80.34 106.83 80.24 106.48H80.49Q80.39 106.83 80.3 107.2Q80.2 107.56 80.11 107.93Q80.01 108.29 79.91 108.64L79.21 111.0Z M87.19 111.12Q86.41 111.12 85.83 110.76Q85.25 110.41 84.92 109.77Q84.59 109.13 84.59 108.3Q84.59 107.46 84.92 106.82Q85.25 106.19 85.83 105.82Q86.41 105.46 87.19 105.46Q87.96 105.46 88.55 105.82Q89.13 106.19 89.45 106.82Q89.78 107.46 89.78 108.3Q89.78 109.13 89.45 109.77Q89.13 110.41 88.55 110.76Q87.96 111.12 87.19 111.12ZM87.19 110.19Q87.65 110.19 87.99 109.96Q88.32 109.72 88.5 109.3Q88.69 108.87 88.69 108.3Q88.69 107.72 88.5 107.29Q88.32 106.87 87.99 106.63Q87.65 106.4 87.19 106.4Q86.73 106.4 86.39 106.63Q86.06 106.86 85.87 107.29Q85.69 107.72 85.69 108.3Q85.69 108.88 85.87 109.3Q86.06 109.72 86.39 109.96Q86.72 110.19 87.19 110.19Z M90.74 111.0V105.59H91.77V106.46H91.79Q91.94 106.02 92.26 105.77Q92.58 105.52 93.1 105.52Q93.22 105.52 93.33 105.53Q93.43 105.53 93.5 105.54V106.55Q93.43 106.54 93.27 106.52Q93.12 106.5 92.93 106.5Q92.62 106.5 92.37 106.64Q92.12 106.78 91.97 107.07Q91.82 107.35 91.82 107.8V111.0Z M95.23 109.18V107.9H95.33L97.64 105.59H98.98L96.41 108.2H96.24ZM94.23 111.0V103.36H95.32V111.0ZM97.81 111.0 95.77 108.44 96.51 107.69 99.13 111.0Z M99.71 111.0V105.59H100.79V111.0ZM100.25 104.65Q99.96 104.65 99.76 104.46Q99.57 104.27 99.57 103.99Q99.57 103.71 99.76 103.52Q99.96 103.32 100.25 103.32Q100.53 103.32 100.73 103.52Q100.93 103.71 100.93 103.99Q100.93 104.27 100.73 104.46Q100.53 104.65 100.25 104.65Z M103.09 107.88V111.0H102.01V105.59H103.07V106.93H102.82Q103.09 106.2 103.56 105.84Q104.04 105.48 104.71 105.48Q105.27 105.48 105.71 105.72Q106.15 105.97 106.41 106.44Q106.67 106.92 106.67 107.63V111.0H105.58V107.76Q105.58 107.11 105.27 106.78Q104.96 106.45 104.4 106.45Q104.03 106.45 103.74 106.6Q103.44 106.74 103.27 107.06Q103.09 107.38 103.09 107.88Z M110.25 113.21Q109.58 113.21 109.08 113.02Q108.57 112.82 108.27 112.44Q107.96 112.07 107.89 111.54H108.97Q109.04 111.8 109.22 111.98Q109.39 112.15 109.66 112.24Q109.92 112.33 110.25 112.33Q110.91 112.33 111.28 111.98Q111.64 111.63 111.64 110.97V110.15H111.64Q111.45 110.46 111.2 110.67Q110.95 110.87 110.64 110.97Q110.33 111.07 109.97 111.07Q109.27 111.07 108.73 110.72Q108.2 110.36 107.91 109.73Q107.62 109.1 107.62 108.28Q107.62 107.45 107.91 106.82Q108.21 106.19 108.74 105.83Q109.27 105.48 109.96 105.48Q110.32 105.48 110.63 105.58Q110.95 105.67 111.21 105.88Q111.47 106.09 111.64 106.41H111.65V105.59H112.72V110.93Q112.72 111.75 112.39 112.25Q112.05 112.75 111.49 112.98Q110.93 113.21 110.25 113.21ZM110.19 110.14Q110.65 110.14 110.99 109.91Q111.33 109.68 111.52 109.26Q111.71 108.84 111.71 108.27Q111.71 107.7 111.52 107.28Q111.33 106.86 110.99 106.63Q110.65 106.4 110.19 106.4Q109.75 106.4 109.42 106.61Q109.09 106.83 108.9 107.24Q108.72 107.66 108.72 108.27Q108.72 108.88 108.9 109.3Q109.09 109.71 109.42 109.93Q109.75 110.14 110.19 110.14Z'

/** Exact year 2027 path from E6-06-metallic-gold. */
const TILE_YEAR_2027_PATH =
  'M134.24 113.09V111.55L137.97 108.36Q138.65 107.76 139.1 107.25Q139.54 106.74 139.54 106.02Q139.54 105.29 139.1 104.86Q138.65 104.42 137.9 104.42Q137.08 104.42 136.61 104.95Q136.14 105.48 136.14 106.41H134.2Q134.2 105.3 134.66 104.48Q135.11 103.65 135.94 103.2Q136.76 102.74 137.9 102.74Q138.95 102.74 139.76 103.14Q140.57 103.53 141.03 104.24Q141.5 104.95 141.5 105.92Q141.5 106.63 141.23 107.21Q140.96 107.8 140.46 108.35Q139.96 108.9 139.25 109.51L137.09 111.39V111.4H141.54V113.09Z M146.91 113.26Q145.62 113.26 144.7 112.62Q143.78 111.98 143.28 110.8Q142.79 109.62 142.79 108.01Q142.79 106.39 143.28 105.2Q143.78 104.02 144.7 103.38Q145.62 102.74 146.91 102.74Q148.19 102.74 149.11 103.38Q150.03 104.02 150.53 105.2Q151.03 106.39 151.03 108.01Q151.03 109.63 150.53 110.8Q150.03 111.98 149.11 112.62Q148.19 113.26 146.91 113.26ZM146.91 111.58Q147.9 111.58 148.47 110.62Q149.05 109.67 149.05 108.01Q149.05 106.34 148.47 105.38Q147.9 104.42 146.91 104.42Q145.91 104.42 145.34 105.38Q144.77 106.34 144.77 108.01Q144.77 109.67 145.34 110.62Q145.91 111.58 146.91 111.58Z M152.29 113.09V111.55L156.02 108.36Q156.7 107.76 157.14 107.25Q157.59 106.74 157.59 106.02Q157.59 105.29 157.14 104.86Q156.7 104.42 155.95 104.42Q155.13 104.42 154.65 104.95Q154.18 105.48 154.18 106.41H152.25Q152.25 105.3 152.7 104.48Q153.16 103.65 153.98 103.2Q154.81 102.74 155.95 102.74Q156.99 102.74 157.81 103.14Q158.62 103.53 159.08 104.24Q159.54 104.95 159.54 105.92Q159.54 106.63 159.27 107.21Q159.01 107.8 158.51 108.35Q158.0 108.9 157.29 109.51L155.13 111.39V111.4H159.59V113.09Z M161.41 113.09 165.68 104.67V104.66H160.71V102.91H167.8V104.64L163.54 113.09Z'

/** Exact year 2027 path from G6-06-metallic-gold. */
const BAR_YEAR_2027_PATH =
  'M203.43 16.32V15.16L206.23 12.77Q206.74 12.32 207.07 11.94Q207.4 11.56 207.4 11.02Q207.4 10.47 207.07 10.14Q206.74 9.82 206.17 9.82Q205.56 9.82 205.21 10.21Q204.85 10.61 204.85 11.31H203.4Q203.4 10.47 203.74 9.86Q204.08 9.24 204.7 8.9Q205.32 8.56 206.17 8.56Q206.96 8.56 207.57 8.85Q208.18 9.15 208.53 9.68Q208.87 10.21 208.87 10.94Q208.87 11.47 208.67 11.91Q208.47 12.35 208.09 12.76Q207.72 13.18 207.18 13.63L205.56 15.04V15.05H208.91V16.32Z M212.93 16.44Q211.97 16.44 211.28 15.96Q210.58 15.48 210.21 14.6Q209.84 13.72 209.84 12.51Q209.84 11.29 210.21 10.4Q210.58 9.52 211.28 9.04Q211.97 8.56 212.93 8.56Q213.89 8.56 214.58 9.04Q215.27 9.52 215.65 10.4Q216.02 11.29 216.02 12.51Q216.02 13.72 215.65 14.6Q215.27 15.48 214.58 15.96Q213.89 16.44 212.93 16.44ZM212.93 15.18Q213.68 15.18 214.11 14.47Q214.54 13.75 214.54 12.51Q214.54 11.25 214.11 10.54Q213.68 9.82 212.93 9.82Q212.18 9.82 211.75 10.54Q211.33 11.25 211.33 12.51Q211.33 13.75 211.75 14.47Q212.18 15.18 212.93 15.18Z M216.97 16.32V15.16L219.77 12.77Q220.27 12.32 220.61 11.94Q220.94 11.56 220.94 11.02Q220.94 10.47 220.61 10.14Q220.27 9.82 219.71 9.82Q219.09 9.82 218.74 10.21Q218.39 10.61 218.39 11.31H216.94Q216.94 10.47 217.28 9.86Q217.62 9.24 218.24 8.9Q218.86 8.56 219.71 8.56Q220.49 8.56 221.1 8.85Q221.71 9.15 222.06 9.68Q222.41 10.21 222.41 10.94Q222.41 11.47 222.21 11.91Q222.01 12.35 221.63 12.76Q221.25 13.18 220.72 13.63L219.1 15.04V15.05H222.44V16.32Z M223.81 16.32 227.01 10.0V9.99H223.28V8.68H228.6V9.98L225.41 16.32Z'

const OLD_FILES = [
  'featured-light.svg',
  'featured-light.png',
  'featured-dark.svg',
  'featured-dark.png',
]

function slugify(label) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function fmt(n) {
  if (Number.isInteger(n)) return String(n)
  return String(parseFloat(n.toFixed(8)))
}

function glyph(ch) {
  return semibold[ch] ?? semibold['?'] ?? { w: 0 }
}

function measure(text, size) {
  let w = 0
  for (const ch of text) w += glyph(ch).w
  return (w * size) / UPM
}

function drawText(text, x, y, size, fill) {
  const s = size / UPM
  const parts = []
  let pen = 0
  for (const ch of text) {
    const g = glyph(ch)
    if (g.d) {
      const tr = pen !== 0 ? ` transform="translate(${fmt(pen)},0)"` : ''
      parts.push(`<path d="${g.d}"${tr}/>`)
    }
    pen += g.w
  }
  if (!parts.length) return ''
  return `<g transform="translate(${fmt(x)},${fmt(y)}) scale(${fmt(s)},${fmt(-s)})" fill="${fill}">${parts.join('')}</g>`
}

function fitCategory(label) {
  const natural = measure(label, TILE.catNatural)
  if (natural <= TILE.catMaxW) {
    return { text: label, size: TILE.catNatural, shrunk: false, shortened: false, ellipsis: false }
  }

  const scale = TILE.catMaxW / natural
  const shrunkSize = Math.max(TILE.catMin, TILE.catNatural * scale)
  if (measure(label, shrunkSize) <= TILE.catMaxW + 1e-6) {
    return {
      text: label,
      size: shrunkSize,
      shrunk: shrunkSize < TILE.catNatural - 1e-6,
      shortened: false,
      ellipsis: false,
    }
  }

  const alias = SHORT_ALIASES[label]
  if (alias) {
    const aliasNatural = measure(alias, TILE.catNatural)
    if (aliasNatural <= TILE.catMaxW) {
      return { text: alias, size: TILE.catNatural, shrunk: false, shortened: true, ellipsis: false }
    }
    const aliasScale = TILE.catMaxW / aliasNatural
    const aliasSize = Math.max(TILE.catMin, TILE.catNatural * aliasScale)
    if (measure(alias, aliasSize) <= TILE.catMaxW + 1e-6) {
      return {
        text: alias,
        size: aliasSize,
        shrunk: aliasSize < TILE.catNatural - 1e-6,
        shortened: true,
        ellipsis: false,
      }
    }
  }

  const base = alias || label
  const ell = '…'
  const chars = [...base]
  while (chars.length > 0 && measure(chars.join('') + ell, TILE.catMin) > TILE.catMaxW) {
    chars.pop()
  }
  return {
    text: (chars.length ? chars.join('') : '') + ell,
    size: TILE.catMin,
    shrunk: true,
    shortened: Boolean(alias),
    ellipsis: true,
  }
}

function categoryMarkup(label) {
  if (label === 'Coworking') {
    return {
      markup: `<path d="${COWORKING_CATEGORY_PATH}" fill="${TILE.catFill}"/>`,
      fit: {
        text: label,
        size: TILE.catNatural,
        shrunk: false,
        shortened: false,
        ellipsis: false,
        exact: true,
      },
    }
  }
  const fit = fitCategory(label)
  return {
    markup: drawText(fit.text, TILE.catX, TILE.catY, fit.size, TILE.catFill),
    fit: { ...fit, exact: false },
  }
}

function yearMarkup(year, format) {
  if (year === 2027) {
    const d = format === 'tile' ? TILE_YEAR_2027_PATH : BAR_YEAR_2027_PATH
    const fill = format === 'tile' ? TILE.yearFill : BAR.yearFill
    return `<path d="${d}" fill="${fill}"/>`
  }
  if (format === 'tile') {
    return drawText(String(year), TILE.yearX, TILE.yearY, TILE.yearSize, TILE.yearFill)
  }
  return drawText(String(year), BAR.yearX, BAR.yearY, BAR.yearSize, BAR.yearFill)
}

function applyIds(svg, fromToken, toToken) {
  return svg.replaceAll(fromToken, toToken)
}

async function writePng(svg, outPath, width, height) {
  const buf = await sharp(Buffer.from(svg), { density: 192 })
    .resize(width, height, { fit: 'fill' })
    .png()
    .toBuffer()
  await writeFile(outPath, buf)
  return buf.length
}

async function main() {
  const year = new Date().getFullYear()
  const tileTemplate = await readFile(path.join(TEMPLATE_DIR, 'tile-template.svg'), 'utf8')
  const barTemplate = await readFile(path.join(TEMPLATE_DIR, 'bar-template.svg'), 'utf8')

  if (!tileTemplate.includes('<!--CATEGORY-->') || !tileTemplate.includes('<!--YEAR-->')) {
    throw new Error('tile-template.svg missing <!--CATEGORY--> and/or <!--YEAR--> markers')
  }
  if (!barTemplate.includes('<!--YEAR-->')) {
    throw new Error('bar-template.svg missing <!--YEAR--> marker')
  }

  await mkdir(OUT_DIR, { recursive: true })

  for (const name of OLD_FILES) {
    try {
      await unlink(path.join(OUT_DIR, name))
      console.log('Deleted', name)
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err
    }
  }

  const manifest = {
    year,
    generatedAt: new Date().toISOString(),
    categories: [],
    fitIssues: [],
  }

  let fileCount = 0
  const fitIssues = []

  for (const label of CATEGORIES) {
    const slug = slugify(label)
    const tileId = `tile-${slug}`
    const barId = `bar-${slug}`
    const { markup: categoryEl, fit } = categoryMarkup(label)
    const tileYearEl = yearMarkup(year, 'tile')
    const barYearEl = yearMarkup(year, 'bar')

    let tileSvg = tileTemplate
      .replace('<!--CATEGORY-->', `  ${categoryEl}`)
      .replace('<!--YEAR-->', `  ${tileYearEl}`)
    tileSvg = applyIds(tileSvg, TILE.idToken, tileId)

    let barSvg = barTemplate.replace('<!--YEAR-->', `  ${barYearEl}`)
    barSvg = applyIds(barSvg, BAR.idToken, barId)

    const tileSvgPath = path.join(OUT_DIR, `tile-${slug}.svg`)
    const tilePngPath = path.join(OUT_DIR, `tile-${slug}@2x.png`)
    const barSvgPath = path.join(OUT_DIR, `bar-${slug}.svg`)
    const barPngPath = path.join(OUT_DIR, `bar-${slug}@2x.png`)

    await writeFile(tileSvgPath, tileSvg)
    await writeFile(barSvgPath, barSvg)
    const tilePngBytes = await writePng(tileSvg, tilePngPath, TILE.pngW, TILE.pngH)
    const barPngBytes = await writePng(barSvg, barPngPath, BAR.pngW, BAR.pngH)
    fileCount += 4

    const issue =
      fit.shrunk || fit.shortened || fit.ellipsis
        ? {
            label,
            slug,
            displayText: fit.text,
            size: Number(fit.size.toFixed(4)),
            shrunk: fit.shrunk,
            shortened: fit.shortened,
            ellipsis: fit.ellipsis,
            width: Number(measure(fit.text, fit.size).toFixed(3)),
          }
        : null

    if (issue) fitIssues.push(issue)

    const entry = {
      label,
      slug,
      year,
      files: {
        tileSvg: `tile-${slug}.svg`,
        tilePng2x: `tile-${slug}@2x.png`,
        barSvg: `bar-${slug}.svg`,
        barPng2x: `bar-${slug}@2x.png`,
      },
      categoryFit: {
        text: fit.text,
        size: Number(fit.size.toFixed(4)),
        width: Number(measure(fit.text, fit.size).toFixed(3)),
        shrunk: fit.shrunk,
        shortened: fit.shortened,
        ellipsis: fit.ellipsis,
        exact: Boolean(fit.exact),
      },
    }
    manifest.categories.push(entry)

    const fitNote = issue
      ? `  FIT: "${fit.text}" @ ${fit.size.toFixed(2)}` +
        (fit.shortened ? ' (shortened)' : '') +
        (fit.shrunk ? ' (shrunk)' : '') +
        (fit.ellipsis ? ' (ellipsis)' : '')
      : fit.exact
        ? '  (exact Coworking path)'
        : ''

    console.log(
      `${label} → ${slug}\n` +
        `  ${entry.files.tileSvg} / ${entry.files.tilePng2x} (${tilePngBytes} B)\n` +
        `  ${entry.files.barSvg} / ${entry.files.barPng2x} (${barPngBytes} B)${fitNote}`,
    )
  }

  manifest.fitIssues = fitIssues
  const manifestPath = path.join(OUT_DIR, 'manifest.json')
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  fileCount += 1

  console.log('\n--- Summary ---')
  console.log('Year:', year)
  console.log('Categories:', CATEGORIES.length)
  console.log('Files written:', fileCount, '(incl. manifest.json)')
  console.log('Fit issues:', fitIssues.length)
  if (fitIssues.length) {
    const longest = [...fitIssues].sort(
      (a, b) => b.label.length - a.label.length || a.label.localeCompare(b.label),
    )
    console.log('Longest categories needing shrink/shorten:')
    for (const row of longest) {
      console.log(
        `  - ${row.label} → "${row.displayText}" size=${row.size}` +
          (row.shortened ? ' shortened' : '') +
          (row.shrunk ? ' shrunk' : '') +
          (row.ellipsis ? ' ellipsis' : ''),
      )
    }
  }
  console.log('Manifest:', path.relative(ROOT, manifestPath))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
