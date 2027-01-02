import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const spotlight = readFileSync(join(root, 'src/components/DirectorySpotlightRow.astro'), 'utf8')

function collectBuildText(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      collectBuildText(full, out)
      continue
    }
    if (!/\.(css|js|mjs)$/.test(name)) continue
    out.push(readFileSync(full, 'utf8'))
  }
  return out
}

describe('directory spotlight “I want to be here” CTA card', () => {
  test('renders playful end-of-carousel CTA with tracking and a11y', () => {
    expect(spotlight).toContain('renderWantToBeHereCard')
    expect(spotlight).toContain('data-spotlight-cta="want-to-be-here"')
    expect(spotlight).toContain('>I want to be here!</h3>')
    expect(spotlight).not.toContain('🙋 I want to be here!')
    expect(spotlight).toContain(
      'Put your logo and project at the front of the Spotlight on our homepage and directory.',
    )
    expect(spotlight).toContain('SPOTLIGHT_WANT_TO_BE_HERE_BODY')
    expect(spotlight).not.toContain('This seat has a great view')
    expect(spotlight).toContain('Show me how →')
    expect(spotlight).toContain('bg-[#171817]')
    expect(spotlight).toContain('text-[#FACC15]')
    expect(spotlight).toContain('rounded-lg bg-[#171817]')
    expect(spotlight).toContain('Pick me!')
    expect(spotlight).toContain('directory-spotlight-cta-doodle')
    expect(spotlight).toContain('href="/feature-your-business/"')
    expect(spotlight).toContain('data-track-placement="directory spotlight"')
    expect(spotlight).toContain('data-track-label="I want to be here"')
    expect(spotlight).toContain(
      'aria-label="I want to be here — show how to get your business featured in the directory spotlight"',
    )
    expect(spotlight).toContain('if (payload.scrollStrip)')
    expect(spotlight).toContain('renderWantToBeHereCard(')
    expect(spotlight).toContain('payload.wantToBeHereBody')
    expect(spotlight).toContain('bg-[#FACC15]')
    expect(spotlight).toContain('text-[#171817]')
    expect(spotlight).toContain('<div role="listitem"')
    expect(spotlight).toContain('h-[9.5rem]')
    expect(spotlight).toContain('fill="#171817"')
    expect(spotlight).toContain('fill="#F59E0B"')
    expect(spotlight).toContain('y="4"')
  })

  test('CTA hover/focus styles are :global so injected markup can match them', () => {
    expect(spotlight).toContain(':global(.directory-spotlight-cta)')
    expect(spotlight).toContain(':global(.directory-spotlight-cta:hover)')
    expect(spotlight).toContain(':global(.directory-spotlight-cta:focus-visible)')
    expect(spotlight).toContain(':global(.directory-spotlight-cta:hover .directory-spotlight-cta-doodle)')
    expect(spotlight).toContain('prefers-reduced-motion: no-preference')
    expect(spotlight).toContain('outline: 2px solid #fff')
    expect(spotlight).toContain('outline-offset: 2px')
    expect(spotlight).toContain('directory-spotlight-cta-wiggle')
    const styleBlock = spotlight.slice(spotlight.lastIndexOf('<style>'), spotlight.lastIndexOf('</style>'))
    expect(styleBlock).toMatch(/:global\(\.directory-spotlight-cta:hover\)/)
  })

  test('built output emits unscoped .directory-spotlight-cta:hover (when dist exists)', () => {
    const distRoot = join(root, 'dist')
    if (!existsSync(distRoot)) {
      expect(spotlight).toContain(':global(.directory-spotlight-cta:hover)')
      return
    }
    // Cloudflare SSR inlines Astro <style> into server chunks (not always separate client CSS).
    const built = collectBuildText(distRoot).join('\n')
    expect(built).toMatch(/\.directory-spotlight-cta:hover\b/)
    expect(built).not.toMatch(/\.directory-spotlight-cta\[data-astro-[^\]]+\]:hover/)
    expect(built).toMatch(/\.directory-spotlight-cta:focus-visible\b/)
    expect(built).toMatch(/outline:\s*2px\s+solid\s+#fff/i)
  })

  test('copy avoids boost / traffic / ranking / indexing promises and upload-field vibes', () => {
    const ctaBlock = spotlight.slice(
      spotlight.indexOf('function renderWantToBeHereCard'),
      spotlight.indexOf('function renderCard'),
    )
    expect(ctaBlock.toLowerCase()).not.toContain('boost')
    expect(ctaBlock.toLowerCase()).not.toContain('traffic')
    expect(ctaBlock.toLowerCase()).not.toContain('ranking')
    expect(ctaBlock.toLowerCase()).not.toContain('indexing')
    expect(ctaBlock.toLowerCase()).not.toContain('your screenshot here')
    expect(ctaBlock).toContain('Pick me!')
    expect(ctaBlock).toContain('Put your logo and project at the front of the Spotlight')
  })
})
