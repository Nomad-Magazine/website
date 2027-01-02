/**
 * PGlite coverage for listing screenshot validation:
 * - new screenshots must be WebP uploads in storage:// (external https and /images paths rejected)
 * - empty screenshot is allowed
 * - unchanged existing screenshots bypass format re-validation
 * - storage:// screenshots must be in the owner's own folder of directory-owner-logos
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

  const migration = readFileSync(join(migrationsDir, '20270102000002_directory_listing_screenshot.sql'), 'utf8')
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
  image: '',
  screenshot: '',
}

describe('directory_clean_payload listing screenshots', () => {
  test('accepts empty and WebP storage paths', async () => {
    for (const screenshot of ['', `storage://${OWNER}/homepage.webp`]) {
      const row = await db.query(
        `select public.directory_clean_payload('listing', $1::jsonb)->>'screenshot' as screenshot`,
        [JSON.stringify({ ...basePayload, screenshot })],
      )
      expect(row.rows[0].screenshot).toBe(screenshot)
    }
  })

  test('rejects new non-WebP screenshots and any external or local path', async () => {
    for (const screenshot of [
      `storage://${OWNER}/shot.png`,
      'https://cdn.example.com/a/shot.png',
      '/images/directory-shots/legacy.jpg',
      'https://cdn.example.com/a/shot.webp',
      '/images/directory-shots/abc123.webp',
      'http://cdn.example.com/a/shot.webp',
      'javascript:alert(1)//x.webp',
    ]) {
      await expect(
        db.query(`select public.directory_clean_payload('listing', $1::jsonb)`, [
          JSON.stringify({ ...basePayload, screenshot }),
        ]),
      ).rejects.toThrow(/PNG, JPG or WebP/i)
    }
  })
})

describe('directory_save_listing unchanged screenshots', () => {
  test('saves when an unchanged non-WebP screenshot URL is kept', async () => {
    const listingId = '503d909a-82d7-4a07-8c03-a38164ce9cee'
    const screenshot = 'https://cdn.example.com/legacy-shot.png'
    await db.exec(`
      insert into public.directory_managed_listings(
        id, owner_id, draft, published, status, version
      ) values (
        '${listingId}',
        '${OWNER}',
        '${JSON.stringify({ ...basePayload, screenshot }).replace(/'/g, "''")}'::jsonb,
        '${JSON.stringify({ ...basePayload, screenshot }).replace(/'/g, "''")}'::jsonb,
        'approved',
        2
      );
    `)

    const saved = await db.query(`select public.directory_save_listing($1::uuid, $2::jsonb, false, 2) as id`, [
      listingId,
      JSON.stringify({ ...basePayload, title: 'Nomad Cruise Updated', screenshot }),
    ])
    expect(saved.rows[0].id).toBe(listingId)

    const row = await db.query(
      `select draft->>'title' as title, draft->>'screenshot' as screenshot, version from public.directory_managed_listings where id = $1`,
      [listingId],
    )
    expect(row.rows[0].title).toBe('Nomad Cruise Updated')
    expect(row.rows[0].screenshot).toBe(screenshot)
    expect(Number(row.rows[0].version)).toBe(3)
  })

  test('rejects a changed non-WebP screenshot URL', async () => {
    const listingId = '603d909a-82d7-4a07-8c03-a38164ce9cef'
    const previous = 'https://cdn.example.com/old-shot.png'
    const changed = 'https://cdn.example.com/new-shot.png'
    await db.exec(`
      insert into public.directory_managed_listings(
        id, owner_id, draft, published, status, version
      ) values (
        '${listingId}',
        '${OWNER}',
        '${JSON.stringify({ ...basePayload, screenshot: previous }).replace(/'/g, "''")}'::jsonb,
        '${JSON.stringify({ ...basePayload, screenshot: previous }).replace(/'/g, "''")}'::jsonb,
        'approved',
        1
      );
    `)

    await expect(
      db.query(`select public.directory_save_listing($1::uuid, $2::jsonb, false, 1)`, [
        listingId,
        JSON.stringify({ ...basePayload, screenshot: changed }),
      ]),
    ).rejects.toThrow(/PNG, JPG or WebP/i)
  })
})

describe('directory_save_listing screenshot storage ownership', () => {
  const OTHER = '11111111-2222-4333-8444-555555555555'

  test('accepts an uploaded WebP in the owner folder and rejects other folders or missing files', async () => {
    await db.exec(`insert into storage.objects(bucket_id, name) values
      ('directory-owner-logos', '${OWNER}/own-shot.webp'),
      ('directory-owner-logos', '${OTHER}/other-shot.webp');`)

    const saved = await db.query(`select public.directory_save_listing(null, $1::jsonb, false, 0) as id`, [
      JSON.stringify({ ...basePayload, screenshot: `storage://${OWNER}/own-shot.webp` }),
    ])
    const row = await db.query(`select draft->>'screenshot' as screenshot from public.directory_managed_listings where id = $1`, [
      saved.rows[0].id,
    ])
    expect(row.rows[0].screenshot).toBe(`storage://${OWNER}/own-shot.webp`)

    for (const screenshot of [`storage://${OTHER}/other-shot.webp`, `storage://${OWNER}/missing.webp`]) {
      await expect(
        db.query(`select public.directory_save_listing(null, $1::jsonb, false, 0)`, [
          JSON.stringify({ ...basePayload, screenshot }),
        ]),
      ).rejects.toThrow(/Screenshot unavailable/i)
    }
  })

  test('rejects a new external screenshot URL on save', async () => {
    await expect(
      db.query(`select public.directory_save_listing(null, $1::jsonb, false, 0)`, [
        JSON.stringify({ ...basePayload, screenshot: 'https://tracker.example.com/pixel.webp' }),
      ]),
    ).rejects.toThrow(/PNG, JPG or WebP/i)
  })
})
