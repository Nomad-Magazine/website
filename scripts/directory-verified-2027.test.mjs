import { describe, expect, test, beforeAll, afterAll } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import {
  DIRECTORY_VERIFIED_CONFIG,
  VERIFIED_BADGE_LABEL,
  VERIFIED_OFFER_COPY,
  VERIFIED_PRODUCT_TYPE,
  compareDirectoryListingPriority,
  checkoutSessionMatchesVerifiedOwner,
  directoryListingIsPaidPlacement,
  duplicateVerifiedRefundIdempotencyKey,
  isActiveVerifiedUniqueViolation,
  isDirectoryVerifiedMetadata,
  isVerifiedOrderActive,
  listingEligibleForVerifiedCheckout,
  listingHasActiveVerified,
  sortDirectoryEntriesByPriority,
  verifiedAmountCents,
  verifiedBadgeLabel,
  verifiedCheckoutLineItem,
  verifiedUntilFromPaidAt,
} from '../src/utils/directory-verified-offer.ts'
import { showVerifiedUpsellAfterConfirm } from '../src/utils/directory-verified-ui.ts'
import { directoryOutboundRel, DIRECTORY_OUTBOUND_SPONSORED, DIRECTORY_OUTBOUND_UGC } from '../src/utils/directory-outbound-rel.ts'
import {
  directoryVerifiedPaidStorageKey,
  shouldTrackDirectoryVerifiedPaid,
  trackDirectoryVerifiedPaidOnce,
} from '../src/utils/directory-verified-analytics.ts'
import { isStripeAlreadyRefundedError } from '../src/utils/directory-review-guards.ts'

const migrationPath = join(import.meta.dir, '../supabase/migrations/20261221000002_directory_verified_2027.sql')
const OWNER = '00000000-0000-4000-8000-000000000001'
const LISTING = '11111111-1111-4111-8111-111111111111'

