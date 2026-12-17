begin;

-- Owner confirmation that a live listing is still accurate.
-- Nullable column; existing rows stay null (no backfill).
--
-- Apply order vs publish-fee PR (#111 / 2026121700000*):
-- This migration does NOT recreate directory_save_listing, so either order is safe:
--   - #111 first or second: fee-gate body stays intact
--   - #112 first or second: last_confirmed_at + confirm RPC + draft-edit trigger stay intact
-- Edits count as confirmation via the trigger below (fires when draft changes), not via
-- rewriting directory_save_listing.

alter table public.directory_managed_listings
  add column if not exists last_confirmed_at timestamptz;

comment on column public.directory_managed_listings.last_confirmed_at is
  'When the owner last confirmed the listing is still accurate, or last successful draft edit. Null means never confirmed after this feature shipped.';

create index if not exists directory_managed_listings_last_confirmed_at
  on public.directory_managed_listings (last_confirmed_at);

-- Owner-only confirm. Requires a published (live) listing; does not bump version.
create or replace function public.directory_confirm_listing(p_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  confirmed timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  update public.directory_managed_listings
  set last_confirmed_at = now()
  where id = p_id
    and owner_id = auth.uid()
    and published is not null
  returning last_confirmed_at into confirmed;

  if confirmed is null then
    raise exception 'Listing unavailable or not eligible to confirm. Reload and try again.';
  end if;

  return confirmed;
end;
$$;

revoke all on function public.directory_confirm_listing(uuid) from public, anon;
grant execute on function public.directory_confirm_listing(uuid) to authenticated, service_role;

-- Successful owner draft edits count as confirmation (hide/show and other version bumps leave draft unchanged).
create or replace function public.directory_touch_last_confirmed_on_draft_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.draft is distinct from old.draft then
    new.last_confirmed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists directory_managed_listings_touch_last_confirmed on public.directory_managed_listings;
create trigger directory_managed_listings_touch_last_confirmed
  before update on public.directory_managed_listings
  for each row
  execute function public.directory_touch_last_confirmed_on_draft_edit();

-- Admin freshness for 90-day review: managed live rows + unclaimed published legacy claims.
-- Claim-time created_at/updated_at are NOT freshness for claimed legacy (version = 1, no confirm).
create or replace function public.directory_admin_listing_freshness(
  p_exclude_coworking_coliving boolean default true
)
returns table(
  row_key text,
  source text,
  managed_id uuid,
  legacy_id text,
  title text,
  category text,
  contact_email text,
  claimed boolean,
  status text,
  version integer,
  last_confirmed_at timestamptz,
  updated_at timestamptz,
  created_at timestamptz,
  freshness_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required';
  end if;

  return query
  with managed as (
    select
      ('managed:' || l.id::text) as row_key,
      'managed'::text as source,
      l.id as managed_id,
      l.legacy_id,
      coalesce(nullif(btrim(l.published->>'title'), ''), nullif(btrim(l.draft->>'title'), ''), l.id::text) as title,
      coalesce(nullif(btrim(l.published->>'category'), ''), nullif(btrim(l.draft->>'category'), ''), '') as category,
      coalesce(
        (select lower(u.email) from auth.users u where u.id = l.owner_id),
        ''
      ) as contact_email,
      true as claimed,
      l.status,
      l.version,
      l.last_confirmed_at,
      l.updated_at,
      l.created_at,
      case
        -- Claimed legacy that was never confirmed and never edited after claim: not fresh.
        when l.legacy_id is not null
          and l.last_confirmed_at is null
          and l.version <= 1
        then null::timestamptz
        when l.last_confirmed_at is not null then l.last_confirmed_at
        when l.legacy_id is not null and l.version > 1 then l.updated_at
        when l.legacy_id is null then coalesce(l.last_confirmed_at, l.updated_at, l.created_at)
        else null::timestamptz
      end as freshness_at
    from public.directory_managed_listings l
    where l.published is not null
  ),
  unclaimed as (
    select
      ('legacy:' || c.legacy_id) as row_key,
      'legacy_unclaimed'::text as source,
      null::uuid as managed_id,
      c.legacy_id,
      coalesce(nullif(btrim(c.payload->>'title'), ''), c.legacy_id) as title,
      coalesce(nullif(btrim(c.payload->>'category'), ''), '') as category,
      lower(c.contact_email) as contact_email,
      false as claimed,
      'unclaimed'::text as status,
      0 as version,
      null::timestamptz as last_confirmed_at,
      null::timestamptz as updated_at,
      null::timestamptz as created_at,
      null::timestamptz as freshness_at
    from public.directory_legacy_claims c
    where c.published = true
      and not exists (
        select 1 from public.directory_managed_listings m where m.legacy_id = c.legacy_id
      )
  ),
  combined as (
    select * from managed
    union all
    select * from unclaimed
  )
  select c.*
  from combined c
  where (
    not p_exclude_coworking_coliving
    or lower(c.category) not in ('coworking', 'coliving')
  )
  order by c.freshness_at nulls first, c.title;
end;
$$;

revoke all on function public.directory_admin_listing_freshness(boolean) from public, anon;
grant execute on function public.directory_admin_listing_freshness(boolean) to authenticated, service_role;

commit;
