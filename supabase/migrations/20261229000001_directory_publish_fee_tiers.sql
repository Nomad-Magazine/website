-- Conversion Test 5: Basic (€19) vs Featured Profile (€49) one-time publish tiers.
-- Deploy TS with tiersEnabled=false first (safe). Then apply this migration, then set
-- DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled=true and/or DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=true.
-- Roll back UX to Test 4: tiersEnabled false / DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=false
-- (no SQL toggle — the TS/env switch is authoritative).
-- Existing paid orders, grandfathered listings, Verified, and Monthly Spotlight are unchanged.

begin;

-- Persist chosen tier on the listing (set only after verified Stripe payment when Test 5 is on).
alter table public.directory_managed_listings
  add column if not exists publish_tier text;

alter table public.directory_managed_listings
  drop constraint if exists directory_managed_listings_publish_tier_check;

alter table public.directory_managed_listings
  add constraint directory_managed_listings_publish_tier_check
  check (publish_tier is null or publish_tier in ('basic', 'featured_profile'));

comment on column public.directory_managed_listings.publish_tier is
  'Paid publish tier after verified Checkout: basic (€19) or featured_profile (€49). Null until paid (or pre-Test-5).';

-- Tier on publish-fee orders (amounts still authoritative via amount column).
alter table public.directory_publish_fee_orders
  add column if not exists tier text;

alter table public.directory_publish_fee_orders
  drop constraint if exists directory_publish_fee_orders_tier_check;

alter table public.directory_publish_fee_orders
  add constraint directory_publish_fee_orders_tier_check
  check (tier is null or tier in ('basic', 'featured_profile'));

comment on column public.directory_publish_fee_orders.tier is
  'Publish tier purchased: basic or featured_profile. Null on pre-Test-5 rows (treat as basic).';

-- Featured Profile extended fields (owner-editable via server API only; unlocked after featured payment).
create table if not exists public.directory_featured_profiles (
  listing_id uuid primary key references public.directory_managed_listings(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '',
  pricing_model text not null default '',
  best_for text not null default '',
  features jsonb not null default '["","",""]'::jsonb,
  faqs jsonb not null default '[{"question":"","answer":""}]'::jsonb,
  screenshots jsonb not null default '[]'::jsonb,
  profile_complete boolean not null default false,
  -- Approved public snapshot. Null until listing approval promotes the draft.
  published jsonb,
  status text not null default 'draft'
    check (status in ('draft', 'pending', 'approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- In case the table already existed from an earlier Test 5 draft without these columns:
alter table public.directory_featured_profiles
  add column if not exists published jsonb;
alter table public.directory_featured_profiles
  add column if not exists status text not null default 'draft';

alter table public.directory_featured_profiles
  drop constraint if exists directory_featured_profiles_status_check;
alter table public.directory_featured_profiles
  add constraint directory_featured_profiles_status_check
  check (status in ('draft', 'pending', 'approved'));

create index if not exists directory_featured_profiles_owner
  on public.directory_featured_profiles(owner_id);

comment on table public.directory_featured_profiles is
  'Extended Featured Profile page content. Seeded after verified featured_profile payment; drafts promote to published on listing approval. Writes are service-role only.';

alter table public.directory_featured_profiles enable row level security;

-- Owners may read their own rows; all inserts/updates go through service role (validated API).
revoke all on public.directory_featured_profiles from anon, authenticated;
grant select on public.directory_featured_profiles to authenticated;
grant all on public.directory_featured_profiles to service_role;

drop policy if exists "Owners read own featured profiles" on public.directory_featured_profiles;
drop policy if exists "Owners update own featured profiles" on public.directory_featured_profiles;
drop policy if exists "No direct owner insert of featured profiles" on public.directory_featured_profiles;

create policy "Owners read own featured profiles"
  on public.directory_featured_profiles
  for select
  to authenticated
  using (
    owner_id = auth.uid()
    or exists (
      select 1 from public.directory_admins a where a.user_id = auth.uid()
    )
  );

-- No insert/update/delete policies for authenticated — prevents listing_id swaps and
-- unvalidated screenshot URLs via PostgREST. Service role bypasses RLS for API writes.

-- Public: approved featured profiles (for SSR project pages without rebuild).
-- Reads only the published snapshot so pending owner edits stay off the public page.
create or replace function public.directory_public_featured_profile(p_listing_id text default null)
returns table(
  listing_id text,
  public_id text,
  title text,
  category text,
  description text,
  website text,
  image text,
  location text,
  special_offer text,
  body text,
  pricing_model text,
  best_for text,
  features jsonb,
  faqs jsonb,
  screenshots jsonb,
  profile_complete boolean,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id::text,
    coalesce(l.legacy_id, l.id::text),
    coalesce(l.published->>'title', ''),
    coalesce(l.published->>'category', ''),
    coalesce(l.published->>'description', ''),
    coalesce(l.published->>'website', ''),
    coalesce(l.published->>'image', ''),
    coalesce(l.published->>'location', ''),
    coalesce(l.published->>'special_offer', ''),
    coalesce(fp.published->>'body', ''),
    coalesce(fp.published->>'pricing_model', ''),
    coalesce(fp.published->>'best_for', ''),
    coalesce(fp.published->'features', '[]'::jsonb),
    coalesce(fp.published->'faqs', '[]'::jsonb),
    coalesce(fp.published->'screenshots', '[]'::jsonb),
    coalesce((fp.published->>'profile_complete')::boolean, fp.profile_complete),
    fp.updated_at
  from public.directory_featured_profiles fp
  join public.directory_managed_listings l on l.id = fp.listing_id
  where l.published is not null
    and not l.owner_hidden
    and l.publish_tier = 'featured_profile'
    and fp.published is not null
    and fp.status = 'approved'
    and (
      p_listing_id is null
      or l.id::text = p_listing_id
      or coalesce(l.legacy_id, '') = p_listing_id
    )
  order by fp.updated_at desc;
$$;

revoke all on function public.directory_public_featured_profile(text) from public;
grant execute on function public.directory_public_featured_profile(text) to anon, authenticated, service_role;

-- Compact id list for directory cards (SSR) and sitemap.
create or replace function public.directory_public_featured_profile_ids()
returns table(listing_id text, public_id text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id::text,
    coalesce(l.legacy_id, l.id::text),
    fp.updated_at
  from public.directory_featured_profiles fp
  join public.directory_managed_listings l on l.id = fp.listing_id
  where l.published is not null
    and not l.owner_hidden
    and l.publish_tier = 'featured_profile'
    and fp.published is not null
    and fp.status = 'approved';
$$;

revoke all on function public.directory_public_featured_profile_ids() from public;
grant execute on function public.directory_public_featured_profile_ids() to anon, authenticated, service_role;

commit;
