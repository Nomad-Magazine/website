import { describe, expect, test } from 'bun:test'
import {
  ADD_LISTING_STEPS,
  addListingBoostNote,
  emptyAddListing,
  validateAddListing,
} from '../src/utils/directory-add-listing'
import {
  boostPlanAdminLabel,
  buildSmartSuiteApproveUpdate,
  buildSmartSuiteSubmissionNotes,
  isValidBoostPlan,
  mapListingToSmartSuiteFields,
  normalizeBoostPlan,
  requireSubmittedLogo,
  resolveBoostPlanForSave,
} from '../src/utils/directory-smartsuite-sync'
import { excludeOwnedLegacyClaimRows } from './directory-claim-rows.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const categories = ['Coliving', 'Coworking', 'eSim']
const valid = {
  ...emptyAddListing,
  title: 'Harbor Coliving',
  category: 'Coliving',
  website: 'harbor.example',
  description: 'Bright rooms and a shared workspace for remote workers.',
  contact_first_name: 'Ada',
  contact_last_name: 'Lovelace',
  boost: 'monthly',
}

describe('required logo validation', () => {
  test('logo step requires a logo', () => {
    expect(validateAddListing(valid, categories, 'logo', { hasLogo: false }).logo).toBe('Upload a logo to continue.')
    expect(validateAddListing(valid, categories, 'logo', { hasLogo: true })).toEqual({})
  })

  test('full validation rejects missing logo when hasLogo is checked', () => {
    expect(validateAddListing(valid, categories, undefined, { hasLogo: false }).logo).toBeTruthy()
    expect(validateAddListing(valid, categories, undefined, { hasLogo: true })).toEqual({})
  })

  test('server helper requires storage:// logo paths', () => {
    expect(requireSubmittedLogo('')).toBe('Upload a logo before submitting.')
    expect(requireSubmittedLogo('/images/directory-logos/abc.webp')).toBe('Upload a logo before submitting.')
    expect(requireSubmittedLogo('storage://')).toBe('Upload a logo before submitting.')
    expect(requireSubmittedLogo('storage://owner/logo.webp')).toBeNull()
  })
})

describe('boost plan persistence helpers', () => {
  test('only free|monthly|yearly are valid', () => {
    expect(isValidBoostPlan('free')).toBe(true)
    expect(isValidBoostPlan('monthly')).toBe(true)
    expect(isValidBoostPlan('yearly')).toBe(true)
    expect(isValidBoostPlan('lifetime')).toBe(false)
    expect(normalizeBoostPlan('YEARLY')).toBe('yearly')
    expect(normalizeBoostPlan('nope')).toBe('free')
  })

  test('admin label is human readable', () => {
    expect(boostPlanAdminLabel('free')).toBe('Free')
    expect(boostPlanAdminLabel('monthly')).toContain('€19')
    expect(boostPlanAdminLabel('yearly')).toContain('€190')
  })

  test('admin email note always includes the chosen plan', () => {
    expect(addListingBoostNote('free')).toContain('Standard listing')
    expect(addListingBoostNote('monthly')).toContain('Monthly Spotlight')
    expect(addListingBoostNote('yearly')).toContain('Annual Spotlight')
    expect(addListingBoostNote('monthly')).toContain('payment pending')
    expect(addListingBoostNote('monthly', 'paid')).toMatch(/\bpaid\b/)
  })

  test('preserves boost_plan on edit when p_boost_plan is omitted', () => {
    expect(resolveBoostPlanForSave(null, 'monthly', 'update')).toBe('monthly')
    expect(resolveBoostPlanForSave('', 'yearly', 'update')).toBe('yearly')
    expect(resolveBoostPlanForSave(undefined, 'monthly', 'update')).toBe('monthly')
    expect(resolveBoostPlanForSave('free', 'monthly', 'update')).toBe('free')
    expect(resolveBoostPlanForSave(null, null, 'insert')).toBe('free')
    expect(resolveBoostPlanForSave('yearly', null, 'insert')).toBe('yearly')
  })

  test('migration SQL preserves boost_plan on update and does not grant attach RPC to authenticated', () => {
    const sql = readFileSync(join(import.meta.dir, '../supabase/migrations/20261213000001_directory_boost_plan.sql'), 'utf8')
    expect(sql).toContain("add column if not exists boost_plan text not null default 'free'")
    expect(sql).toContain('p_boost_plan text default null')
    expect(sql).toContain('boost_plan=coalesce(plan, boost_plan)')
    expect(sql).toContain("coalesce(plan, 'free')")
    expect(sql).toContain('grant execute on function public.directory_save_listing')
    expect(sql).toContain('revoke all on function public.directory_save_listing')
    expect(sql).toContain('drop function if exists public.directory_attach_legacy_id')
    expect(sql).not.toMatch(/grant execute on function public\.directory_attach_legacy_id/)
  })
})

