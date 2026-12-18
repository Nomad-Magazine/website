-- 1) Category-switch: mark subject when moving from a free stored category into a gated
--    one for post-launch unpublished rows, regardless of status (draft/pending/rejected).
-- 2) Grandfather listings submitted while the fee was off / existing at first enable.
-- 3) Stamp launch_at only when the fee is first enabled (not at migration apply).
-- Settings RLS already enabled in 000004; re-assert revoke here.

begin;

alter table public.directory_publish_fee_settings
  alter column launch_at drop not null;

-- Clear any stamp from an older 000004 that used now() at apply time.
update public.directory_publish_fee_settings
  set launch_at = null
  where id = 1;

alter table public.directory_publish_fee_settings enable row level security;
revoke all on table public.directory_publish_fee_settings from public, anon, authenticated;

alter table public.directory_managed_listings
  add column if not exists publish_fee_grandfathered boolean not null default false;

comment on column public.directory_managed_listings.publish_fee_grandfathered is
  'True when this listing was submitted while the fee was off, or existed when the fee was first enabled. Never becomes a fee subject.';

-- Category label membership (ignores the on/off switch).
create or replace function public.directory_category_is_publish_fee_gated_label(p_category text)
returns boolean
language sql
immutable
parallel safe
as $$
  select nullif(btrim(coalesce(p_category, '')), '') in ('eSim', 'TravelTech', 'Software', 'App');
$$;

create or replace function public.directory_category_requires_publish_fee(p_category text)
returns boolean
language sql
immutable
parallel safe
as $$
  select public.directory_publish_fee_test_enabled()
    and public.directory_category_is_publish_fee_gated_label(p_category);
$$;

revoke all on function public.directory_category_is_publish_fee_gated_label(text) from public, anon;
grant execute on function public.directory_category_is_publish_fee_gated_label(text) to authenticated, service_role;
revoke all on function public.directory_category_requires_publish_fee(text) from public, anon;
grant execute on function public.directory_category_requires_publish_fee(text) to authenticated, service_role;

-- Stamp launch_at on first enable and grandfather every listing that already exists.
create or replace function public.directory_publish_fee_ensure_launch_at()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_launch timestamptz;
begin
  if not public.directory_publish_fee_test_enabled() then
    return (select launch_at from public.directory_publish_fee_settings where id = 1);
  end if;

  select launch_at into current_launch
  from public.directory_publish_fee_settings
  where id = 1
  for update;

  if current_launch is not null then
    return current_launch;
  end if;

  update public.directory_publish_fee_settings
    set launch_at = now()
    where id = 1
    returning launch_at into current_launch;

  -- Everything that already existed is exempt from becoming a fee subject later.
  update public.directory_managed_listings
    set publish_fee_grandfathered = true
    where publish_fee_grandfathered = false
      and publish_fee_subject = false;

  return current_launch;
end;
$$;

revoke all on function public.directory_publish_fee_ensure_launch_at() from public, anon;
grant execute on function public.directory_publish_fee_ensure_launch_at() to authenticated, service_role;

create or replace function public.directory_publish_fee_launch_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select launch_at from public.directory_publish_fee_settings where id = 1;
$$;

revoke all on function public.directory_publish_fee_launch_at() from public, anon;
grant execute on function public.directory_publish_fee_launch_at() to authenticated, service_role;

drop function if exists public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text);

