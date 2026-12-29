import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { consoleGtagPageFields } from '../src/utils/console-ga4.ts'

describe('console GA4 page fields', () => {
  test('strips query strings but keeps path and hash', () => {
    expect(
      consoleGtagPageFields(
        'https://nomad-magazine.com/console/badges/?token=secret&email=a@b.com#featured',
      ),
    ).toEqual({
      page_path: '/console/badges/#featured',
      page_location: 'https://nomad-magazine.com/console/badges/#featured',
    })
  })

  test('strips codes from login return URLs', () => {
    expect(
      consoleGtagPageFields('http://127.0.0.1:3000/console/?code=fixture&next=%2Fconsole%2F'),
    ).toEqual({
      page_path: '/console/',
      page_location: 'http://127.0.0.1:3000/console/',
    })
  })

  test('ConsoleLayout configures gtag without query strings', () => {
    const layout = readFileSync('src/layouts/console/ConsoleLayout.astro', 'utf8')
    expect(layout).toContain("location.pathname + (location.hash || '')")
    expect(layout).toContain('page_location: location.origin + path')
    expect(layout).toContain("gtag('config', 'G-XZWKPJVBR7', fields)")
  })
})
