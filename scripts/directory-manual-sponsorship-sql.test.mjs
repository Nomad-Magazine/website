/**
 * PGlite fixtures for directory_manual_sponsorships + public active sponsorships union.
 * Minimal schema stubs — does not apply full production migrations.
 */
import { describe, expect, test, beforeAll, afterAll } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000099'
const MANAGED = '10000000-0000-4000-8000-000000000001'
const LEGACY_MANAGED = '10000000-0000-4000-8000-000000000002'
const LEGACY_ID = '655f34669bac86d0f943d777'
const UNCLAIMED_LEGACY = '655f34669bac86d0f943d888'
const migrationsDir = join(import.meta.dir, '../supabase/migrations')

function stripTx(sql) {
  return sql.replace(/^begin;\s*/i, '').replace(/\s*commit;\s*$/i, '')
}

let db

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    do $$ begin create role service_role; exception when duplicate_object then null; end $$;

    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    insert into auth.users(id, email, email_confirmed_at) values
      ('${ADMIN}', 'hey@nomadgossip.com', now()),
      ('${OWNER}', 'owner@example.com', now());

    create or replace function auth.uid() returns uuid language sql stable as $$
      select '${ADMIN}'::uuid
    $$;

    create or replace function public.directory_is_admin() returns boolean
    language sql stable set search_path = '' as $$
      select true
    $$;

    create table public.directory_legacy_claims (
      legacy_id text primary key,
      payload jsonb not null,
      contact_email text not null,
      published boolean not null default false
    );

    create table public.directory_managed_listings (
      id uuid primary key,
      owner_id uuid not null,
      legacy_id text unique,
      draft jsonb,
      published jsonb,
      status text not null,
      owner_hidden boolean not null default false,
      version integer not null default 1,
      updated_at timestamptz default now(),
      created_at timestamptz default now()
    );

    create table public.directory_sponsorships (
      listing_id uuid primary key references public.directory_managed_listings(id),
      user_id uuid not null,
      stripe_customer_id text not null,
      stripe_subscription_id text not null unique,
      status text not null,
      current_period_end timestamptz not null,
      plan text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.directory_review_orders (
      id uuid primary key default gen_random_uuid(),
      listing_id uuid not null references public.directory_managed_listings(id),
      user_id uuid not null,
      offer text not null,
      stripe_session_id text not null unique,
      payment_intent text,
      amount integer not null,
      currency text not null default 'eur',
      status text not null,
      featured_until timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    insert into public.directory_managed_listings(id, owner_id, legacy_id, draft, published, status)
    values
      (
        '${MANAGED}',
        '${OWNER}',
        null,
        '{"title":"Managed Only","category":"App"}'::jsonb,
        '{"title":"Managed Only","category":"App"}'::jsonb,
        'approved'
      ),
      (
        '${LEGACY_MANAGED}',
        '${OWNER}',
        '${LEGACY_ID}',
        '{"title":"Legacy Linked","category":"Coliving"}'::jsonb,
        '{"title":"Legacy Linked","category":"Coliving"}'::jsonb,
        'approved'
      );

    insert into public.directory_legacy_claims(legacy_id, payload, contact_email, published)
    values
      (
        '${UNCLAIMED_LEGACY}',
        '{"title":"Unclaimed Legacy","category":"Coworking"}'::jsonb,
        'legacy@example.com',
        true
      );
  `)

  const migration = readFileSync(
    join(migrationsDir, '20261221000001_directory_manual_sponsorships.sql'),
    'utf8',
  )
  await db.exec(stripTx(migration))
  const labelMigration = readFileSync(
    join(migrationsDir, '20261221000003_directory_manual_sponsorship_label.sql'),
    'utf8',
  )
  await db.exec(stripTx(labelMigration))
})

afterAll(async () => {
  await db?.close()
})

describe('directory_manual_sponsorships (PGlite)', () => {
  test('admin can add managed and legacy-only comps; public RPC returns both id formats + badge_label', async () => {
    const managedId = await db.query(
      `select public.directory_admin_add_manual_sponsorship(
        '${MANAGED}'::uuid,
        null,
        now() - interval '1 day',
        now() + interval '30 days',
        'comp managed',
        'Partner'
      ) as id`,
    )
    expect(managedId.rows[0]?.id).toBeTruthy()

    const legacyLinked = await db.query(
      `select public.directory_admin_add_manual_sponsorship(
        '${LEGACY_MANAGED}'::uuid,
        null,
        now() - interval '1 day',
        now() + interval '30 days',
        'comp legacy linked',
        'Featured'
      ) as id`,
    )
    expect(legacyLinked.rows[0]?.id).toBeTruthy()

    const unclaimed = await db.query(
      `select public.directory_admin_add_manual_sponsorship(
        null,
        '${UNCLAIMED_LEGACY}',
        now() - interval '1 day',
        now() + interval '30 days',
        'comp unclaimed'
      ) as id`,
    )
    expect(unclaimed.rows[0]?.id).toBeTruthy()

    const active = await db.query(
      `select listing_id, badge_label from public.directory_public_active_sponsorships() order by 1`,
    )
    const ids = active.rows.map((row) => row.listing_id)
    expect(ids).toContain(MANAGED)
    expect(ids).toContain(LEGACY_ID)
    expect(ids).toContain(UNCLAIMED_LEGACY)
    const byId = new Map(active.rows.map((row) => [row.listing_id, row.badge_label]))
    expect(byId.get(MANAGED)).toBe('Partner')
    expect(byId.get(LEGACY_ID)).toBe('Featured')
    expect(byId.get(UNCLAIMED_LEGACY)).toBe('Featured')
  })

  test('scheduled comps are hidden until starts_at; ending removes them', async () => {
    let rejected = false
    try {
      await db.query(
        `select public.directory_admin_add_manual_sponsorship(
          null,
          null,
          now() + interval '7 days',
          now() + interval '60 days',
          'scheduled'
        ) as id`,
      )
    } catch {
      rejected = true
    }
    expect(rejected).toBe(true)

    const futureListing = '10000000-0000-4000-8000-000000000099'
    await db.exec(`
      insert into public.directory_managed_listings(id, owner_id, draft, published, status)
      values (
        '${futureListing}',
        '${OWNER}',
        '{"title":"Future","category":"App"}'::jsonb,
        '{"title":"Future","category":"App"}'::jsonb,
        'approved'
      )
    `)

    const addFuture = await db.query(
      `select public.directory_admin_add_manual_sponsorship(
        '${futureListing}'::uuid,
        null,
        now() + interval '7 days',
        now() + interval '60 days',
        'scheduled'
      ) as id`,
    )
    const futureId = addFuture.rows[0].id

    let active = await db.query(`select listing_id from public.directory_public_active_sponsorships()`)
    expect(active.rows.map((row) => row.listing_id)).not.toContain(futureListing)

    await db.query(
      `select public.directory_admin_update_manual_sponsorship(
        '${futureId}'::uuid,
        now() + interval '90 days',
        'extended',
        'Sponsored'
      )`,
    )

    const updated = await db.query(
      `select badge_label, note from public.directory_manual_sponsorships where id = '${futureId}'`,
    )
    expect(updated.rows[0].badge_label).toBe('Sponsored')
    expect(updated.rows[0].note).toBe('extended')

    await db.query(`select public.directory_admin_end_manual_sponsorship('${futureId}'::uuid)`)
    active = await db.query(`select listing_id from public.directory_public_active_sponsorships()`)
    expect(active.rows.map((row) => row.listing_id)).not.toContain(futureListing)

    const ended = await db.query(
      `select ended_at is not null as ended from public.directory_manual_sponsorships where id = '${futureId}'`,
    )
    expect(ended.rows[0].ended).toBe(true)
  })

  test('defaults blank badge_label to Featured and rejects oversized labels', async () => {
    const blankListing = '10000000-0000-4000-8000-000000000088'
    await db.exec(`
      insert into public.directory_managed_listings(id, owner_id, draft, published, status)
      values (
        '${blankListing}',
        '${OWNER}',
        '{"title":"Blank Label","category":"App"}'::jsonb,
        '{"title":"Blank Label","category":"App"}'::jsonb,
        'approved'
      )
    `)
    const blank = await db.query(
      `select public.directory_admin_add_manual_sponsorship(
        '${blankListing}'::uuid,
        null,
        now() - interval '1 hour',
        now() + interval '10 days',
        'blank label',
        '   '
      ) as id`,
    )
    const row = await db.query(
      `select badge_label from public.directory_manual_sponsorships where id = '${blank.rows[0].id}'`,
    )
    expect(row.rows[0].badge_label).toBe('Featured')

    let rejected = false
    try {
      await db.query(
        `select public.directory_admin_add_manual_sponsorship(
          '${blankListing}'::uuid,
          null,
          now(),
          now() + interval '10 days',
          'bad label',
          '${'x'.repeat(40)}'
        )`,
      )
    } catch {
      rejected = true
    }
    expect(rejected).toBe(true)
  })

  test('picker includes managed and unclaimed legacy options', async () => {
    const options = await db.query(
      `select option_key, source from public.directory_admin_featured_listing_options() order by option_key`,
    )
    const keys = options.rows.map((row) => row.option_key)
    expect(keys).toContain(`managed:${MANAGED}`)
    expect(keys).toContain(`managed:${LEGACY_MANAGED}`)
    expect(keys).toContain(`legacy:${UNCLAIMED_LEGACY}`)
  })
})