describe('directory verified 2027 offer helpers', () => {
  test('price is €39 one-time (3900 cents) with Verified 2027 badge', () => {
    expect(DIRECTORY_VERIFIED_CONFIG.amountCents).toBe(3900)
    expect(verifiedAmountCents()).toBe(3900)
    expect(DIRECTORY_VERIFIED_CONFIG.currency).toBe('eur')
    expect(DIRECTORY_VERIFIED_CONFIG.priorityMonths).toBe(6)
    expect(VERIFIED_BADGE_LABEL).toBe('Verified 2027')
    expect(VERIFIED_PRODUCT_TYPE).toBe('directory_verified_2027')
  })

  test('copy never claims dofollow, guaranteed SEO, indexing, ranking, or traffic', () => {
    const blob = JSON.stringify(VERIFIED_OFFER_COPY).toLowerCase()
    expect(blob).not.toContain('dofollow')
    expect(blob).toContain('no guaranteed seo')
    expect(blob).toContain('one-time')
    expect(blob).toContain('sponsored')
    expect(VERIFIED_OFFER_COPY.heading).toContain('stand out')
  })

  test('checkout line item uses inline price_data (no new Stripe price env)', () => {
    const item = verifiedCheckoutLineItem()
    expect(item.quantity).toBe(1)
    expect(item.price).toBeUndefined()
    expect(item.price_data?.currency).toBe('eur')
    expect(item.price_data?.unit_amount).toBe(3900)
    expect(item.price_data?.product_data?.name).toContain('Verified 2027')
  })

  test('verified_until is paid_at + 6 months', () => {
    const paidAt = new Date('2026-12-21T12:00:00.000Z')
    const until = verifiedUntilFromPaidAt(paidAt)
    expect(until.toISOString()).toBe('2027-06-21T12:00:00.000Z')
  })

  test('active order detection respects status and verified_until', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z')
    expect(
      isVerifiedOrderActive(
        { status: 'paid', verified_until: '2027-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(true)
    expect(
      isVerifiedOrderActive(
        { status: 'paid', verified_until: '2026-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false)
    expect(
      isVerifiedOrderActive(
        { status: 'refunded', verified_until: '2027-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false)
    expect(
      listingHasActiveVerified([{ status: 'paid', verified_until: '2027-06-01T00:00:00.000Z' }], now),
    ).toBe(true)
    expect(verifiedBadgeLabel({ status: 'paid', verified_until: '2027-06-01T00:00:00.000Z' }, now)).toBe(
      'Verified 2027',
    )
  })

  test('eligibility requires owner + approved live listing (matches public RPC)', () => {
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: OWNER, published: { title: 'x' }, status: 'approved' },
        OWNER,
      ),
    ).toEqual({ ok: true })
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: OWNER, published: null, status: 'approved' },
        OWNER,
      ).ok,
    ).toBe(false)
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: OWNER, published: { title: 'x' }, owner_hidden: true, status: 'approved' },
        OWNER,
      ).ok,
    ).toBe(false)
    // Pending published listings must not be charged — public Verified RPC requires approved.
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: OWNER, published: { title: 'x' }, status: 'pending' },
        OWNER,
      ),
    ).toEqual({ ok: false, error: 'Only approved listings can buy Verified.', status: 400 })
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: OWNER, published: { title: 'x' }, status: 'draft' },
        OWNER,
      ).ok,
    ).toBe(false)
    expect(
      listingEligibleForVerifiedCheckout(
        { owner_id: 'other', published: { title: 'x' }, status: 'approved' },
        OWNER,
      ).status,
    ).toBe(403)
  })

  test('metadata + checkout session ownership matching', () => {
    expect(isDirectoryVerifiedMetadata({ product_type: VERIFIED_PRODUCT_TYPE })).toBe(true)
    expect(isDirectoryVerifiedMetadata({ product_type: 'directory_publish_fee' })).toBe(false)
    expect(
      checkoutSessionMatchesVerifiedOwner(
        { metadata: { product_type: VERIFIED_PRODUCT_TYPE, user_id: OWNER, listing_id: LISTING } },
        OWNER,
        LISTING,
      ),
    ).toBe(true)
    expect(
      checkoutSessionMatchesVerifiedOwner(
        { metadata: { product_type: VERIFIED_PRODUCT_TYPE, user_id: OWNER, listing_id: LISTING } },
        OWNER,
        '22222222-2222-4222-8222-222222222222',
      ),
    ).toBe(false)
  })

  test('unique violation detector matches migration index name', () => {
    expect(
      isActiveVerifiedUniqueViolation({
        code: '23505',
        message: 'duplicate key value violates unique constraint "directory_verified_orders_one_active_per_listing"',
      }),
    ).toBe(true)
    expect(isActiveVerifiedUniqueViolation({ code: '23505', message: 'other' })).toBe(false)
    expect(duplicateVerifiedRefundIdempotencyKey('cs_test')).toBe('directory-verified-dup-refund:cs_test')
  })
})

