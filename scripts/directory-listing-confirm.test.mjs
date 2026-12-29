import { describe, expect, test } from 'bun:test'
import {
  assertListingConfirmAction,
  adminFreshnessAt,
  adminRowIsStaleBefore,
  canConfirmListing,
  formatConfirmedOn,
  groupAdminStaleFreshnessRows,
  isCoworkingOrColivingCategory,
  isListingConfirmId,
  listingConfirmConsolePath,
  listingConfirmSignInNext,
  listingContentDiffers,
  listingContentSignature,
  listingDraftDiffersFromPublished,
  listingFreshnessAt,
  listingIsStaleBefore,
  listingMatchesConfirmParam,
} from '../src/utils/directory-listing-confirm.ts'
import { trackDirectoryListingConfirmed } from '../src/utils/directory-confirm-analytics.ts'
import { directoryReturnTo } from '../src/utils/directory-votes.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const OWNER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000099'
const LISTING_ID = '10000000-0000-4000-8000-000000000001'

const publishedPayload = {
  title: 'Harbor Coliving',
  description: 'Bright rooms',
  website: 'https://example.com/',
  category: 'Coliving',
  location: 'Lisbon',
  special_offer: '',
  image: '',
}
const claimPayload = {
  ...publishedPayload,
  image: '/images/directory-logos/655f34669bac86d0f943d777.webp',
}
const liveListing = {
  id: LISTING_ID,
  owner_id: OWNER,
  legacy_id: '655f34669bac86d0f943d777',
  claimed_from_legacy: true,
  claim_payload: claimPayload,
  draft: { ...publishedPayload, image: 'storage://owner/logo.webp' },
  published: { ...publishedPayload, image: 'storage://owner/logo.webp' },
  last_confirmed_at: null,
  updated_at: '2025-01-01T00:00:00.000Z',
  created_at: '2024-01-01T00:00:00.000Z',
  version: 1,
}

describe('directory listing confirm ownership', () => {
  test('rejects non-owners and unpublished listings', () => {
    expect(canConfirmListing(liveListing, OTHER)).toEqual({
      ok: false,
      error: 'Listing unavailable.',
      status: 403,
    })
    expect(canConfirmListing({ ...liveListing, published: null }, OWNER).status).toBe(400)
    expect(assertListingConfirmAction(null, OWNER).status).toBe(403)
  })

  test('allows the owner of a live listing', () => {
    expect(canConfirmListing(liveListing, OWNER)).toEqual({ ok: true, listing: liveListing })
  })
})

describe('directory listing confirm deep link', () => {
  test('matches managed id or legacy id', () => {
    expect(listingMatchesConfirmParam(liveListing, LISTING_ID)).toBe(true)
    expect(listingMatchesConfirmParam(liveListing, '655f34669bac86d0f943d777')).toBe(true)
    expect(listingMatchesConfirmParam(liveListing, 'other')).toBe(false)
    expect(listingMatchesConfirmParam(liveListing, '')).toBe(false)
  })

  test('console path and sign-in next preserve confirm query', () => {
    expect(listingConfirmConsolePath(LISTING_ID)).toBe(`/console/?confirm=${LISTING_ID}`)
    expect(listingConfirmConsolePath('655f34669bac86d0f943d777')).toBe(
      '/console/?confirm=655f34669bac86d0f943d777',
    )
    expect(listingConfirmSignInNext(LISTING_ID)).toBe(`/console/?confirm=${LISTING_ID}`)
    expect(directoryReturnTo(`/console/?confirm=${LISTING_ID}`)).toBe(`/console/?confirm=${LISTING_ID}`)
    expect(directoryReturnTo('/console/?confirm=655f34669bac86d0f943d777')).toBe(
      '/console/?confirm=655f34669bac86d0f943d777',
    )
  })

  test('isListingConfirmId accepts uuids only for API body', () => {
    expect(isListingConfirmId(LISTING_ID)).toBe(true)
    expect(isListingConfirmId('655f34669bac86d0f943d777')).toBe(false)
    expect(isListingConfirmId('')).toBe(false)
  })
})

