import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ADD_LISTING_BOOST_HEADING } from '../src/utils/directory-add-listing'

const page = readFileSync(join(import.meta.dir, '../src/pages/nomad-directory-add.astro'), 'utf8')

describe('add-listing personalised step titles', () => {
  test('business, about, logo, and verify use personal question titles', () => {
    expect(page).toContain("What's your company called?")
    expect(page).toContain('And where can nomads find you online?')
    expect(page).toContain('How would you describe it to a nomad?')
    expect(page).toContain("Where you're based, and any special offer for our readers.")
    expect(page).toContain('What should we show as your logo?')
    expect(page).toContain("What's your contact email?")
    expect(page).toContain("Last step — we'll send a code so we know it's you.")
    expect(page).toContain("Last step — we'll send a code so we know it's you, then you can pay with Stripe.")
    expect(page).toContain('Any special offer for our readers?')
    expect(page).toContain('(optional)')
    expect(page).toContain('Exclusive discount or offer for Nomad Magazine readers?')
  })

  test('does not keep the old statement-style step titles', () => {
    expect(page).not.toContain('>Your business</h2>')
    expect(page).not.toContain('>Tell nomads about it</h2>')
    expect(page).not.toContain('>Add your logo</h2>')
    expect(page).not.toContain('>Verify your email</h2>')
    expect(page).not.toContain("Last step. We'll email a 6-digit code")
  })

  test('Spotlight promote heading is value-first and avoids promise language', () => {
    expect(ADD_LISTING_BOOST_HEADING).toBe('Skip the scroll: take one of 4 Spotlight spots')
    expect(page).toContain('DirectoryBoostOffer')
    // Publish-fee notice may say "no guaranteed … ranking" (honest disclaimer). Spotlight offer must not promise those.
    const withoutFeeNotice = page
      .replace(/<aside[\s\S]*?data-publish-fee-notice[\s\S]*?<\/aside>/g, '')
      .replace(/PUBLISH_FEE_COPY[\s\S]*?heroGated[^}]*}[^}]*}[^}]*}/g, '')
      .replace(/feeUiCopy\.noticeShort[\s\S]*?indexing\.`/g, '')
      .replace(/No guaranteed traffic, ranking, or indexing\./g, '')
      .replace(/function updatePublishFeeUi\([\s\S]*?^  \}/m, '')
    expect(withoutFeeNotice).not.toMatch(/guaranteed|dofollow|ranking/i)
  })
})