describe('directory verified priority sort + badge disclosure', () => {
  test('sort order is sponsored → verified → everyone else', () => {
    const entries = [
      { id: 'stale', title: 'Zebra' },
      { id: 'verified', title: 'Alpha' },
      { id: 'sponsored', title: 'Middle' },
      { id: 'plain', title: 'Beta' },
    ]
    const sorted = sortDirectoryEntriesByPriority(entries, {
      sponsoredIds: new Set(['sponsored']),
      verifiedIds: new Set(['verified']),
    })
    expect(sorted.map((e) => e.id)).toEqual(['sponsored', 'verified', 'plain', 'stale'])
  })

  test('default sort keeps partners first then newest first-added among others', () => {
    const entries = [
      { id: 'old', title: 'Old Listing', publishedAt: '2024-01-01T00:00:00Z' },
      { id: 'new', title: 'Onward Sky', publishedAt: '2026-12-30T04:51:45Z' },
      { id: 'edit-bump', title: 'Nomad Tax Help', publishedAt: '2026-11-25T13:34:23Z' },
      { id: 'mid', title: 'Middle Listing', publishedAt: '2025-06-15T12:00:00Z' },
      { id: 'partner-b', title: 'Partner B' },
      { id: 'partner-a', title: 'Partner A' },
      { id: 'undated-z', title: 'Zebra Undated' },
      { id: 'undated-a', title: 'Alpha Undated' },
      { id: 'verified', title: 'Verified Co', publishedAt: '2020-01-01T00:00:00Z' },
    ]
    const sorted = sortDirectoryEntriesByPriority(entries, {
      sponsoredIds: new Set(['partner-b', 'partner-a']),
      verifiedIds: new Set(['verified']),
    })
    expect(sorted.map((e) => e.id)).toEqual([
      'partner-a',
      'partner-b',
      'verified',
      'new',
      'edit-bump',
      'mid',
      'old',
      'undated-a',
      'undated-z',
    ])
  })

  test('compareDirectoryListingPriority ranks correctly', () => {
    expect(compareDirectoryListingPriority({ sponsored: true }, { verified: true })).toBeLessThan(0)
    expect(compareDirectoryListingPriority({ verified: true }, {})).toBeLessThan(0)
    expect(compareDirectoryListingPriority({ title: 'A' }, { title: 'B' })).toBeLessThan(0)
    expect(
      compareDirectoryListingPriority(
        { title: 'Old', publishedMs: Date.parse('2024-01-01T00:00:00Z') },
        { title: 'New', publishedMs: Date.parse('2026-12-30T11:06:00Z') },
      ),
    ).toBeGreaterThan(0)
    expect(
      compareDirectoryListingPriority(
        { title: 'Dated', publishedMs: Date.parse('2026-01-01T00:00:00Z') },
        { title: 'Undated' },
      ),
    ).toBeLessThan(0)
  })

  test('paid placement includes verified for outbound rel', () => {
    expect(directoryListingIsPaidPlacement({ verifiedListing: true })).toBe(true)
    expect(directoryListingIsPaidPlacement({ sponsoredListing: true })).toBe(true)
    expect(directoryListingIsPaidPlacement({})).toBe(false)
    expect(directoryOutboundRel('https://example.com/', { verifiedListing: true })).toBe(
      DIRECTORY_OUTBOUND_SPONSORED,
    )
    expect(directoryOutboundRel('https://example.com/', {})).toBe(DIRECTORY_OUTBOUND_UGC)
  })
})

describe('directory verified upsell UI helper', () => {
  test('showVerifiedUpsellAfterConfirm unhides the card for the listing', () => {
    const card = {
      hidden: true,
      attrs: { 'data-verified-upsell': 'abc', hidden: '' },
      getAttribute(name) {
        return this.attrs[name] ?? null
      },
      setAttribute(name, value) {
        this.attrs[name] = String(value)
      },
      removeAttribute(name) {
        delete this.attrs[name]
      },
    }
    const doc = {
      querySelector(selector) {
        if (selector === '[data-verified-upsell="abc"]') return card
        return null
      },
    }
    const shown = showVerifiedUpsellAfterConfirm('abc', doc)
    expect(shown).toBe(card)
    expect(card.hidden).toBe(false)
    expect(card.getAttribute('data-verified-upsell-visible')).toBe('1')
  })
})

