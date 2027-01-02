/**
 * PGlite coverage for listing logo validation:
 * - new logos must be WebP on https / /images / storage:// paths
 * - unchanged existing non-WebP logos bypass format re-validation
 * - changed non-WebP external URLs are rejected
 */
import { describe, expect, test, beforeAll, afterAll } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const OWNER = '48935cbf-9a1b-47f5-89ec-e9ed8a126642'
const migrationsDir = join(import.meta.dir, '../supabase/migrations')

function stripTx(sql) {
  return sql.replace(/^begin;\s*/i, '').replace(/\s*commit;\s*$/i, '')
}

function extractCleanPayload(sql) {
  const start = sql.indexOf('create or replace function public.directory_clean_payload(')
  const end = sql.indexOf('revoke all on function public.directory_clean_payload(text, jsonb) from public, anon, authenticated;')
  if (start < 0 || end < 0) throw new Error('directory_clean_payload not found')
  return sql.slice(start, end + 'revoke all on function public.directory_clean_payload(text, jsonb) from public, anon, authenticated;'.length)
}

function extractSaveListing(sql) {
  const start = sql.indexOf('create or replace function public.directory_save_listing(')
  const end = sql.indexOf(
    'grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) to authenticated, service_role;',
  )
  if (start < 0 || end < 0) throw new Error('directory_save_listing not found')
  return sql.slice(
    start,
    end +
      'grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) to authenticated, service_role;'
        .length,
  )
}

let db

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    do $$ begin create role service_role; exception when duplicate_object then null; end $$;

    create schema if not exists auth;
    create schema if not exists storage;
    create or replace function auth.uid() returns uuid language sql stable as $$ select '${OWNER}'::uuid $$;

    create table storage.objects (
      bucket_id text,
      name text
    );
    create or replace function storage.foldername(name text)
    returns text[] language sql immutable as $$
      select string_to_array(name, '/')
    $$;

    create table public.directory_managed_listings (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null,
      draft jsonb not null,
      published jsonb,
      status text not null default 'draft',
      version integer not null default 0,
      review_notes text not null default '',
      updated_at timestamptz not null default now(),
      created_at timestamptz not null default now(),
      contact_first_name text not null default '',
      contact_last_name text not null default '',
      newsletter_opt_in boolean not null default false,
      boost_plan text,
      awaiting_publish_fee boolean not null default false,
      publish_fee_subject boolean not null default false,
      publish_fee_grandfathered boolean not null default false
    );

    create table public.directory_publish_fee_settings (
      id integer primary key,
      enabled boolean not null default false,
      launch_at timestamptz
    );
    insert into public.directory_publish_fee_settings(id, enabled, launch_at) values (1, false, null);

    create or replace function public.directory_publish_fee_test_enabled()
    returns boolean language sql stable set search_path = '' as $$
      select false
    $$;
    create or replace function public.directory_publish_fee_ensure_launch_at()
    returns timestamptz language sql stable set search_path = '' as $$
      select null::timestamptz
    $$;
    create or replace function public.directory_category_requires_publish_fee(p_category text)
    returns boolean language sql immutable as $$ select false $$;
    create or replace function public.directory_category_is_publish_fee_gated_label(p_category text)
    returns boolean language sql immutable as $$ select false $$;
    create or replace function public.directory_listing_has_satisfied_publish_fee(p_id uuid)
    returns boolean language sql stable as $$ select false $$;
    create or replace function public.directory_partnership_rejects_contact(p_value text)
    returns boolean language sql immutable as $$ select false $$;
  `)

  const migration = readFileSync(join(migrationsDir, '20270102000001_directory_listing_logo_formats.sql'), 'utf8')
  await db.exec(stripTx(extractCleanPayload(migration)))
  await db.exec(stripTx(extractSaveListing(migration)))
})

afterAll(async () => {
  await db?.close()
})

const basePayload = {
  title: 'Nomad Cruise',
  description: 'A community cruise for digital nomads with coworking and events at sea.',
  website: 'https://www.nomadcruise.com/',
  category: 'Events',
  location: '',
  special_offer: '',
}

describe('directory_clean_payload listing logos', () => {
  test('accepts WebP storage /images / https paths including slug filenames', async () => {
    for (const image of [
      `storage://${OWNER}/nomad-cruise.webp`,
      `storage://${OWNER}/d0d1a392-93b6-4574-86fb-5f3a4da9ec19.webp`,
      '/images/directory-logos/abc123.webp',
      'https://cdn.example.com/a/logo.webp',
    ]) {
      const row = await db.query(`select public.directory_clean_payload('listing', $1::jsonb)->>'image' as image`, [
        JSON.stringify({ ...basePayload, image }),
      ])
      expect(row.rows[0].image).toBe(image)
    }
  })

  test('rejects new non-WebP logos including external SVG/PNG and non-webp storage', async () => {
    for (const image of [
      `storage://${OWNER}/logo.png`,
      'https://cdn.example.com/a/logo.png',
      'https://cdn.example.com/a/logo.svg',
      '/images/directory-logos/legacy.png',
      'ftp://example.com/x.webp',
    ]) {
      await expect(
        db.query(`select public.directory_clean_payload('listing', $1::jsonb)`, [
          JSON.stringify({ ...basePayload, image }),
        ]),
      ).rejects.toThrow(/PNG, JPG or WebP/i)
    }
  })
})

