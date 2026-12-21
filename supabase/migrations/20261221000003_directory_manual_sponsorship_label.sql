begin;

-- Custom public badge label for admin manual / comped Spotlight placements.
alter table public.directory_manual_sponsorships
  add column if not exists badge_label text not null default 'Featured';

alter table public.directory_manual_sponsorships
  drop constraint if exists directory_manual_sponsorships_badge_label_len;

alter table public.directory_manual_sponsorships
  add constraint directory_manual_sponsorships_badge_label_len
  check (char_length(trim(badge_label)) between 1 and 32);

-- Public active sponsorships: listing id + display badge.
drop function if exists public.directory_public_active_sponsorships();

create or replace function public.directory_public_active_sponsorships()
returns table(listing_id text, badge_label text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(l.legacy_id, l.id::text), 'Sponsored'::text
  from public.directory_sponsorships s
  join public.directory_managed_listings l on l.id = s.listing_id
  where s.status in ('active', 'trialing')
    and s.current_period_end > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved'

  union

  select coalesce(l.legacy_id, l.id::text), 'Featured'::text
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
  select coalesce(l.legacy_id, l.id::text), trim(m.badge_label)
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
  select btrim(m.legacy_id), trim(m.badge_label)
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

-- Recreate add RPC with badge_label (drop prior overloads first).
drop function if exists public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text);
drop function if exists public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text, text);

create or replace function public.directory_admin_add_manual_sponsorship(
  p_listing_id uuid,
  p_legacy_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_note text default '',
  p_badge_label text default 'Featured'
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
  v_badge text := btrim(coalesce(nullif(btrim(coalesce(p_badge_label, '')), ''), 'Featured'));
begin
  if auth.uid() is null or not public.directory_is_admin() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;

  if char_length(v_badge) < 1 or char_length(v_badge) > 32 then
    raise exception 'Badge label must be 1–32 characters' using errcode = '22023';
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
    badge_label,
    created_by
  )
  values (
    v_listing_id,
    v_legacy_id,
    v_starts,
    v_ends,
    v_note,
    v_badge,
    auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text, text)
  from public, anon;
grant execute on function public.directory_admin_add_manual_sponsorship(uuid, text, timestamptz, timestamptz, text, text)
  to authenticated, service_role;

drop function if exists public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text);
drop function if exists public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text, text);

create or replace function public.directory_admin_update_manual_sponsorship(
  p_id uuid,
  p_ends_at timestamptz,
  p_note text default null,
  p_badge_label text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.directory_manual_sponsorships%rowtype;
  v_badge text;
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

  if p_badge_label is null then
    v_badge := v_row.badge_label;
  else
    v_badge := btrim(p_badge_label);
    if char_length(v_badge) < 1 or char_length(v_badge) > 32 then
      raise exception 'Badge label must be 1–32 characters' using errcode = '22023';
    end if;
  end if;

  update public.directory_manual_sponsorships
  set
    ends_at = p_ends_at,
    note = case when p_note is null then note else left(p_note, 500) end,
    badge_label = v_badge,
    updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text, text)
  from public, anon;
grant execute on function public.directory_admin_update_manual_sponsorship(uuid, timestamptz, text, text)
  to authenticated, service_role;

commit;
