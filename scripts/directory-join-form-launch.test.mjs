import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { directoryJoinFormUrl, DIRECTORY_JOIN_FORM_PATH } from '../src/const/directoryJoinForm.ts'

const root = join(import.meta.dir, '..')
const smartSuiteJoinFormUrl =
  'https://form.smartsuite.com/s4tmc086/8sFlvrVlDC?redirect=https%3A%2F%2Fnomad-magazine.com%2Fnomad-directory-confirmation%2F'

const filesThatMustNotContainJoinForm = [
  'src/const/directoryJoinForm.ts',
  'src/pages/partnerships.astro',
  'src/pages/partners.astro',
  'src/content/blog/common-digital-nomad-visa-questions-answered.md',
  'public/_redirects',
  'src/components/ListYourProjectFooter.astro',
  'src/components/DirectoryJoinDatabaseLink.astro',
  'src/pages/nomad-directory-edit.astro',
]

describe('directory join form launch', () => {
  test('join-form constant equals /nomad-directory-add/', () => {
    expect(DIRECTORY_JOIN_FORM_PATH).toBe('/nomad-directory-add/')
    expect(directoryJoinFormUrl()).toBe('/nomad-directory-add/')
    expect(directoryJoinFormUrl('https://nomad-magazine.com/')).toBe('/nomad-directory-add/')
  })

  test('listed files no longer contain the SmartSuite join-form URL', () => {
    for (const relative of filesThatMustNotContainJoinForm) {
      const source = readFileSync(join(root, relative), 'utf8')
      expect(source.includes(smartSuiteJoinFormUrl), relative).toBe(false)
      expect(source.includes('8sFlvrVlDC'), relative).toBe(false)
    }
  })

  test('redirects and hard-coded CTAs point at /nomad-directory-add/', () => {
    const redirects = readFileSync(join(root, 'public/_redirects'), 'utf8')
    for (const path of ['/feature-request', '/feature-request/', '/get-featured', '/get-featured/', '/submit-project', '/submit-project/']) {
      expect(redirects).toContain(`${path} /nomad-directory-add/ 301`)
    }

    expect(readFileSync(join(root, 'src/pages/partners.astro'), 'utf8')).toContain('href="/nomad-directory-add/"')
    expect(readFileSync(join(root, 'src/pages/partnerships.astro'), 'utf8')).toContain("ctaUrl: '/nomad-directory-add/'")
    expect(readFileSync(join(root, 'src/pages/partnerships.astro'), 'utf8')).toContain('href="/nomad-directory-add/"')
    expect(readFileSync(join(root, 'src/content/blog/common-digital-nomad-visa-questions-answered.md'), 'utf8')).toContain(
      '](/nomad-directory-add/)',
    )
  })

  test('add-listing page is indexable and sitemap-eligible', () => {
    const page = readFileSync(join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
    expect(page).not.toContain('noIndex: true')
    expect(page).toContain("canonical: 'https://nomad-magazine.com/nomad-directory-add/'")
    expect(page).not.toContain('Not linked anywhere yet')

    const searchIndex = readFileSync(join(root, 'src/utils/search-index.mjs'), 'utf8')
    expect(searchIndex.includes("'/nomad-directory-add/'")).toBe(false)

    const astroConfig = readFileSync(join(root, 'astro.config.mjs'), 'utf8')
    expect(astroConfig).toContain('`${site}/nomad-directory-add/`')
  })
})
