/**
 * PGlite fixtures for directory_admin_listing_freshness (20261218000003).
 * Minimal schema stubs — does not apply production migrations.
 */
import { describe, expect, test, beforeAll, afterAll } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000099'

const claimBase = {
  title: 'The Nomad Creator',
  description: 'Original claim blurb',
  website: 'https://thenomadcreator.com/',
  category: 'TravelTech',
  location: 'Remote',
  special_offer: '',
  image: '/images/directory-logos/6b0e305432113699c52845b9.webp',
}

let db

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    do $$ begin
      create role anon;
    exception when duplicate_object then null;
    end $$;
    do $$ begin
      create role authenticated;
    exception when duplicate_object then null;
    end $$;
    do $$ begin
      create role service_role;
    exception when duplicate_object then null;
    end $$;

    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    insert into auth.users(id, email, email_confirmed_at) values
      ('${ADMIN}', 'hey@nomadgossip.com', now()),
      ('${OWNER}', 'social@thenomadcreator.com', now());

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
      legacy_id text,
      draft jsonb,
      published jsonb,
      status text not null,
      version integer not null default 1,
      last_confirmed_at timestamptz,
      updated_at timestamptz,
      created_at timestamptz
    );
  `)

  const migration = readFileSync(
    join(import.meta.dir, '../supabase/migrations/20261218000003_directory_listing_freshness_claimed_legacy.sql'),
    'utf8',
  )
  await db.exec(migration.replace(/^begin;\s*/i, '').replace(/\s*commit;\s*$/i, ''))

  const publishedEdited = {
    ...claimBase,
    description: 'Updated description after claim',
    image: 'storage://owner/logo.webp',
  }
  const publishedSameContent = {
    ...claimBase,
    image: 'storage://owner/logo.webp',
  }
  const pendingDraft = {
    ...claimBase,
    title: 'Moontel pending edit',
    image: 'storage://owner/logo.webp',
  }
  const consolePublished = {
    title: 'Nomad Magazine',
    description: 'New console listing',
    website: 'https://nomadgossip.com/',
    category: 'Media',
    location: 'Remote',
    special_offer: '',
    image: 'storage://owner/nm.webp',
  }
  const unclaimedPayload = {
    title: 'Unclaimed Café',
    description: 'Still on the old directory',
    website: 'https://example.com/cafe/',
    category: 'Café',
    location: 'Lisbon',
    special_offer: '',
    image: '/images/directory-logos/unclaimed.webp',
  }

  const insertClaim = async (legacyId, payload, email) => {
    await db.query(
      `insert into public.directory_legacy_claims(legacy_id, payload, contact_email, published)
       values ($1, $2::jsonb, $3, true)`,
      [legacyId, JSON.stringify(payload), email],
    )
  }
  const insertManaged = async (row) => {
    await db.query(
      `insert into public.directory_managed_listings(
         id, owner_id, legacy_id, draft, published, status, version, last_confirmed_at, updated_at, created_at
       ) values ($1::uuid, $2::uuid, $3, $4::jsonb, $5::jsonb, $6, $7, null, $8::timestamptz, $9::timestamptz)`,
      [
        row.id,
        OWNER,
        row.legacy_id,
        JSON.stringify(row.draft),
        JSON.stringify(row.published),
        row.status,
        row.version,
        row.updated_at,
        row.created_at,
      ],
    )
  }

  await insertClaim('claim-never-edited', claimBase, 'social@thenomadcreator.com')
  await insertClaim('claim-edited-approved', claimBase, 'social@thenomadcreator.com')
  await insertClaim('claim-pending-edit', claimBase, 'owner@example.com')
  await insertClaim('unclaimed-legacy', unclaimedPayload, 'cafe@example.com')

  await insertManaged({
    id: '10000000-0000-4000-8000-000000000001',
    legacy_id: 'ss-console-only',
    draft: consolePublished,
    published: consolePublished,
    status: 'approved',
    version: 1,
    updated_at: '2026-12-14T00:00:00Z',
    created_at: '2026-12-10T00:00:00Z',
  })
  await insertManaged({
    id: '10000000-0000-4000-8000-000000000002',
    legacy_id: 'claim-never-edited',
    draft: publishedSameContent,
    published: publishedSameContent,
    status: 'approved',
    version: 1,
    updated_at: '2026-12-01T00:00:00Z',
    created_at: '2025-01-01T00:00:00Z',
  })
  await insertManaged({
    id: '10000000-0000-4000-8000-000000000003',
    legacy_id: 'claim-edited-approved',
    draft: publishedEdited,
    published: publishedEdited,
    status: 'approved',
    version: 3,
    updated_at: '2026-12-14T00:00:00Z',
    created_at: '2025-01-01T00:00:00Z',
  })
  await insertManaged({
    id: '10000000-0000-4000-8000-000000000004',
    legacy_id: 'claim-pending-edit',
    draft: pendingDraft,
    published: publishedSameContent,
    status: 'pending',
    version: 2,
    updated_at: '2026-12-16T00:00:00Z',
    created_at: '2025-01-01T00:00:00Z',
  })
})

afterAll(async () => {
  await db?.close()
})

describe('directory_admin_listing_freshness (PGlite)', () => {
  test('classifies console, claimed, pending, and unclaimed rows', async () => {
    const { rows } = await db.query(
      `select title, legacy_id, claimed_from_legacy, freshness_at::text as freshness_at, status, source
       from public.directory_admin_listing_freshness(false)
       order by title`,
    )

    const byLegacy = Object.fromEntries(rows.map((r) => [r.legacy_id, r]))

    expect(byLegacy['ss-console-only'].claimed_from_legacy).toBe(false)
    expect(byLegacy['ss-console-only'].freshness_at).toContain('2026-12-14')

    expect(byLegacy['claim-never-edited'].claimed_from_legacy).toBe(true)
    expect(byLegacy['claim-never-edited'].freshness_at).toBeNull()

    expect(byLegacy['claim-edited-approved'].claimed_from_legacy).toBe(true)
    expect(byLegacy['claim-edited-approved'].freshness_at).toContain('2026-12-14')

    expect(byLegacy['claim-pending-edit'].claimed_from_legacy).toBe(true)
    expect(byLegacy['claim-pending-edit'].freshness_at).toContain('2026-12-16')

    expect(byLegacy['unclaimed-legacy'].source).toBe('legacy_unclaimed')
    expect(byLegacy['unclaimed-legacy'].claimed_from_legacy).toBe(true)
    expect(byLegacy['unclaimed-legacy'].freshness_at).toBeNull()
  })

  test('content signature ignores image-only differences', async () => {
    const { rows } = await db.query(
      `select public.directory_listing_content_signature($1::jsonb)
         = public.directory_listing_content_signature($2::jsonb) as same`,
      [
        JSON.stringify({ ...claimBase, image: '/images/directory-logos/x.webp' }),
        JSON.stringify({ ...claimBase, image: 'storage://owner/x.webp' }),
      ],
    )
    expect(rows[0].same).toBe(true)
  })
})
