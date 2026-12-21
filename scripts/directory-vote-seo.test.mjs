import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const directoryVote = readFileSync(join(root, 'src/components/DirectoryVote.astro'), 'utf8')
const robotsTxt = readFileSync(join(root, 'public/robots.txt'), 'utf8')
const seo = readFileSync(join(root, 'src/components/SEO.astro'), 'utf8')
const votePage = readFileSync(join(root, 'src/pages/nomad_directory/vote.astro'), 'utf8')

describe('directory vote SEO crawl controls', () => {
  test('DirectoryVote.astro vote links include rel="nofollow"', () => {
    const upvoteAnchor = directoryVote.match(/<a\b[^>]*\bdata-upvote=\{id\}[^>]*>/)
    expect(upvoteAnchor).not.toBeNull()
    expect(upvoteAnchor?.[0]).toMatch(/\brel=["'][^"']*\bnofollow\b[^"']*["']/)
  })

  test('robots.txt disallows /nomad_directory/vote/', () => {
    expect(robotsTxt).toMatch(/User-agent:\s*\*/)
    expect(robotsTxt).toContain('Disallow: /nomad_directory/vote/')
  })

  test('SEO.astro omits canonical when effectiveNoIndex is true', () => {
    expect(seo).toContain('const effectiveNoIndex = noIndex || !isSearchLandingPage(Astro.url.pathname)')
    expect(seo).toContain('{!effectiveNoIndex && <link rel="canonical" href={canonicalUrl} />}')
    expect(seo).not.toMatch(/^\s*<link rel="canonical" href=\{canonicalUrl\} \/>/m)
  })

  test('SEO.astro keeps canonical on indexable pages via effectiveNoIndex gate', () => {
    expect(seo).toContain('<meta name="robots" content={effectiveNoIndex ? "noindex, nofollow" : "index, follow"} />')
    expect(seo).toMatch(/!effectiveNoIndex && <link rel="canonical"/)
  })

  test('vote.astro relies on SEO meta robots without X-Robots-Tag header', () => {
    expect(votePage).toContain('noIndex: true')
    expect(votePage).not.toContain('X-Robots-Tag')
    expect(seo).toContain('<meta name="robots" content={effectiveNoIndex ? "noindex, nofollow" : "index, follow"} />')
  })
})