describe('legacy_id attach is service-role only', () => {
  test('API uses attachLegacyIdAsService, not an authenticated RPC', () => {
    const api = readFileSync(join(import.meta.dir, '../src/pages/api/directory-add-listing.ts'), 'utf8')
    expect(api).toContain('attachLegacyIdAsService')
    expect(api).not.toContain("rpc('directory_attach_legacy_id'")
    const publish = readFileSync(join(import.meta.dir, '../src/utils/directory-smartsuite-publish.ts'), 'utf8')
    expect(publish).toContain('serviceClient()')
    expect(publish).toContain('export async function attachLegacyIdAsService')
  })
})

describe('SmartSuite payload mapping', () => {
  test('submit maps unpublished fields including boost + newsletter notes', () => {
    const fields = mapListingToSmartSuiteFields({
      draft: {
        title: 'Harbor Coliving',
        description: 'Bright rooms',
        website: 'https://harbor.example',
        category: 'Coliving',
        location: 'Lisbon',
        special_offer: '10% off',
        image: 'storage://a/b.webp',
      },
      categoryValue: '46e2f0e9-76bf-4a13-ac13-be5f58a6e2e4',
      contactFirstName: 'Ada',
      contactLastName: 'Lovelace',
      email: 'ada@example.test',
      boostPlan: 'yearly',
      newsletterOptIn: true,
      published: false,
    })
    expect(fields.published).toBe(false)
    expect(fields.title).toBe('Harbor Coliving')
    expect(fields.website).toBe('https://harbor.example')
    expect(fields.categoryValue).toBe('46e2f0e9-76bf-4a13-ac13-be5f58a6e2e4')
    expect(fields.location).toBe('Lisbon')
    expect(fields.specialOffer).toBe('10% off')
    expect(fields.contactName).toBe('Ada Lovelace')
    expect(fields.email).toBe('ada@example.test')
    expect(fields.notes).toContain('Annual Spotlight')
    expect(fields.notes).toContain('Newsletter opt-in: yes')
  })

  test('approve update omits s099981076 notes so staff notes are not overwritten', () => {
    const fields = mapListingToSmartSuiteFields({
      draft: {
        title: 'Harbor Coliving',
        description: 'Bright rooms',
        website: 'https://harbor.example',
        category: 'Coliving',
        location: '',
        special_offer: '',
        image: 'storage://a/b.webp',
      },
      categoryValue: 'x',
      contactFirstName: 'Ada',
      contactLastName: 'Lovelace',
      email: 'ada@example.test',
      boostPlan: 'free',
      newsletterOptIn: false,
      published: true,
      source: 'console-admin-approve',
    })
    const update = buildSmartSuiteApproveUpdate(fields)
    expect(update.published).toBe(true)
    expect(update).not.toHaveProperty('notes')
    expect(JSON.stringify(update)).not.toContain('s099981076')
    expect(JSON.stringify(update)).not.toContain('console-admin-approve')

    const updateSource = readFileSync(join(import.meta.dir, '../src/utils/smartsuite-directory.ts'), 'utf8')
    const byIdStart = updateSource.indexOf('export async function updateListingById')
    const byIdEnd = updateSource.indexOf('export type DirectoryListingInput', byIdStart)
    const byIdBody = updateSource.slice(byIdStart, byIdEnd)
    expect(byIdBody).not.toMatch(/payload\.s099981076\s*=/)
    expect(byIdBody).not.toMatch(/s099981076:\s/)
  })

  test('notes helper stays stable', () => {
    expect(buildSmartSuiteSubmissionNotes({ boostPlan: 'free', newsletterOptIn: false })).toBe(
      'Submitted via nomad-directory-add. Spotlight plan: Free. Newsletter opt-in: no.',
    )
  })
})

