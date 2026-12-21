import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { shouldSkipPinnedCapture } from './capture-directory-screenshots.mjs'

describe('shouldSkipPinnedCapture', () => {
  test('skips only when pinned === true and file exists', () => {
    expect(shouldSkipPinnedCapture({ pinned: true }, true)).toBe(true)
    expect(shouldSkipPinnedCapture({ pinned: true }, false)).toBe(false)
    expect(shouldSkipPinnedCapture({ pinned: false }, true)).toBe(false)
    expect(shouldSkipPinnedCapture({}, true)).toBe(false)
    expect(shouldSkipPinnedCapture(undefined, true)).toBe(false)
    expect(shouldSkipPinnedCapture({ pinned: true, file: '/x.webp' }, true)).toBe(true)
  })
})

describe('pinned refresh protection', () => {
  test('pinned entry is skipped on refresh and preserved (file + manifest fields)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dir-shot-pin-'))
    const outDir = path.join(root, 'shots')
    mkdirSync(outDir, { recursive: true })

    const listingId = '91942e0e-0ef3-4aad-b9a7-d38fd35e297b'
    const dest = path.join(outDir, `${listingId}.webp`)
    const originalBytes = Buffer.from('pinned-webp-bytes-do-not-overwrite')
    writeFileSync(dest, originalBytes)

    const capturedAt = '2026-12-21T14:00:00.000Z'
    const website = 'https://www.nomadcruise.com/?ref=7432&utm_source=aff'
    const manifest = {
      [listingId]: {
        file: `/images/directory-shots/${listingId}.webp`,
        capturedAt,
        website,
        pinned: true,
      },
    }
    const exclusions = {
      [listingId]: { reason: 'consent-wall', excludedAt: '2026-12-21T14:44:47.083Z' },
    }

    const refresh = true
    const retryExcluded = true
    const existingEntry = manifest[listingId]
    const destExists = existsSync(dest)

    // Mirrors captureOne early-exit under --refresh / --retry-excluded
    let status
    if (shouldSkipPinnedCapture(existingEntry, destExists)) {
      delete exclusions[listingId]
      status = 'skipped-pinned'
    } else if (exclusions[listingId] && !retryExcluded) {
      status = 'skipped-excluded'
    } else if (!refresh && destExists) {
      status = 'skipped'
    } else {
      status = 'would-recapture'
      writeFileSync(dest, Buffer.from('overwritten'))
      manifest[listingId] = {
        file: `/images/directory-shots/${listingId}.webp`,
        capturedAt: new Date().toISOString(),
        website,
      }
    }

    expect(status).toBe('skipped-pinned')
    expect(readFileSync(dest)).toEqual(originalBytes)
    expect(manifest[listingId]).toEqual({
      file: `/images/directory-shots/${listingId}.webp`,
      capturedAt,
      website,
      pinned: true,
    })
    expect(exclusions[listingId]).toBeUndefined()

    rmSync(root, { recursive: true, force: true })
  })

  test('unpinned entry is not protected and would refresh', () => {
    const entry = {
      file: '/images/directory-shots/abc.webp',
      capturedAt: '2026-12-21T14:00:00.000Z',
      website: 'https://example.com/',
    }
    expect(shouldSkipPinnedCapture(entry, true)).toBe(false)
  })
})
