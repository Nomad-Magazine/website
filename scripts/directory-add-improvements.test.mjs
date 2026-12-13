import { describe, expect, test } from 'bun:test'
import {
  ADD_LISTING_STEPS,
  addListingBoostNote,
  emptyAddListing,
  validateAddListing,
} from '../src/utils/directory-add-listing'
import {
  boostPlanAdminLabel,
  buildSmartSuiteSubmissionNotes,
  isValidBoostPlan,
  mapListingToSmartSuiteFields,
  normalizeBoostPlan,
  requireSubmittedLogo,
  smartSuiteRecordPayload,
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
    expect(addListingBoostNote('free')).toContain('Free listing')
    expect(addListingBoostNote('monthly')).toContain('Boost monthly')
    expect(addListingBoostNote('yearly')).toContain('Boost yearly')
  })

  test('migration SQL adds boost_plan and updates directory_save_listing', () => {
    const sql = readFileSync(join(import.meta.dir, '../supabase/migrations/20261213000001_directory_boost_plan.sql'), 'utf8')
    expect(sql).toContain("add column if not exists boost_plan text not null default 'free'")
    expect(sql).toContain('p_boost_plan text default')
    expect(sql).toContain('grant execute on function public.directory_save_listing')
    expect(sql).toContain('revoke all on function public.directory_save_listing')
    expect(sql).toContain('directory_attach_legacy_id')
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
    const payload = smartSuiteRecordPayload(fields)
    expect(payload.sf4ad525dd).toBe(false)
    expect(payload.title).toBe('Harbor Coliving')
    expect(payload.scea90e502).toBe('Bright rooms')
    expect(payload.sb788c266b).toEqual(['https://harbor.example'])
    expect(payload.sb685ab800).toBe('46e2f0e9-76bf-4a13-ac13-be5f58a6e2e4')
    expect(payload.sed1a49986).toBe('Lisbon')
    expect(payload.s5576966ee).toBe('10% off')
    expect(payload.s16e7a9d78).toBe('Ada Lovelace')
    expect(payload.sd6842e687).toEqual(['ada@example.test'])
    expect(String(payload.s099981076)).toContain('Boost yearly')
    expect(String(payload.s099981076)).toContain('Newsletter opt-in: yes')
  })

  test('approval mapping sets published true', () => {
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
    expect(smartSuiteRecordPayload(fields).sf4ad525dd).toBe(true)
    expect(fields.notes).toContain('console-admin-approve')
  })

  test('notes helper stays stable', () => {
    expect(buildSmartSuiteSubmissionNotes({ boostPlan: 'free', newsletterOptIn: false })).toBe(
      'Submitted via nomad-directory-add. Boost plan: Free. Newsletter opt-in: no.',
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
    expect(ADD_LISTING_STEPS.map((step) => step.id)).toEqual(['business', 'about', 'logo', 'boost', 'verify'])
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
