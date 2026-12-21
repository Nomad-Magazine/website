begin;

-- Admin-managed / comped Featured + Sponsored placements.
-- Kept separate from directory_sponsorships (Stripe-only) so billing sync cannot clobber comps.

create table public.directory_manual_sponsorships (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.directory_managed_listings(id) on delete cascade,
  legacy_id text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint directory_manual_sponsorships_target check (
    listing_id is not null
    or (legacy_id is not null and length(btrim(legacy_id)) > 0)
  ),
  constraint directory_manual_sponsorships_ends_after_starts check (ends_at > starts_at)
);

create index directory_manual_sponsorships_active
  on public.directory_manual_sponsorships(starts_at, ends_at)
  where ended_at is null;

create index directory_manual_sponsorships_listing
  on public.directory_manual_sponsorships(listing_id)
  where listing_id is not null;

create index directory_manual_sponsorships_legacy
  on public.directory_manual_sponsorships(legacy_id)
  where legacy_id is not null;

-- One open (not admin-ended) placement per managed listing or legacy id.
create unique index directory_manual_sponsorships_open_listing
  on public.directory_manual_sponsorships(listing_id)
  where ended_at is null and listing_id is not null;

create unique index directory_manual_sponsorships_open_legacy
  on public.directory_manual_sponsorships(legacy_id)
  where ended_at is null and legacy_id is not null;

alter table public.directory_manual_sponsorships enable row level security;
revoke all on public.directory_manual_sponsorships from anon, authenticated;
grant select on public.directory_manual_sponsorships to authenticated;

create policy "Admins read manual sponsorships"
on public.directory_manual_sponsorships
for select to authenticated
using ((select public.directory_is_admin()));

