import { describe, expect, test } from 'bun:test'
import {
  ADD_LISTING_STEPS,
  ADD_LISTING_STEPS_SINGLE_PAGE,
  validateAddListing,
  emptyAddListing,
} from '../src/utils/directory-add-listing'
import {
  addListingStepsForVariant,
  isDirectoryAddFormVariant,
  parseDirectoryAddFormVariantParam,
  pickDirectoryAddFormVariant,
  resolveDirectoryAddFormVariant,
  sectionsVisibleForStep,
} from '../src/utils/directory-add-form-variant'

const categories = ['Coliving', 'Coworking']

describe('directory add form variant', () => {
  test('recognises valid variant ids', () => {
    expect(isDirectoryAddFormVariant('multi_step')).toBe(true)
    expect(isDirectoryAddFormVariant('single_page')).toBe(true)
    expect(isDirectoryAddFormVariant('other')).toBe(false)
  })

  test('parses query override', () => {
    expect(parseDirectoryAddFormVariantParam('?form_variant=single_page')).toBe('single_page')
    expect(parseDirectoryAddFormVariantParam('form_variant=multi_step')).toBe('multi_step')
    expect(parseDirectoryAddFormVariantParam('?form_variant=nope')).toBeNull()
  })

  test('50/50 pick uses RNG threshold', () => {
    expect(pickDirectoryAddFormVariant(() => 0.49)).toBe('multi_step')
    expect(pickDirectoryAddFormVariant(() => 0.5)).toBe('single_page')
  })

  test('resolve prefers query, then stored, then random; can persist', () => {
    const persisted = []
    expect(
      resolveDirectoryAddFormVariant({
        search: '?form_variant=single_page',
        stored: 'multi_step',
        persist: (v) => persisted.push(v),
      }),
    ).toBe('single_page')
    expect(persisted).toEqual(['single_page'])

    expect(
      resolveDirectoryAddFormVariant({
        search: '',
        stored: 'multi_step',
        random: () => 0.9,
      }),
    ).toBe('multi_step')

    expect(
      resolveDirectoryAddFormVariant({
        search: '',
        stored: null,
        random: () => 0.9,
        persist: (v) => persisted.push(v),
      }),
    ).toBe('single_page')
  })

  test('variant step lists keep control order and single-page reorder', () => {
    // Default (Test 4 / tiers off): Overview intro, no Featured step (= main).
    expect(addListingStepsForVariant('multi_step').map((s) => s.id)).toEqual([
      'intro',
      'business',
      'about',
      'logo',
      'boost',
      'verify',
    ])
    expect(addListingStepsForVariant('single_page').map((s) => s.id)).toEqual([
      'intro',
      'details',
      'verify',
      'boost',
    ])
    // Test 5: include Featured Profile add-on step.
    expect(addListingStepsForVariant('multi_step', { includeFeaturedStep: true }).map((s) => s.id)).toEqual(
      ADD_LISTING_STEPS.map((s) => s.id),
    )
    expect(addListingStepsForVariant('single_page', { includeFeaturedStep: true }).map((s) => s.id)).toEqual(
      ADD_LISTING_STEPS_SINGLE_PAGE.map((s) => s.id),
    )
    expect(ADD_LISTING_STEPS.map((s) => s.id)).toEqual([
      'intro',
      'business',
      'about',
      'logo',
      'featured',
      'boost',
      'verify',
    ])
    expect(ADD_LISTING_STEPS_SINGLE_PAGE.map((s) => s.id)).toEqual([
      'intro',
      'details',
      'featured',
      'verify',
      'boost',
    ])
    expect(ADD_LISTING_STEPS.find((s) => s.id === 'boost')?.label).toBe('Promote')
    expect(ADD_LISTING_STEPS_SINGLE_PAGE.find((s) => s.id === 'boost')?.label).toBe('Promote')
    expect(ADD_LISTING_STEPS[0].id).toBe('intro')
  })

  test('single-page details step shows business+about+logo sections', () => {
    expect(sectionsVisibleForStep('details', 'single_page')).toEqual(['business', 'about', 'logo'])
    expect(sectionsVisibleForStep('verify', 'single_page')).toEqual(['verify'])
    expect(sectionsVisibleForStep('business', 'multi_step')).toEqual(['business'])
  })

  test('details step validates listing fields including logo', () => {
    const values = {
      ...emptyAddListing,
      title: 'Harbor',
      category: 'Coliving',
      website: 'harbor.example',
      description: 'Bright rooms for remote workers.',
    }
    expect(validateAddListing(values, categories, 'details', { hasLogo: false }).logo).toMatch(/logo/i)
    expect(Object.keys(validateAddListing(values, categories, 'details', { hasLogo: true }))).toEqual([])
  })
})
