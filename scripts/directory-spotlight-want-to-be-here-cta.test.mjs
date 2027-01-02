import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const spotlight = readFileSync(join(root, 'src/components/DirectorySpotlightRow.astro'), 'utf8')

describe('directory spotlight “I want to be here” CTA card', () => {
  test('renders playful end-of-carousel CTA with tracking and a11y', () => {
    expect(spotlight).toContain('renderWantToBeHereCard')
    expect(spotlight).toContain('data-spotlight-cta="want-to-be-here"')
    expect(spotlight).toContain('I want to be here')
    expect(spotlight).toContain('This spot is looking for a great project. Could be yours.')
    expect(spotlight).toContain('Show me how →')
    expect(spotlight).toContain('Your screenshot here')
    expect(spotlight).toContain('href="/feature-your-business/"')
    expect(spotlight).toContain('data-track-placement="directory spotlight"')
    expect(spotlight).toContain('data-track-label="I want to be here"')
    expect(spotlight).toContain(
      'aria-label="I want to be here — show how to get your business featured in the directory spotlight"',
    )
    expect(spotlight).toContain('if (payload.scrollStrip) cards.push(renderWantToBeHereCard(true))')
  })

  test('copy avoids boost / traffic / ranking / indexing promises', () => {
    const ctaBlock = spotlight.slice(
      spotlight.indexOf('function renderWantToBeHereCard'),
      spotlight.indexOf('function renderCard'),
    )
    expect(ctaBlock.toLowerCase()).not.toContain('boost')
    expect(ctaBlock.toLowerCase()).not.toContain('traffic')
    expect(ctaBlock.toLowerCase()).not.toContain('ranking')
    expect(ctaBlock.toLowerCase()).not.toContain('indexing')
    expect(ctaBlock).toContain('Get Featured')
    expect(ctaBlock).toContain('Spotlight')
  })
})
