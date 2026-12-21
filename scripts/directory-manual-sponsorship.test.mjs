import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertBadgeLabel,
  assertManualSponsorshipDates,
  buildManualFeaturedCard,
  buildReviewFeaturedCard,
  buildStripeFeaturedCard,
  compareFeaturedCards,
  dateInputToEndIso,
  dateInputToStartIso,
  DEFAULT_MANUAL_BADGE_LABEL,
  DEFAULT_STRIPE_BADGE_LABEL,
  defaultFeaturedEndsAt,
  defaultFeaturedEndsAtInputValue,
  endsAtForDurationPreset,
  featuredCardStatus,
  featuredCardStatusLabel,
  featuredOptionLabel,
  featuredSourceLabel,
  formValueToEndIso,
  formValueToStartIso,
  isManualSponsorshipEditable,
  normalizeBadgeLabel,
  parseFeaturedOptionKey,
  publicListingId,
  publicSponsorshipBadgeMap,
  resolvePublicBadgeLabel,
  shouldShowFeaturedCardInAdmin,
} from '../src/utils/directory-manual-sponsorship.ts'

const LISTING = '10000000-0000-4000-8000-000000000001'
const LEGACY = '655f34669bac86d0f943d777'
const NOW = Date.parse('2026-06-15T12:00:00.000Z')

describe('defaultFeaturedEndsAt', () => {
  test('defaults to end of next quarter', () => {
    // Q2 2026 → next quarter ends 30 Sep 2026
    const end = defaultFeaturedEndsAt(new Date('2026-06-15T12:00:00.000Z'))
    expect(end.toISOString()).toBe('2026-09-30T23:59:59.999Z')
    expect(defaultFeaturedEndsAtInputValue(new Date('2026-06-15T12:00:00.000Z'))).toBe('2026-09-30')
  })

  test('rolls year when current quarter is Q4', () => {
    const end = defaultFeaturedEndsAt(new Date('2026-11-01T00:00:00.000Z'))
    expect(end.toISOString()).toBe('2027-03-31T23:59:59.999Z')
  })
})

describe('featuredCardStatus', () => {
  test('classifies active, scheduled, expired, ended', () => {
    expect(
      featuredCardStatus(
        { starts_at: '2026-01-01T00:00:00.000Z', ends_at: '2026-12-31T00:00:00.000Z' },
        NOW,
      ),
    ).toBe('active')
    expect(
      featuredCardStatus(
        { starts_at: '2026-07-01T00:00:00.000Z', ends_at: '2026-12-31T00:00:00.000Z' },
        NOW,
      ),
    ).toBe('scheduled')
    expect(
      featuredCardStatus(
        { starts_at: '2026-01-01T00:00:00.000Z', ends_at: '2026-02-01T00:00:00.000Z' },
        NOW,
      ),
    ).toBe('expired')
    expect(
      featuredCardStatus(
        {
          starts_at: '2026-01-01T00:00:00.000Z',
          ends_at: '2026-12-31T00:00:00.000Z',
          ended_at: '2026-06-01T00:00:00.000Z',
        },
        NOW,
      ),
    ).toBe('ended')
  })

  test('labels and editability', () => {
    expect(featuredCardStatusLabel('active')).toBe('Active')
    expect(featuredSourceLabel('manual')).toBe('Manual / Fixed')
    expect(featuredSourceLabel('stripe')).toBe('Stripe')
    expect(isManualSponsorshipEditable('manual', 'active')).toBe(true)
    expect(isManualSponsorshipEditable('stripe', 'active')).toBe(false)
    expect(isManualSponsorshipEditable('manual', 'expired')).toBe(false)
  })
})