describe('directory_save_listing unchanged logos', () => {
  test('saves when an unchanged non-WebP PNG URL or query-string legacy URL is kept', async () => {
    const cases = [
      {
        id: '103d909a-82d7-4a07-8c03-a38164ce9cea',
        image: 'https://cdn.files.smartsuite.com/security=p:abc/logo.png',
        title: 'Nomad Magazine PNG',
      },
      {
        id: '203d909a-82d7-4a07-8c03-a38164ce9ceb',
        image: 'https://cdn.example.com/assets/brand.jpg?v=12&x=1',
        title: 'Nomad Magazine Query',
      },
    ]

    for (const item of cases) {
      await db.exec(`
        insert into public.directory_managed_listings(
          id, owner_id, draft, published, status, version
        ) values (
          '${item.id}',
          '${OWNER}',
          '${JSON.stringify({ ...basePayload, title: item.title, image: item.image }).replace(/'/g, "''")}'::jsonb,
          '${JSON.stringify({ ...basePayload, title: item.title, image: item.image }).replace(/'/g, "''")}'::jsonb,
          'approved',
          3
        );
      `)

      const saved = await db.query(
        `select public.directory_save_listing($1::uuid, $2::jsonb, false, 3) as id`,
        [item.id, JSON.stringify({ ...basePayload, title: `${item.title} Updated`, image: item.image })],
      )
      expect(saved.rows[0].id).toBe(item.id)

      const row = await db.query(
        `select draft->>'title' as title, draft->>'image' as image, version from public.directory_managed_listings where id = $1`,
        [item.id],
      )
      expect(row.rows[0].title).toBe(`${item.title} Updated`)
      expect(row.rows[0].image).toBe(item.image)
      expect(Number(row.rows[0].version)).toBe(4)
    }
  })

  test('rejects a changed non-WebP external URL even when the listing previously had a logo', async () => {
    const listingId = '303d909a-82d7-4a07-8c03-a38164ce9cec'
    const previous = 'https://cdn.example.com/old-logo.png'
    const changed = 'https://cdn.example.com/new-logo.png'
    await db.exec(`
      insert into public.directory_managed_listings(
        id, owner_id, draft, published, status, version
      ) values (
        '${listingId}',
        '${OWNER}',
        '${JSON.stringify({ ...basePayload, image: previous }).replace(/'/g, "''")}'::jsonb,
        '${JSON.stringify({ ...basePayload, image: previous }).replace(/'/g, "''")}'::jsonb,
        'approved',
        1
      );
    `)

    await expect(
      db.query(`select public.directory_save_listing($1::uuid, $2::jsonb, false, 1)`, [
        listingId,
        JSON.stringify({ ...basePayload, image: changed }),
      ]),
    ).rejects.toThrow(/PNG, JPG or WebP/i)
  })

  test('saves slug-named storage WebP paths that the old hex-only regex rejected', async () => {
    const listingId = '403d909a-82d7-4a07-8c03-a38164ce9ced'
    const image = `storage://${OWNER}/nomad-cruise.webp`
    await db.exec(`
      insert into storage.objects(bucket_id, name) values
        ('directory-owner-logos', '${OWNER}/nomad-cruise.webp');
      insert into public.directory_managed_listings(
        id, owner_id, draft, published, status, version
      ) values (
        '${listingId}',
        '${OWNER}',
        '${JSON.stringify({ ...basePayload, image }).replace(/'/g, "''")}'::jsonb,
        '${JSON.stringify({ ...basePayload, image }).replace(/'/g, "''")}'::jsonb,
        'approved',
        2
      );
    `)

    const saved = await db.query(
      `select public.directory_save_listing($1::uuid, $2::jsonb, false, 2) as id`,
      [listingId, JSON.stringify({ ...basePayload, title: 'Nomad Cruise Updated', image })],
    )
    expect(saved.rows[0].id).toBe(listingId)
  })
})