describe('directory-submission redirect target', () => {
  test('directory-submission redirects new listings to nomad-directory-add', () => {
    const source = readFileSync(join(import.meta.dir, '../src/pages/console/directory-submission.astro'), 'utf8')
    expect(source).toContain("Astro.redirect('/nomad-directory-add/', 302)")
    expect(source).toContain('if (!requested)')
  })

  test('console create links point at nomad-directory-add', () => {
    const index = readFileSync(join(import.meta.dir, '../src/pages/console/index.astro'), 'utf8')
    const layout = readFileSync(join(import.meta.dir, '../src/layouts/console/ConsoleLayout.astro'), 'utf8')
    expect(index).toContain('href="/nomad-directory-add/"')
    expect(index).toContain('Create your first listing')
    expect(index).not.toContain('/console/directory-submission/?new=1')
    expect(layout).toContain("href: '/nomad-directory-add/'")
  })

  test('wizard steps still end with verify', () => {
    expect(ADD_LISTING_STEPS.map((step) => step.id)).toEqual([
      'intro',
      'business',
      'about',
      'logo',
      'featured',
      'boost',
      'verify',
    ])
  })
})

describe('logo upload control markup', () => {
  const page = readFileSync(join(import.meta.dir, '../src/pages/nomad-directory-add.astro'), 'utf8')
  const logoStep = page.slice(page.indexOf('data-step="logo"'), page.indexOf('data-step="boost"'))

  test('file input is a full-size opacity-0 overlay, not sr-only clipped', () => {
    expect(logoStep).toContain('id="logo"')
    expect(logoStep).toMatch(/class="[^"]*absolute inset-0[^"]*opacity-0/)
    expect(logoStep).not.toMatch(/id="logo"[^>]*class="[^"]*sr-only/)
    expect(logoStep).not.toMatch(/class="sr-only"[^>]*id="logo"/)
  })

  test('preview square and choose control both target the logo input', () => {
    expect(logoStep).toContain('for="logo"')
    expect(logoStep).toContain('id="logo-preview"')
    expect(logoStep).toContain('focus-within:ring-2')
  })

  test('fallback mailto is shown for upload trouble', () => {
    expect(logoStep).toContain('id="logo-fallback"')
    expect(logoStep).toContain('mailto:hey@nomad-magazine.com')
    expect(logoStep).toContain('Trouble uploading?')
  })

  test('paste-link option sits alongside file upload', () => {
    expect(logoStep).toContain('id="logo-url"')
    expect(logoStep).toContain('id="logo-url-apply"')
    expect(logoStep).toContain('Or paste a logo link')
    expect(logoStep).toContain('paste a link to one')
  })
})

describe('claim import safety for owned legacy_id', () => {
  test('excludes rows already owned in directory_managed_listings', () => {
    const rows = [
      { legacy_id: 'ss-owned', contact_email: 'a@example.test' },
      { legacy_id: 'ss-free', contact_email: 'b@example.test' },
    ]
    const filtered = excludeOwnedLegacyClaimRows(rows, ['ss-owned'])
    expect(filtered).toEqual([{ legacy_id: 'ss-free', contact_email: 'b@example.test' }])
  })

  test('keeps all rows when nothing is owned', () => {
    const rows = [{ legacy_id: 'a' }, { legacy_id: 'b' }]
    expect(excludeOwnedLegacyClaimRows(rows, [])).toEqual(rows)
  })
})
