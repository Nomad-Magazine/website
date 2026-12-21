begin;

-- Fix admin freshness for the 90-day listing check.
--
-- Problem: every managed listing eventually gets a SmartSuite legacy_id (including new
-- console / add-listing submissions). The previous freshness rule treated any non-null
-- legacy_id as a "claimed legacy" row, so brand-new listings showed Freshness: Never.
--
-- Fix: only rows that exist in directory_legacy_claims are claimed-from-legacy.
-- Console listings (even with a SmartSuite id) use coalesce(last_confirmed_at, updated_at, created_at).
--
-- Claimed legacy that was content-edited after claim (including edits later approved so
-- draft == published again) uses updated_at. Logo-only path rewrites
-- (/images/directory-logos/... vs storage://...) are ignored via content signature.
--
-- Keep the same argument signature; add claimed_from_legacy return column (extra column —
-- existing callers that ignore unknown fields keep working).
-- Postgres cannot change a RETURNS TABLE shape via CREATE OR REPLACE, so drop first when
-- upgrading from 20261218000001, then recreate grants.

-- Content fields that count as a real owner edit (image excluded: logo path rewrites).
create or replace function public.directory_listing_content_signature(p jsonb)
returns jsonb
language sql
immutable
parallel safe
set search_path = ''
as $$
  select jsonb_build_object(
    'title', trim(both from coalesce(p->>'title', '')),
    'description', trim(both from coalesce(p->>'description', '')),
    'website', trim(both from coalesce(p->>'website', '')),
    'category', trim(both from coalesce(p->>'category', '')),
    'location', trim(both from coalesce(p->>'location', '')),
    'special_offer', trim(both from coalesce(p->>'special_offer', ''))
  );
$$;

revoke all on function public.directory_listing_content_signature(jsonb) from public, anon;
grant execute on function public.directory_listing_content_signature(jsonb) to authenticated, service_role;

drop function if exists public.directory_admin_listing_freshness(boolean);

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
  freshness_at timestamptz,
  claimed_from_legacy boolean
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
        when l.last_confirmed_at is not null then l.last_confirmed_at
        -- Console / add-listing (SmartSuite legacy_id may exist without a legacy claim row).
        when c.legacy_id is null then coalesce(l.updated_at, l.created_at)
        -- Claimed legacy: pending owner edit (draft ≠ published), including hide/review-safe check.
        when l.draft is distinct from l.published then l.updated_at
        -- Claimed legacy: content changed after claim (approved edits restore draft == published).
        when public.directory_listing_content_signature(l.published)
          is distinct from public.directory_listing_content_signature(c.payload)
          then l.updated_at
        -- Claimed legacy: never confirmed and never content-edited (claim-time stamps ignored).
        else null::timestamptz
      end as freshness_at,
      (c.legacy_id is not null) as claimed_from_legacy
    from public.directory_managed_listings l
    left join public.directory_legacy_claims c on c.legacy_id = l.legacy_id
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
      null::timestamptz as freshness_at,
      true as claimed_from_legacy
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
