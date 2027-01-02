import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

describe('console Sponsored Spotlight offer', () => {
  const boostPage = readFileSync(join(root, 'src/pages/console/boost.astro'), 'utf8')
  const addPage = readFileSync(join(root, 'src/pages/nomad-directory-add.astro'), 'utf8')
  const offer = readFileSync(join(root, 'src/components/DirectoryBoostOffer.astro'), 'utf8')
  const cards = readFileSync(join(root, 'src/components/DirectoryBoostPlanCards.astro'), 'utf8')

  test('console and add-listing both use the shared DirectoryBoostOffer', () => {
    expect(boostPage).toContain("import DirectoryBoostOffer from '~/components/DirectoryBoostOffer.astro'")
    expect(addPage).toContain("import DirectoryBoostOffer from '~/components/DirectoryBoostOffer.astro'")
    expect(boostPage).toContain('includeFree={false}')
    expect(addPage).toContain('includeFree={true}')
  })

  test('shared offer pulls ADD_LISTING_BOOST copy and plan cards', () => {
    expect(offer).toContain('ADD_LISTING_BOOST_HEADING')
    expect(offer).toContain('ADD_LISTING_BOOST_SUBLINE')
    expect(offer).toContain('ADD_LISTING_BOOST_BENEFITS')
    expect(offer).toContain('DirectoryBoostPlanCards')
    expect(offer).toContain('SponsoredHighlightPlacementPreviews')
    expect(cards).toContain('ADD_LISTING_BOOST_PLANS')
    expect(cards).toContain('monthlyPlan.label')
    expect(cards).toContain('yearlyPlan.savingsBadge')
  })

  test('console drops the old pitch and empty-state wording', () => {
    expect(boostPage).not.toContain('Get guaranteed directory visibility')
    expect(boostPage).not.toContain('Publish a listing first')
    expect(boostPage).not.toContain('eligible listings still need a website screenshot')
    expect(boostPage).not.toContain('still needed before this listing can appear in Spotlight')
    expect(boostPage).toContain('Spotlight can still go live with your logo and short description')
    expect(boostPage).not.toMatch(/guaranteed/i)
    expect(boostPage).toContain('Continue to secure payment')
    expect(boostPage).toContain('ADD_LISTING_BOOST_PENDING_ACTIVATION_NOTE')
    expect(boostPage).toContain('CONSOLE_BOOST_ADD_LISTING_HREF')
    expect(boostPage).toContain('CONSOLE_BOOST_SOLD_OUT_COPY')
    expect(boostPage).toContain('listingVisibleOnConsoleBoost')
  })

  test('console sold-out copy points to waitlist email, not submit-free', () => {
    const listing = readFileSync(join(root, 'src/utils/directory-add-listing.ts'), 'utf8')
    expect(listing).toContain('CONSOLE_BOOST_SOLD_OUT_COPY')
    expect(listing).toContain("we'll email you when one opens")
    expect(listing).toContain("FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY")
    expect(listing).toMatch(/FEATURE_YOUR_BUSINESS_SOLD_OUT_COPY[\s\S]*A waitlist is open/)
    expect(listing).toContain(
      "ADD_LISTING_BOOST_SOLD_OUT_COPY =\n  'All 4 Spotlight spots are taken. Continue with a standard listing.'",
    )
  })

  test('checkout API relies on listingEligibleForBoostCheckout for hidden/rejected', () => {
    const checkout = readFileSync(join(root, 'src/pages/api/directory-sponsorship-checkout.ts'), 'utf8')
    expect(checkout).toContain('listingEligibleForBoostCheckout')
    expect(checkout).not.toContain("if (listing?.owner_hidden) return json({ error: 'Hidden listings cannot be sponsored.' }")
  })
})