describe('directory listing confirm freshness', () => {
  test('content signature ignores logo path rewrites', () => {
    expect(
      listingContentDiffers(
        { ...publishedPayload, image: '/images/directory-logos/x.webp' },
        { ...publishedPayload, image: 'storage://owner/x.webp' },
      ),
    ).toBe(false)
    expect(listingContentSignature({ title: ' A ', image: 'ignored' }).title).toBe('A')
    expect(
      listingContentDiffers(publishedPayload, { ...publishedPayload, description: 'Changed' }),
    ).toBe(true)
  })

  test('claimed legacy with draft === published and no content edit is not fresh (claim-time ignored)', () => {
    expect(listingDraftDiffersFromPublished(liveListing.draft, liveListing.published)).toBe(false)
    expect(listingContentDiffers(liveListing.published, liveListing.claim_payload)).toBe(false)
    expect(listingFreshnessAt(liveListing)).toBeNull()
    expect(listingIsStaleBefore(liveListing, '2025-06-01T00:00:00.000Z')).toBe(true)
  })

  test('version bumps alone (hide/review) do not make claimed legacy fresh', () => {
    expect(
      listingFreshnessAt({
        ...liveListing,
        version: 5,
        updated_at: '2026-02-01T00:00:00.000Z',
      }),
    ).toBeNull()
  })

  test('claimed legacy becomes fresh after draft edit, approved content edit, or confirm', () => {
    expect(
      listingFreshnessAt({
        ...liveListing,
        draft: { ...publishedPayload, title: 'Harbor Coliving edited' },
        updated_at: '2026-02-01T00:00:00.000Z',
      }),
    ).toBe('2026-02-01T00:00:00.000Z')
    expect(
      listingFreshnessAt({
        ...liveListing,
        draft: { ...publishedPayload, description: 'Owner rewrote the blurb' },
        published: { ...publishedPayload, description: 'Owner rewrote the blurb' },
        claim_payload: claimPayload,
        updated_at: '2026-12-14T00:00:00.000Z',
      }),
    ).toBe('2026-12-14T00:00:00.000Z')
    expect(
      listingFreshnessAt({
        ...liveListing,
        last_confirmed_at: '2026-06-01T12:00:00.000Z',
      }),
    ).toBe('2026-06-01T12:00:00.000Z')
  })

  test('console listing with SmartSuite legacy_id still uses updated/created (not claimed legacy)', () => {
    expect(
      listingFreshnessAt({
        ...liveListing,
        claimed_from_legacy: false,
        claim_payload: undefined,
        legacy_id: '6b0e305432113699c52845b9',
        updated_at: '2026-12-14T00:00:00.000Z',
        created_at: '2026-12-10T00:00:00.000Z',
      }),
    ).toBe('2026-12-14T00:00:00.000Z')
    expect(
      listingIsStaleBefore(
        {
          ...liveListing,
          claimed_from_legacy: false,
          legacy_id: 'ss-new',
          updated_at: '2026-12-14T00:00:00.000Z',
          created_at: '2026-12-10T00:00:00.000Z',
        },
        '2025-01-01T00:00:00.000Z',
      ),
    ).toBe(false)
  })

  test('non-legacy managed uses updated/created when never confirmed', () => {
    expect(
      listingFreshnessAt({
        ...liveListing,
        legacy_id: null,
        claimed_from_legacy: false,
        claim_payload: undefined,
      }),
    ).toBe('2025-01-01T00:00:00.000Z')
  })

  test('unclaimed legacy admin rows are always stale until confirmed', () => {
    const row = {
      row_key: 'legacy:abc',
      source: 'legacy_unclaimed',
      managed_id: null,
      legacy_id: 'abc',
      title: 'Old Café',
      category: 'Café',
      contact_email: 'owner@example.com',
      claimed: false,
      status: 'unclaimed',
      version: 0,
      last_confirmed_at: null,
      updated_at: null,
      created_at: null,
      freshness_at: null,
      claimed_from_legacy: true,
    }
    expect(adminFreshnessAt(row)).toBeNull()
    expect(adminRowIsStaleBefore(row, '2025-01-01T00:00:00.000Z')).toBe(true)
  })

  test('adminFreshnessAt prefers SQL freshness_at and falls back with claimed_from_legacy', () => {
    expect(
      adminFreshnessAt({
        freshness_at: '2026-12-14T00:00:00.000Z',
        source: 'managed',
        last_confirmed_at: null,
        updated_at: '2026-12-14T00:00:00.000Z',
        created_at: '2026-12-10T00:00:00.000Z',
        legacy_id: 'ss',
        claimed: true,
        claimed_from_legacy: false,
      }),
    ).toBe('2026-12-14T00:00:00.000Z')
    expect(
      adminFreshnessAt({
        freshness_at: null,
        source: 'managed',
        last_confirmed_at: null,
        updated_at: '2026-12-14T00:00:00.000Z',
        created_at: '2026-12-10T00:00:00.000Z',
        legacy_id: 'ss',
        claimed: true,
        claimed_from_legacy: false,
      }),
    ).toBe('2026-12-14T00:00:00.000Z')
    expect(
      adminFreshnessAt({
        freshness_at: null,
        source: 'managed',
        last_confirmed_at: null,
        updated_at: '2026-12-14T00:00:00.000Z',
        created_at: '2026-12-10T00:00:00.000Z',
        legacy_id: 'ss',
        claimed: true,
        claimed_from_legacy: true,
        draft: publishedPayload,
        published: publishedPayload,
        claim_payload: claimPayload,
      }),
    ).toBeNull()
  })

  test('formatConfirmedOn returns Confirmed on {date}', () => {
    expect(formatConfirmedOn('2026-03-15T10:00:00.000Z')).toBe('Confirmed on 15 Mar 2026')
    expect(formatConfirmedOn(null)).toBeNull()
    expect(formatConfirmedOn('not-a-date')).toBeNull()
  })

  test('coworking/coliving category helper', () => {
    expect(isCoworkingOrColivingCategory('Coworking')).toBe(true)
    expect(isCoworkingOrColivingCategory('Coliving')).toBe(true)
    expect(isCoworkingOrColivingCategory('Café')).toBe(false)
  })
})