create function public.directory_save_listing(
  p_id uuid,
  p_payload jsonb,
  p_submit boolean default false,
  p_version integer default 0,
  p_contact_first_name text default '',
  p_contact_last_name text default '',
  p_newsletter_opt_in boolean default false,
  p_boost_plan text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
  clean jsonb;
  plan text := nullif(btrim(lower(coalesce(p_boost_plan, ''))), '');
  category text;
  subject boolean := false;
  grandfathered boolean := false;
  satisfied boolean := false;
  needs_fee boolean := false;
  next_status text;
  next_awaiting boolean := false;
  row_published boolean := false;
  row_created_at timestamptz;
  stored_category text;
  fee_on boolean := public.directory_publish_fee_test_enabled();
  launch_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if plan is not null and plan not in ('free', 'monthly', 'yearly') then
    raise exception 'Invalid boost plan.';
  end if;
  clean := public.directory_clean_payload('listing', p_payload);
  category := nullif(btrim(coalesce(clean->>'category', '')), '');
  if clean->>'image' like 'storage://%' and not exists(
    select 1 from storage.objects where bucket_id='directory-owner-logos' and name=substring(clean->>'image' from 11)
      and (storage.foldername(name))[1]=auth.uid()::text
  ) then raise exception 'Logo unavailable'; end if;

  -- Stamp launch + grandfather existing rows the first time the fee is on.
  launch_at := public.directory_publish_fee_ensure_launch_at();

  if p_id is null then
    if (select count(*) from public.directory_managed_listings where owner_id = auth.uid()) >= 25 then
      raise exception 'Listing limit reached. Contact support.';
    end if;
    subject := public.directory_category_requires_publish_fee(category);
    -- Submitted while the fee is off → forever exempt from becoming a subject.
    grandfathered := p_submit and not fee_on;
    needs_fee := subject;
    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;
    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and not p_submit;
    insert into public.directory_managed_listings(
      owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in,
      boost_plan, awaiting_publish_fee, publish_fee_subject, publish_fee_grandfathered
    )
    values(
      auth.uid(),
      clean,
      next_status,
      trim(coalesce(p_contact_first_name, '')),
      trim(coalesce(p_contact_last_name, '')),
      coalesce(p_newsletter_opt_in, false),
      coalesce(plan, 'free'),
      next_awaiting,
      subject,
      grandfathered
    )
    returning id into result;
  else
    select
      publish_fee_subject,
      publish_fee_grandfathered,
      (published is not null),
      created_at,
      nullif(btrim(coalesce(
        draft->>'category',
        published->>'category',
        ''
      )), '')
    into subject, grandfathered, row_published, row_created_at, stored_category
    from public.directory_managed_listings
    where id = p_id and owner_id = auth.uid();
    if not found then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;

    -- Re-read grandfathered after ensure_launch_at may have flipped existing rows.
    select publish_fee_grandfathered into grandfathered
    from public.directory_managed_listings
    where id = p_id and owner_id = auth.uid();

    if p_submit and not fee_on then
      grandfathered := true;
    end if;

    -- Post-enable: unpublished listing whose stored category was free, moving into gated → subject.
    -- Exempt: grandfathered, already subject, published/legacy, created before launch_at,
    -- or already submitted in a gated category (stored label is gated).
    if (not subject)
      and (not grandfathered)
      and public.directory_category_requires_publish_fee(category)
      and not row_published
      and not public.directory_category_is_publish_fee_gated_label(stored_category)
      and row_created_at is not null
      and launch_at is not null
      and row_created_at >= launch_at
    then
      subject := true;
    end if;

    satisfied := public.directory_listing_has_satisfied_publish_fee(p_id);
    needs_fee := subject
      and public.directory_category_requires_publish_fee(category)
      and not satisfied;

    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;

    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and next_status = 'draft';

    update public.directory_managed_listings set
      draft=clean,
      status=next_status,
      version=version+1,
      review_notes='',
      updated_at=now(),
      contact_first_name=coalesce(nullif(trim(p_contact_first_name), ''), contact_first_name),
      contact_last_name=coalesce(nullif(trim(p_contact_last_name), ''), contact_last_name),
      newsletter_opt_in=coalesce(p_newsletter_opt_in, newsletter_opt_in),
      boost_plan=coalesce(plan, boost_plan),
      awaiting_publish_fee=next_awaiting,
      publish_fee_subject=subject,
      publish_fee_grandfathered=grandfathered
    where id=p_id and owner_id=auth.uid() and version=p_version
    returning id into result;
    if result is null then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) from public, anon;
grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) to authenticated, service_role;

comment on column public.directory_managed_listings.publish_fee_subject is
  'True when this listing is under the publish-fee test (gated create, or post-launch free→gated category switch). Grandfathered / pre-launch rows stay false.';

commit;