-- Spotlight IDs: Stripe Boost + review Featured month + admin manual/comped placements.
create or replace function public.directory_public_active_sponsorships()
returns table(listing_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(l.legacy_id, l.id::text)
  from public.directory_sponsorships s
  join public.directory_managed_listings l on l.id = s.listing_id
  where s.status in ('active', 'trialing')
    and s.current_period_end > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved'

  union

  select coalesce(l.legacy_id, l.id::text)
  from public.directory_review_orders o
  join public.directory_managed_listings l on l.id = o.listing_id
  where o.offer = 'review_bundle'
    and o.status = 'paid'
    and o.featured_until is not null
    and o.featured_until > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved'

  union

  -- Managed (UUID or legacy_id public id via coalesce).
  select coalesce(l.legacy_id, l.id::text)
  from public.directory_manual_sponsorships m
  join public.directory_managed_listings l on l.id = m.listing_id
  where m.ended_at is null
    and m.starts_at <= now()
    and m.ends_at > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved'

  union

  -- Legacy-only comps (unclaimed SmartSuite / legacy claim id) when no managed row is linked.
  select btrim(m.legacy_id)
  from public.directory_manual_sponsorships m
  where m.listing_id is null
    and m.legacy_id is not null
    and length(btrim(m.legacy_id)) > 0
    and m.ended_at is null
    and m.starts_at <= now()
    and m.ends_at > now()
    and exists (
      select 1
      from public.directory_legacy_claims c
      where c.legacy_id = btrim(m.legacy_id)
        and c.published = true
    )
    and not exists (
      select 1
      from public.directory_managed_listings l
      where l.legacy_id = btrim(m.legacy_id)
        and l.owner_hidden
    );
$$;

revoke all on function public.directory_public_active_sponsorships() from public;
grant execute on function public.directory_public_active_sponsorships() to anon, authenticated;

-- Candidate listings for the admin Featured picker (managed live + unclaimed published legacy).
create or replace function public.directory_admin_featured_listing_options()
returns table(
  option_key text,
  managed_id uuid,
  legacy_id text,
  title text,
  category text,
  source text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;

  return query
  select *
  from (
    select
      ('managed:' || l.id::text) as option_key,
      l.id as managed_id,
      l.legacy_id,
      coalesce(nullif(btrim(l.published->>'title'), ''), coalesce(l.legacy_id, l.id::text)) as title,
      coalesce(nullif(btrim(l.published->>'category'), ''), '') as category,
      case when l.legacy_id is not null then 'legacy_managed'::text else 'managed'::text end as source
    from public.directory_managed_listings l
    where l.published is not null
      and l.status = 'approved'
      and not l.owner_hidden

    union all

    select
      ('legacy:' || c.legacy_id) as option_key,
      null::uuid as managed_id,
      c.legacy_id,
      coalesce(nullif(btrim(c.payload->>'title'), ''), c.legacy_id) as title,
      coalesce(nullif(btrim(c.payload->>'category'), ''), '') as category,
      'legacy_unclaimed'::text as source
    from public.directory_legacy_claims c
    where c.published = true
      and not exists (
        select 1 from public.directory_managed_listings m where m.legacy_id = c.legacy_id
      )
  ) options
  order by options.title;
end;
$$;

revoke all on function public.directory_admin_featured_listing_options() from public, anon;
grant execute on function public.directory_admin_featured_listing_options() to authenticated, service_role;

create or replace function public.directory_admin_add_manual_sponsorship(
  p_listing_id uuid,
  p_legacy_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_listing_id uuid := p_listing_id;
  v_legacy_id text := nullif(btrim(coalesce(p_legacy_id, '')), '');
  v_starts timestamptz := coalesce(p_starts_at, now());
  v_ends timestamptz := p_ends_at;
  v_note text := left(coalesce(p_note, ''), 500);
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;

  if v_ends is null or v_ends <= v_starts then
    raise exception 'End date must be after start date' using errcode = '22023';
  end if;

  if v_listing_id is null and v_legacy_id is null then
    raise exception 'Pick a published listing' using errcode = '22023';
  end if;

  if v_listing_id is not null then
    if not exists (
      select 1
      from public.directory_managed_listings l
      where l.id = v_listing_id
        and l.published is not null
        and l.status = 'approved'
        and not l.owner_hidden
    ) then
      raise exception 'Listing must be approved and published' using errcode = '22023';
    end if;
    select l.legacy_id into v_legacy_id
    from public.directory_managed_listings l
    where l.id = v_listing_id;
  else
    -- Resolve to managed row when the legacy claim was already claimed.
    -- Do not SELECT into v_legacy_id — a miss would null it out.
    select l.id into v_listing_id
    from public.directory_managed_listings l
    where l.legacy_id = v_legacy_id
    limit 1;

    if v_listing_id is null then
      if not exists (
        select 1
        from public.directory_legacy_claims c
        where c.legacy_id = v_legacy_id
          and c.published = true
      ) then
        raise exception 'Legacy listing not found or not published' using errcode = '22023';
      end if;
    else
      if not exists (
        select 1
        from public.directory_managed_listings l
        where l.id = v_listing_id
          and l.published is not null
          and l.status = 'approved'
          and not l.owner_hidden
      ) then
        raise exception 'Listing must be approved and published' using errcode = '22023';
      end if;
    end if;
  end if;

  -- Close any prior open row for this target so the unique indexes stay clean.
  update public.directory_manual_sponsorships
  set
    ended_at = least(now(), ends_at),
    updated_at = now()
  where ended_at is null
    and (
      (v_listing_id is not null and listing_id = v_listing_id)
      or (v_legacy_id is not null and legacy_id = v_legacy_id)
    );

  insert into public.directory_manual_sponsorships (
    listing_id,
    legacy_id,
    starts_at,
    ends_at,
    note,
    created_by
  )
  values (
    v_listing_id,
    v_legacy_id,
    v_starts,
    v_ends,
    v_note,
    auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text)
  from public, anon;
grant execute on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text)
  to authenticated, service_role;

create or replace function public.directory_admin_update_manual_sponsorship(
  p_id uuid,
  p_ends_at timestamptz,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.directory_manual_sponsorships%rowtype;
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;

  select * into v_row
  from public.directory_manual_sponsorships
  where id = p_id
  for update;

  if not found then
    raise exception 'Featured card not found' using errcode = 'P0002';
  end if;

  if v_row.ended_at is not null then
    raise exception 'Ended featured cards cannot be edited' using errcode = '22023';
  end if;

  if p_ends_at is null or p_ends_at <= v_row.starts_at then
    raise exception 'End date must be after start date' using errcode = '22023';
  end if;

  update public.directory_manual_sponsorships
  set
    ends_at = p_ends_at,
    note = case when p_note is null then note else left(p_note, 500) end,
    updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text)
  from public, anon;
grant execute on function public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text)
  to authenticated, service_role;

create or replace function public.directory_admin_end_manual_sponsorship(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;

  -- Only stamp ended_at. Do not move ends_at earlier — that can violate
  -- ends_at > starts_at for scheduled (future) placements.
  update public.directory_manual_sponsorships
  set
    ended_at = now(),
    updated_at = now()
  where id = p_id
    and ended_at is null;

  if not found then
    raise exception 'Featured card not found or already ended' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.directory_admin_end_manual_sponsorship(uuid) from public, anon;
grant execute on function public.directory_admin_end_manual_sponsorship(uuid) to authenticated, service_role;

commit;