describe('groupAdminStaleFreshnessRows', () => {
  const claimedA = {
    row_key: 'managed:a',
    source: 'managed',
    title: 'Claimed A',
    category: 'Café',
    claimed: true,
    status: 'approved',
  }
  const claimedB = {
    row_key: 'managed:b',
    source: 'managed',
    title: 'Claimed B',
    category: 'Coworking',
    claimed: true,
    status: 'approved',
  }
  const unclaimedA = {
    row_key: 'legacy:u1',
    source: 'legacy_unclaimed',
    title: 'Unclaimed Café',
    category: 'Café',
    claimed: false,
    status: 'unclaimed',
  }
  const unclaimedB = {
    row_key: 'legacy:u2',
    source: 'legacy_unclaimed',
    title: 'Old Coliving',
    category: 'Coliving',
    claimed: false,
    status: 'unclaimed',
  }

  test('splits claimed vs unclaimed and preserves input order', () => {
    const grouped = groupAdminStaleFreshnessRows([unclaimedA, claimedA, unclaimedB, claimedB])
    expect(grouped.claimed.map((r) => r.row_key)).toEqual(['managed:a', 'managed:b'])
    expect(grouped.unclaimed.map((r) => r.row_key)).toEqual(['legacy:u1', 'legacy:u2'])
  })

  test('returns empty groups when there are no rows', () => {
    expect(groupAdminStaleFreshnessRows([])).toEqual({ claimed: [], unclaimed: [] })
  })

  test('returns an empty unclaimed group when every row is claimed', () => {
    const grouped = groupAdminStaleFreshnessRows([claimedA, claimedB])
    expect(grouped.claimed).toHaveLength(2)
    expect(grouped.unclaimed).toEqual([])
  })

  test('returns an empty claimed group when every row is unclaimed', () => {
    const grouped = groupAdminStaleFreshnessRows([unclaimedA, unclaimedB])
    expect(grouped.claimed).toEqual([])
    expect(grouped.unclaimed).toHaveLength(2)
  })

  test('groups remaining rows after coworking/coliving exclusion', () => {
    const filtered = [claimedA, claimedB, unclaimedA, unclaimedB].filter(
      (row) => !isCoworkingOrColivingCategory(row.category),
    )
    const grouped = groupAdminStaleFreshnessRows(filtered)
    expect(grouped.claimed.map((r) => r.row_key)).toEqual(['managed:a'])
    expect(grouped.unclaimed.map((r) => r.row_key)).toEqual(['legacy:u1'])
  })

  test('treats claimed=true as managed even when source is not legacy_unclaimed', () => {
    const row = { ...claimedA, source: 'managed' }
    expect(groupAdminStaleFreshnessRows([row]).claimed).toEqual([row])
    expect(groupAdminStaleFreshnessRows([{ ...unclaimedA }]).unclaimed[0].source).toBe(
      'legacy_unclaimed',
    )
  })
})

