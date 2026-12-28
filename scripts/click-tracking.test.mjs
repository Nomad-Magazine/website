import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanLabel, describeDestination, MAX_LABEL_LENGTH } from '../src/utils/click-tracking'

const root = join(import.meta.dir, '..')

const page = 'https://nomad-magazine.com/nomad_directory/?utm=x'

describe('cleanLabel', () => {
  test('trims and collapses whitespace', () => {
    expect(cleanLabel('  Edit \n   listing  ')).toBe('Edit listing')
  })
  test('masks email addresses', () => {
    expect(cleanLabel('Write to lera@nomadgossip.com now')).toBe('Write to [email] now')
  })
  test('shortens long labels', () => {
    const out = cleanLabel('x'.repeat(200))
    expect(out.length).toBe(MAX_LABEL_LENGTH)
    expect(out.endsWith('…')).toBe(true)
  })
  test('handles empty input', () => {
    expect(cleanLabel(null)).toBe('')
    expect(cleanLabel(undefined)).toBe('')
  })
})

describe('describeDestination', () => {
  test('internal links lose query string and hash', () => {
    expect(describeDestination('/nomad-directory-edit/?error=a&token_hash=secret#access_token=1', page)).toEqual({
      destination: '/nomad-directory-edit/',
      type: 'internal_link',
    })
  })
  test('external links keep only origin and path', () => {
    expect(describeDestination('https://app.smartsuite.com/form/abc?prefill_Email=a@b.co#x', page)).toEqual({
      destination: 'https://app.smartsuite.com/form/abc',
      type: 'external_link',
    })
  })
  test('same-page anchors', () => {
    expect(describeDestination('#faq', page)).toEqual({ destination: '/nomad_directory/', type: 'anchor' })
  })
  test('mailto and tel never include the address or number', () => {
    expect(describeDestination('mailto:lera@nomadgossip.com?subject=Hi', page)).toEqual({ destination: 'mailto:', type: 'email_link' })
    expect(describeDestination('tel:+351123456789', page)).toEqual({ destination: 'tel:', type: 'phone_link' })
  })
  test('buttons and unsafe schemes have no destination', () => {
    expect(describeDestination(null, page)).toEqual({ destination: '', type: 'button' })
    expect(describeDestination('javascript:alert(1)', page)).toEqual({ destination: '', type: 'button' })
  })
})

describe('directory sidebar category tracking labels', () => {
  test('directory pages set data-track-label on category links', () => {
    const index = readFileSync(join(root, 'src/pages/nomad_directory/index.astro'), 'utf8')
    const slug = readFileSync(join(root, 'src/pages/nomad_directory/[slug].astro'), 'utf8')
    expect(index).toContain('data-track-label={cat}')
    expect(index).toContain('link.dataset.trackLabel = cat')
    expect(slug).toContain('data-track-label={cat}')
  })

  test('click tracking prefers primary span over concatenated count text', () => {
    const src = readFileSync(join(root, 'src/utils/click-tracking.ts'), 'utf8')
    expect(src).toContain(':scope > span:not(.cat-count):not([aria-hidden="true"])')
    expect(src).toContain('data-track-label')
  })
})