describe('parseFeaturedOptionKey + publicListingId', () => {
  test('parses managed and legacy option keys', () => {
    expect(parseFeaturedOptionKey(`managed:${LISTING}`)).toEqual({
      listing_id: LISTING,
      legacy_id: null,
    })
    expect(parseFeaturedOptionKey(`legacy:${LEGACY}`)).toEqual({
      listing_id: null,
      legacy_id: LEGACY,
    })
    expect(parseFeaturedOptionKey(LISTING)).toEqual({ listing_id: LISTING, legacy_id: null })
    expect(parseFeaturedOptionKey(LEGACY)).toEqual({ listing_id: null, legacy_id: LEGACY })
    expect(parseFeaturedOptionKey('')).toEqual({ listing_id: null, legacy_id: null })
  })

  test('public id prefers legacy id', () => {
    expect(publicListingId({ listing_id: LISTING, legacy_id: LEGACY })).toBe(LEGACY)
    expect(publicListingId({ listing_id: LISTING, legacy_id: null })).toBe(LISTING)
  })
})

describe('date helpers + validation', () => {
  test('converts date inputs to ISO bounds', () => {
    expect(dateInputToStartIso('2026-09-30')).toBe('2026-09-30T00:00:00.000Z')
    expect(dateInputToEndIso('2026-09-30')).toBe('2026-09-30T23:59:59.999Z')
    expect(dateInputToEndIso('bad')).toBe('')
    expect(formValueToStartIso('2026-09-30T12:30')).toBe('2026-09-30T12:30:00.000Z')
    expect(formValueToEndIso('2026-09-30')).toBe('2026-09-30T23:59:59.999Z')
  })

  test('rejects missing or inverted dates', () => {
    expect(assertManualSponsorshipDates('', '')).toEqual({
      ok: false,
      error: 'Start and end dates are required.',
    })
    expect(
      assertManualSponsorshipDates('2026-09-30T00:00:00.000Z', '2026-09-01T00:00:00.000Z'),
    ).toEqual({ ok: false, error: 'End date must be after start date.' })
    expect(
      assertManualSponsorshipDates('2026-09-01T00:00:00.000Z', '2026-09-30T23:59:59.999Z'),
    ).toEqual({ ok: true })
  })

  test('duration presets', () => {
    const start = new Date('2026-06-15T12:00:00.000Z')
    expect(endsAtForDurationPreset(start, '30').toISOString()).toBe('2026-07-15T12:00:00.000Z')
    expect(endsAtForDurationPreset(start, '90').toISOString()).toBe('2026-09-13T12:00:00.000Z')
    expect(endsAtForDurationPreset(start, 'eom').toISOString()).toBe('2026-06-30T23:59:59.999Z')
  })
})

describe('badge_label helpers', () => {
  test('normalizes and validates labels', () => {
    expect(normalizeBadgeLabel('  Partner  ')).toBe('Partner')
    expect(normalizeBadgeLabel('')).toBe(DEFAULT_MANUAL_BADGE_LABEL)
    expect(assertBadgeLabel('Featured')).toEqual({ ok: true, value: 'Featured' })
    expect(assertBadgeLabel('')).toMatchObject({ ok: false })
    expect(assertBadgeLabel('x'.repeat(33))).toMatchObject({ ok: false })
    expect(resolvePublicBadgeLabel(null, 'stripe')).toBe(DEFAULT_STRIPE_BADGE_LABEL)
    expect(resolvePublicBadgeLabel('Nomad Cruise', 'manual')).toBe('Nomad Cruise')
  })

  test('publicSponsorshipBadgeMap prefers RPC badge_label', () => {
    const map = publicSponsorshipBadgeMap([
      { listing_id: LISTING, badge_label: 'Partner' },
      { listing_id: LEGACY, badge_label: 'Sponsored' },
      { listing_id: '', badge_label: 'Nope' },
    ])
    expect(map.get(LISTING)).toBe('Partner')
    expect(map.get(LEGACY)).toBe('Sponsored')
    expect(map.has('')).toBe(false)
  })
})