describe('directory listing confirm analytics', () => {
  test('fires gtag directory_listing_confirmed without throwing', () => {
    const events = []
    globalThis.window = {
      gtag: (cmd, name, params) => events.push({ cmd, name, params }),
    }
    trackDirectoryListingConfirmed({ listing_id: LISTING_ID })
    expect(events).toEqual([
      { cmd: 'event', name: 'directory_listing_confirmed', params: { listing_id: LISTING_ID } },
    ])
    delete globalThis.window
  })

  test('no-ops when gtag is missing', () => {
    globalThis.window = {}
    expect(() => trackDirectoryListingConfirmed({ listing_id: LISTING_ID })).not.toThrow()
    delete globalThis.window
  })
})

describe('directory listing confirm migration', () => {
  test('adds nullable last_confirmed_at without recreating directory_save_listing', () => {
    const sql = readFileSync(
      join(import.meta.dir, '../supabase/migrations/20261218000001_directory_listing_confirm.sql'),
      'utf8',
    )
    expect(sql).toContain('add column if not exists last_confirmed_at timestamptz')
    expect(sql).not.toMatch(/last_confirmed_at timestamptz not null/i)
    expect(sql).not.toMatch(/last_confirmed_at timestamptz\s+default/i)
    expect(sql).toMatch(/existing rows stay null/i)
    expect(sql).not.toMatch(/drop function if exists public\.directory_save_listing/i)
    expect(sql).not.toMatch(/create function public\.directory_save_listing/i)
    expect(sql).toContain('directory_touch_last_confirmed_on_draft_edit')
    expect(sql).toContain('create or replace function public.directory_confirm_listing')
    expect(sql).toContain('and owner_id = auth.uid()')
    expect(sql).toContain('and published is not null')
    expect(sql).toContain(
      'grant execute on function public.directory_confirm_listing(uuid) to authenticated, service_role',
    )
    expect(sql).toContain('directory_admin_listing_freshness')
    expect(sql).toContain('directory_legacy_claims')
    expect(sql).toContain('p_exclude_coworking_coliving')
    expect(sql).toContain('l.draft is distinct from l.published')
    expect(sql).not.toMatch(/l\.version\s*>\s*1/)
    expect(sql).toMatch(/either order is safe/i)
  })

  test('freshness fix migration distinguishes claimed legacy vs console SmartSuite ids', () => {
    const sql = readFileSync(
      join(
        import.meta.dir,
        '../supabase/migrations/20261218000003_directory_listing_freshness_claimed_legacy.sql',
      ),
      'utf8',
    )
    expect(sql).toContain('directory_listing_content_signature')
    expect(sql).toContain('claimed_from_legacy')
    expect(sql).toContain('drop function if exists public.directory_admin_listing_freshness(boolean)')
    expect(sql).toContain('left join public.directory_legacy_claims c on c.legacy_id = l.legacy_id')
    expect(sql).toContain('when c.legacy_id is null then coalesce(l.updated_at, l.created_at)')
    expect(sql).toContain('directory_listing_content_signature(l.published)')
    expect(sql).toContain('directory_listing_content_signature(c.payload)')
    expect(sql).toContain('special_offer')
    expect(sql).not.toMatch(/->>'image'/)
    expect(sql).toContain(
      'revoke all on function public.directory_admin_listing_freshness(boolean) from public, anon',
    )
    expect(sql).toContain(
      'grant execute on function public.directory_admin_listing_freshness(boolean) to authenticated, service_role',
    )
    expect(sql).not.toMatch(/drop function if exists public\.directory_save_listing/i)
  })

  test('middleware preserves console home query (confirm/UTMs) via next= and badges next=', () => {
    const middleware = readFileSync(join(import.meta.dir, '../src/middleware.ts'), 'utf8')
    expect(middleware).toContain('unsignedConsoleHomeLoginRedirect')
    expect(middleware).toContain('/console/badges/')
    expect(middleware).toContain("return redirect('/nomad-directory-edit/')")
  })

  test('admin UI labels say confirm or update, not confirmed-only', () => {
    const page = readFileSync(join(import.meta.dir, '../src/pages/console/admin/directory.astro'), 'utf8')
    expect(page).toContain('Listing freshness')
    expect(page).toContain('Freshness (confirm or update)')
    expect(page).toContain('Last confirm action')
    expect(page).toContain('Filter listings by last confirm or update')
    expect(page).not.toMatch(/<h2>Listing confirmation<\/h2>/)
  })
})
