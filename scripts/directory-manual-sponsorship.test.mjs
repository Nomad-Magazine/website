import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertManualSponsorshipDates,
  buildManualFeaturedCard,
  buildReviewFeaturedCard,
  buildStripeFeaturedCard,
  compareFeaturedCards,
  dateInputToEndIso,
  dateInputToStartIso,
  defaultFeaturedEndsAt,
  defaultFeaturedEndsAtInputValue,
  featuredCardStatus,
  featuredCardStatusLabel,
  featuredOptionLabel,
  featuredSourceLabel,
  isManualSponsorshipEditable,
  parseFeaturedOptionKey,
  publicListingId,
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
    expect(stripe).toMatchObject({ source: 'stripe', status: 'active', editable: false })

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
})

describe('admin directory page wires featured section', () => {
  const page = readFileSync(join(import.meta.dir, '../src/pages/console/admin/directory.astro'), 'utf8')

  test('renders Featured / Sponsored cards section with CRUD forms', () => {
    expect(page).toContain('Featured / Sponsored cards')
    expect(page).toContain('data-admin-featured-cards')
    expect(page).toContain('featured_add')
    expect(page).toContain('featured_update')
    expect(page).toContain('featured_end')
    expect(page).toContain('directory_admin_add_manual_sponsorship')
    expect(page).toContain('featuredSourceLabel')
    expect(page).toContain('Read-only')
  })
})