describe('card builders + admin retention', () => {
  test('builds manual / stripe / review cards', () => {
    const manual = buildManualFeaturedCard({
      row: {
        id: 'm1',
        listing_id: LISTING,
        legacy_id: LEGACY,
        starts_at: '2026-01-01T00:00:00.000Z',
        ends_at: '2026-12-31T00:00:00.000Z',
        note: 'Comp',
        badge_label: 'Partner',
      },
      title: 'Harbor',
      category: 'Coliving',
      nowMs: NOW,
    })
    expect(manual).toMatchObject({
      source: 'manual',
      status: 'active',
      editable: true,
      public_id: LEGACY,
      note: 'Comp',
      badge_label: 'Partner',
    })

    const stripe = buildStripeFeaturedCard({
      listing_id: LISTING,
      title: 'Harbor',
      category: 'Coliving',
      status: 'active',
      current_period_end: '2026-12-31T00:00:00.000Z',
      created_at: '2026-01-01T00:00:00.000Z',
      nowMs: NOW,
    })
    expect(stripe).toMatchObject({
      source: 'stripe',
      status: 'active',
      editable: false,
      badge_label: DEFAULT_STRIPE_BADGE_LABEL,
    })

    const review = buildReviewFeaturedCard({
      id: 'r1',
      listing_id: LISTING,
      title: 'Harbor',
      category: 'Coliving',
      featured_until: '2026-02-01T00:00:00.000Z',
      nowMs: NOW,
    })
    expect(review.status).toBe('expired')
    expect(review.editable).toBe(false)
    expect(review.badge_label).toBe(DEFAULT_MANUAL_BADGE_LABEL)
  })

  test('sorts active before scheduled/expired and retains recent closed rows', () => {
    const rows = [
      buildManualFeaturedCard({
        row: {
          id: 'expired',
          listing_id: LISTING,
          legacy_id: null,
          starts_at: '2026-01-01T00:00:00.000Z',
          ends_at: '2026-02-01T00:00:00.000Z',
        },
        title: 'Old',
        category: '',
        nowMs: NOW,
      }),
      buildManualFeaturedCard({
        row: {
          id: 'active',
          listing_id: LISTING,
          legacy_id: null,
          starts_at: '2026-01-01T00:00:00.000Z',
          ends_at: '2026-12-31T00:00:00.000Z',
        },
        title: 'Live',
        category: '',
        nowMs: NOW,
      }),
    ].sort(compareFeaturedCards)
    expect(rows.map((row) => row.id)).toEqual(['active', 'expired'])

    expect(
      shouldShowFeaturedCardInAdmin(
        { ends_at: '2026-05-01T00:00:00.000Z', ended_at: null },
        NOW,
      ),
    ).toBe(true)
    expect(
      shouldShowFeaturedCardInAdmin(
        { ends_at: '2025-01-01T00:00:00.000Z', ended_at: null },
        NOW,
      ),
    ).toBe(false)
  })

  test('option labels include title and ids', () => {
    expect(
      featuredOptionLabel({
        option_key: `managed:${LISTING}`,
        managed_id: LISTING,
        legacy_id: LEGACY,
        title: 'Harbor',
        category: 'Coliving',
        source: 'legacy_managed',
      }),
    ).toContain('Harbor')
    expect(
      featuredOptionLabel({
        option_key: `managed:${LISTING}`,
        managed_id: LISTING,
        legacy_id: LEGACY,
        title: 'Harbor',
        category: 'Coliving',
        source: 'legacy_managed',
      }),
    ).toContain(LEGACY)
  })
})