describe('directory verified 2027 migration (PGlite)', () => {
  let db

  function stripTx(sql) {
    return sql.replace(/^begin;\s*/i, '').replace(/\s*commit;\s*$/i, '')
  }

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      do $$ begin create role anon; exception when duplicate_object then null; end $$;
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
      do $$ begin create role service_role; exception when duplicate_object then null; end $$;
      create schema if not exists auth;
      create table auth.users (id uuid primary key, email text);
      insert into auth.users(id, email) values ('${OWNER}', 'owner@example.com');
      create or replace function auth.uid() returns uuid language sql stable as $$ select '${OWNER}'::uuid $$;
      create or replace function public.directory_is_admin() returns boolean
        language sql stable set search_path = '' as $$ select false $$;
      create table public.directory_managed_listings (
        id uuid primary key,
        owner_id uuid not null,
        legacy_id text,
        published jsonb,
        owner_hidden boolean not null default false,
        status text not null default 'approved'
      );
      insert into public.directory_managed_listings(id, owner_id, legacy_id, published, status)
      values ('${LISTING}', '${OWNER}', 'legacyabc123', '{"title":"Test"}'::jsonb, 'approved');
    `)
    const sql = stripTx(readFileSync(migrationPath, 'utf8'))
    await db.exec(sql)
  })

  afterAll(async () => {
    await db?.close()
  })

  test('migration creates table, unique paid index, and public RPC', async () => {
    const sql = readFileSync(migrationPath, 'utf8')
    expect(sql).toContain('directory_verified_orders')
    expect(sql).toContain('directory_verified_orders_one_active_per_listing')
    expect(sql).toContain('directory_public_active_verified')
    expect(sql).toContain("status in ('paid', 'refunded', 'lapsed')")
    expect(sql).not.toMatch(/where status = 'paid' and verified_until > now\(\)/)

    const cols = await db.query(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'directory_verified_orders'
      order by column_name
    `)
    const names = cols.rows.map((r) => r.column_name)
    expect(names).toContain('verified_until')
    expect(names).toContain('stripe_session_id')
    expect(names).toContain('listing_id')
  })

  test('webhook-shaped insert fulfills Verified and public RPC returns legacy id', async () => {
    await db.exec(`
      insert into public.directory_verified_orders (
        listing_id, user_id, stripe_session_id, payment_intent, amount, currency, status, verified_until
      ) values (
        '${LISTING}', '${OWNER}', 'cs_test_verified_1', 'pi_test', 3900, 'eur', 'paid', now() + interval '6 months'
      );
    `)
    const rows = await db.query(`select listing_id from public.directory_public_active_verified()`)
    expect(rows.rows).toEqual([{ listing_id: 'legacyabc123' }])
  })

  test('second paid order for same listing violates unique active index', async () => {
    let failed = false
    try {
      await db.exec(`
        insert into public.directory_verified_orders (
          listing_id, user_id, stripe_session_id, payment_intent, amount, currency, status, verified_until
        ) values (
          '${LISTING}', '${OWNER}', 'cs_test_verified_2', 'pi_test_2', 3900, 'eur', 'paid', now() + interval '6 months'
        );
      `)
    } catch {
      failed = true
    }
    expect(failed).toBe(true)
  })

  test('lapsed prior order allows a new paid purchase', async () => {
    await db.exec(`
      update public.directory_verified_orders
      set status = 'lapsed', updated_at = now()
      where stripe_session_id = 'cs_test_verified_1';
      insert into public.directory_verified_orders (
        listing_id, user_id, stripe_session_id, payment_intent, amount, currency, status, verified_until
      ) values (
        '${LISTING}', '${OWNER}', 'cs_test_verified_3', 'pi_test_3', 3900, 'eur', 'paid', now() + interval '6 months'
      );
    `)
    const rows = await db.query(`select listing_id from public.directory_public_active_verified()`)
    expect(rows.rows).toEqual([{ listing_id: 'legacyabc123' }])
  })
})

