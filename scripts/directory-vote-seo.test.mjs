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

  test('SEO.astro always emits canonical for seo-checker compliance', () => {
    expect(seo).toMatch(/^\s*<link rel="canonical" href=\{canonicalUrl\} \/>/m)
    expect(seo).not.toContain('{!effectiveNoIndex && <link rel="canonical" href={canonicalUrl} />}')
  })

  test('SEO.astro gates robots meta with effectiveNoIndex without duplicating tags', () => {
    expect(seo).toContain('const effectiveNoIndex = noIndex || !isSearchLandingPage(Astro.url.pathname)')
    expect(seo).toContain('<meta name="robots" content={effectiveNoIndex ? "noindex, nofollow" : "index, follow"} />')
    expect(seo.match(/<meta name="robots"/g)?.length).toBe(1)
  })

  test('vote.astro keeps noIndex, skips X-Robots-Tag, and does not self-canonicalize', () => {
    expect(votePage).toContain('noIndex: true')
    expect(votePage).not.toContain('X-Robots-Tag')
    expect(votePage).not.toContain("canonical: 'https://nomad-magazine.com/nomad_directory/vote/'")
    expect(votePage).toContain("canonical: 'https://nomad-magazine.com/nomad_directory/'")
  })
})
