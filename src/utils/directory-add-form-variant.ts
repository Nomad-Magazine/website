/**
 * 50/50 A/B assignment for /nomad-directory-add/ layout.
 * Persist in localStorage; allow ?form_variant= for QA / screenshots.
 */

import {
  ADD_LISTING_STEPS,
  ADD_LISTING_STEPS_NO_FEATURED,
  ADD_LISTING_STEPS_SINGLE_PAGE,
  ADD_LISTING_STEPS_SINGLE_PAGE_NO_FEATURED,
  type AddListingStepId,
} from './directory-add-listing'

export type DirectoryAddFormVariant = 'multi_step' | 'single_page'

export const DIRECTORY_ADD_FORM_VARIANT_STORAGE_KEY = 'nomad-directory-add-form-variant'
export const DIRECTORY_ADD_FORM_VARIANT_QUERY = 'form_variant'

export const DIRECTORY_ADD_FORM_VARIANTS = ['multi_step', 'single_page'] as const

export function isDirectoryAddFormVariant(value: unknown): value is DirectoryAddFormVariant {
  return value === 'multi_step' || value === 'single_page'
}

/** Parse override from a query string (or full search like `?form_variant=single_page`). */
export function parseDirectoryAddFormVariantParam(
  search: string | URLSearchParams | null | undefined,
): DirectoryAddFormVariant | null {
  if (!search) return null
  const params = typeof search === 'string' ? new URLSearchParams(search.startsWith('?') ? search : `?${search}`) : search
  const raw = params.get(DIRECTORY_ADD_FORM_VARIANT_QUERY)
  return isDirectoryAddFormVariant(raw) ? raw : null
}

/** 50/50 coin flip — injectable RNG for tests. */
export function pickDirectoryAddFormVariant(random: () => number = Math.random): DirectoryAddFormVariant {
  return random() < 0.5 ? 'multi_step' : 'single_page'
}

/**
 * Resolve variant: query override → stored → new 50/50 assignment.
 * When `persist` is true (browser), writes the chosen value to localStorage.
 */
export function resolveDirectoryAddFormVariant(options: {
  search?: string | URLSearchParams | null
  stored?: string | null
  random?: () => number
  persist?: (variant: DirectoryAddFormVariant) => void
}): DirectoryAddFormVariant {
  const fromQuery = parseDirectoryAddFormVariantParam(options.search)
  if (fromQuery) {
    options.persist?.(fromQuery)
    return fromQuery
  }
  if (isDirectoryAddFormVariant(options.stored)) return options.stored
  const picked = pickDirectoryAddFormVariant(options.random)
  options.persist?.(picked)
  return picked
}

/** Browser helper: read/write localStorage and optionally keep the query param for sharing. */
export function assignDirectoryAddFormVariantFromWindow(
  win: Pick<Window, 'localStorage' | 'location'> = window,
): DirectoryAddFormVariant {
  let stored: string | null = null
  try {
    stored = win.localStorage.getItem(DIRECTORY_ADD_FORM_VARIANT_STORAGE_KEY)
  } catch {
    stored = null
  }
  return resolveDirectoryAddFormVariant({
    search: win.location.search,
    stored,
    persist: (variant) => {
      try {
        win.localStorage.setItem(DIRECTORY_ADD_FORM_VARIANT_STORAGE_KEY, variant)
      } catch {
        /* Private mode: assignment lives only in this tab. */
      }
    },
  })
}

/**
 * Steps for the active form variant.
 * When Test 5 (`includeFeaturedStep`) is off, omit the Featured Profile add-on step
 * so the flow matches main / Test 4.
 */
export function addListingStepsForVariant(
  variant: DirectoryAddFormVariant,
  options: { includeFeaturedStep?: boolean } = {},
) {
  const withFeatured = options.includeFeaturedStep === true
  if (variant === 'single_page') {
    return withFeatured ? ADD_LISTING_STEPS_SINGLE_PAGE : ADD_LISTING_STEPS_SINGLE_PAGE_NO_FEATURED
  }
  return withFeatured ? ADD_LISTING_STEPS : ADD_LISTING_STEPS_NO_FEATURED
}

/** Sections shown when the single-page “details” step is active. */
export const SINGLE_PAGE_DETAIL_SECTION_IDS = ['business', 'about', 'logo'] as const

export function sectionsVisibleForStep(
  stepId: AddListingStepId,
  variant: DirectoryAddFormVariant,
): readonly string[] {
  if (variant === 'single_page' && stepId === 'details') return SINGLE_PAGE_DETAIL_SECTION_IDS
  return [stepId]
}