describe('directory verified paid GA4 gating + dedupe', () => {
  test('storage key prefers session_id then listing_id', () => {
    expect(directoryVerifiedPaidStorageKey({ sessionId: 'cs_abc', listingId: LISTING })).toBe(
      'directory_verified_paid:cs_abc',
    )
    expect(directoryVerifiedPaidStorageKey({ listingId: LISTING })).toBe(
      `directory_verified_paid:listing:${LISTING}`,
    )
    expect(directoryVerifiedPaidStorageKey({})).toBe(null)
  })

  test('only tracks when server-confirmed and not already tracked', () => {
    expect(
      shouldTrackDirectoryVerifiedPaid({
        serverConfirmed: false,
        listingId: LISTING,
        sessionId: 'cs_1',
      }).track,
    ).toBe(false)
    expect(
      shouldTrackDirectoryVerifiedPaid({
        serverConfirmed: true,
        listingId: LISTING,
        sessionId: 'cs_1',
        alreadyTracked: true,
      }).track,
    ).toBe(false)
    expect(
      shouldTrackDirectoryVerifiedPaid({
        serverConfirmed: true,
        listingId: LISTING,
        sessionId: 'cs_1',
      }),
    ).toEqual({ track: true, storageKey: 'directory_verified_paid:cs_1' })
  })

  test('trackDirectoryVerifiedPaidOnce dedupes via storage', () => {
    const store = new Map()
    const storage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
    }
    const calls = []
    globalThis.window = {
      gtag: (_cmd, name, params) => calls.push({ name, params }),
    }
    expect(
      trackDirectoryVerifiedPaidOnce({
        serverConfirmed: true,
        listingId: LISTING,
        sessionId: 'cs_dedupe',
        storage,
      }),
    ).toBe(true)
    expect(
      trackDirectoryVerifiedPaidOnce({
        serverConfirmed: true,
        listingId: LISTING,
        sessionId: 'cs_dedupe',
        storage,
      }),
    ).toBe(false)
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('directory_verified_paid')
    delete globalThis.window
  })
})

describe('directory verified checkout + webhook source contracts', () => {
  test('migration file is 20261221000002 (no collision with manual sponsorships)', () => {
    const migrationsDir = join(import.meta.dir, '../supabase/migrations')
    expect(readFileSync(join(migrationsDir, '20261221000002_directory_verified_2027.sql'), 'utf8')).toContain(
      'directory_verified_orders',
    )
    expect(readFileSync(join(migrationsDir, '20261221000001_directory_manual_sponsorships.sql'), 'utf8')).toContain(
      'directory_manual_sponsorships',
    )
  })

  test('checkout API uses mode payment and inline product_type', () => {
    const src = readFileSync(join(import.meta.dir, '../src/pages/api/directory-verified-checkout.ts'), 'utf8')
    expect(src).toContain("mode: 'payment'")
    expect(src).toContain('verifiedCheckoutLineItem')
    expect(src).toContain('VERIFIED_PRODUCT_TYPE')
    expect(src).toContain('prepareListingForVerifiedRepurchase')
    expect(src).not.toMatch(/STRIPE_PRICE_VERIFIED/)
  })

  test('webhook routes verified product_type to sync handler', () => {
    const src = readFileSync(join(import.meta.dir, '../src/pages/api/stripe-webhook.ts'), 'utf8')
    expect(src).toContain('isDirectoryVerifiedMetadata')
    expect(src).toContain('syncDirectoryVerifiedCheckout')
  })

  test('stripe sync lapses expired rows before insert and treats already-refunded as success', () => {
    const src = readFileSync(join(import.meta.dir, '../src/utils/directory-verified-stripe-sync.ts'), 'utf8')
    expect(src).toContain('insertVerifiedOrder')
    expect(src).toContain('verifiedUntilFromPaidAt')
    expect(src).toContain('isActiveVerifiedUniqueViolation')
    expect(src).toContain('prepareListingForVerifiedRepurchase')
    expect(src).toContain('isStripeAlreadyRefundedError')
    expect(src).toContain("session.mode !== 'payment'")
    expect(isStripeAlreadyRefundedError({ code: 'charge_already_refunded', message: 'x' })).toBe(true)
    expect(isStripeAlreadyRefundedError(new Error('already been refunded'))).toBe(true)
    expect(isStripeAlreadyRefundedError(new Error('card declined'))).toBe(false)
  })

  test('console only fires paid GA4 after server-confirmed return + dedupe helper', () => {
    const src = readFileSync(join(import.meta.dir, '../src/pages/console/index.astro'), 'utf8')
    expect(src).toContain('trackDirectoryVerifiedPaidOnce')
    expect(src).toContain('[data-verified-return="confirmed"]')
    expect(src).toContain('verifiedServerConfirmed')
  })
})