describe('directory_manual_sponsorships migration', () => {
  const sql = readFileSync(
    join(import.meta.dir, '../supabase/migrations/20261221000001_directory_manual_sponsorships.sql'),
    'utf8',
  )
  const labelSql = readFileSync(
    join(import.meta.dir, '../supabase/migrations/20261221000003_directory_manual_sponsorship_label.sql'),
    'utf8',
  )

  test('creates dedicated manual table and keeps Stripe table untouched', () => {
    expect(sql).toContain('create table public.directory_manual_sponsorships')
    expect(sql).toContain('listing_id uuid references public.directory_managed_listings')
    expect(sql).toContain('legacy_id text')
    expect(sql).toContain('starts_at timestamptz')
    expect(sql).toContain('ends_at timestamptz')
    expect(sql).toContain('ended_at timestamptz')
    expect(sql).toContain('created_by uuid')
    expect(sql).not.toMatch(/alter table public\.directory_sponsorships/i)
    expect(sql).not.toMatch(/drop table public\.directory_sponsorships/i)
  })

  test('unions manual rows into directory_public_active_sponsorships for managed + legacy', () => {
    expect(sql).toContain('create or replace function public.directory_public_active_sponsorships()')
    expect(sql).toContain('directory_manual_sponsorships')
    expect(sql).toContain('directory_review_orders')
    expect(sql).toContain('directory_sponsorships')
    expect(sql).toContain('m.starts_at <= now()')
    expect(sql).toContain('m.ends_at > now()')
    expect(sql).toContain('m.ended_at is null')
    expect(sql).toContain('coalesce(l.legacy_id, l.id::text)')
    expect(sql).toContain('directory_legacy_claims')
    expect(sql).toContain('m.listing_id is null')
  })

  test('admin RPCs are gated by directory_is_admin', () => {
    expect(sql).toContain('directory_admin_add_manual_sponsorship')
    expect(sql).toContain('directory_admin_update_manual_sponsorship')
    expect(sql).toContain('directory_admin_end_manual_sponsorship')
    expect(sql).toContain('directory_admin_featured_listing_options')
    expect(sql).toContain('directory_is_admin()')
    expect(sql).toContain("raise exception 'Reviewer access required'")
    expect(sql).toContain(
      'grant execute on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text)',
    )
  })

  test('label migration adds badge_label and rewires public + admin RPCs', () => {
    expect(labelSql).toContain("add column if not exists badge_label text not null default 'Featured'")
    expect(labelSql).toContain('directory_manual_sponsorships_badge_label_len')
    expect(labelSql).toContain('char_length(trim(badge_label)) between 1 and 32')
    expect(labelSql).toContain('returns table(listing_id text, badge_label text)')
    expect(labelSql).toContain("'Sponsored'::text")
    expect(labelSql).toContain('trim(m.badge_label)')
    expect(labelSql).toContain('p_badge_label text default')
    expect(labelSql).toContain(
      'grant execute on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text, text)',
    )
    expect(labelSql).toContain(
      'grant execute on function public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text, text)',
    )
  })
})

describe('admin sponsorships page wires manual manager', () => {
  const page = readFileSync(join(import.meta.dir, '../src/pages/console/admin/sponsorships.astro'), 'utf8')
  const directory = readFileSync(join(import.meta.dir, '../src/pages/console/admin/directory.astro'), 'utf8')
  const api = readFileSync(join(import.meta.dir, '../src/pages/api/directory-active-sponsors.ts'), 'utf8')
  const card = readFileSync(join(import.meta.dir, '../src/components/DirectoryEntryCard.astro'), 'utf8')
  const spotlight = readFileSync(join(import.meta.dir, '../src/components/DirectorySpotlightRow.astro'), 'utf8')

  test('renders Manual sponsorships section with CRUD forms and label', () => {
    expect(page).toContain('Manual sponsorships')
    expect(page).toContain('data-admin-manual-sponsorships')
    expect(page).toContain('featured_add')
    expect(page).toContain('featured_update')
    expect(page).toContain('featured_end')
    expect(page).toContain('directory_admin_add_manual_sponsorship')
    expect(page).toContain('p_badge_label')
    expect(page).toContain('badge_label')
    expect(page).toContain('Stripe-backed Spotlight placements')
    expect(page).toContain('datetime-local')
  })

  test('directory review page links to sponsorships instead of duplicating manager', () => {
    expect(directory).toContain('/console/admin/sponsorships/')
    expect(directory).toContain('data-admin-sponsorships-link')
    expect(directory).not.toContain('data-admin-featured-cards')
    expect(directory).not.toContain('directory_admin_add_manual_sponsorship')
  })

  test('public API and cards expose badge_label', () => {
    expect(api).toContain('badges')
    expect(api).toContain('badge_label')
    expect(card).toContain('sponsoredBadgeLabel')
    expect(card).toContain('data-sponsored-badge')
    expect(spotlight).toContain('badges')
    expect(spotlight).toContain('spotlightCardLink')
    expect(spotlight).toContain('sponsoredListing: sponsored')
  })
})
