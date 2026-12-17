-- Enforce publish fee in directory_save_listing (blocks direct RPC / console bypass).
-- Also tracks refunds that need manual Stripe action.

begin;

alter table public.directory_publish_fee_orders
  add column if not exists refund_manual_needed boolean not null default false;

alter table public.directory_publish_fee_orders
  add column if not exists refund_manual_note text;

comment on column public.directory_publish_fee_orders.refund_manual_needed is
  'True when an automatic Stripe refund could not run; admin must refund manually. Never set status=refunded unless Stripe refund succeeded.';

-- Mirror Test 1 master switch. Default OFF so applying migrations alone never gates listings.
-- Turn on together with Worker env DIRECTORY_PUBLISH_FEE_ENABLED=true (and/or config.enabled).
create or replace function public.directory_publish_fee_test_enabled()
returns boolean
language sql
immutable
parallel safe
as $$
  select false;
$$;

create or replace function public.directory_category_requires_publish_fee(p_category text)
returns boolean
language sql
immutable
parallel safe
as $$
  select public.directory_publish_fee_test_enabled()
    and nullif(btrim(coalesce(p_category, '')), '') in ('eSim', 'TravelTech', 'Software', 'App');
$$;

create or replace function public.directory_listing_has_paid_publish_fee(p_listing_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1
    from public.directory_publish_fee_orders
    where listing_id = p_listing_id
      and status = 'paid'
  );
$$;

revoke all on function public.directory_publish_fee_test_enabled() from public, anon;
revoke all on function public.directory_category_requires_publish_fee(text) from public, anon;
revoke all on function public.directory_listing_has_paid_publish_fee(uuid) from public, anon;
grant execute on function public.directory_publish_fee_test_enabled() to authenticated, service_role;
grant execute on function public.directory_category_requires_publish_fee(text) to authenticated, service_role;
grant execute on function public.directory_listing_has_paid_publish_fee(uuid) to authenticated, service_role;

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
  had_published boolean := false;
  category text;
  needs_fee boolean := false;
  has_paid boolean := false;
  next_status text;
  next_awaiting boolean := false;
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

  if p_id is null then
    if (select count(*) from public.directory_managed_listings where owner_id = auth.uid()) >= 25 then
      raise exception 'Listing limit reached. Contact support.';
    end if;
    needs_fee := public.directory_category_requires_publish_fee(category);
    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;
    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and not p_submit;
    insert into public.directory_managed_listings(
      owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in, boost_plan, awaiting_publish_fee
    )
    values(
      auth.uid(),
      clean,
      next_status,
      trim(coalesce(p_contact_first_name, '')),
      trim(coalesce(p_contact_last_name, '')),
      coalesce(p_newsletter_opt_in, false),
      coalesce(plan, 'free'),
      next_awaiting
    )
    returning id into result;
  else
    select (published is not null)
      into had_published
      from public.directory_managed_listings
      where id = p_id and owner_id = auth.uid();
    if not found then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;

    needs_fee := (not had_published) and public.directory_category_requires_publish_fee(category);
    has_paid := public.directory_listing_has_paid_publish_fee(p_id);

    if p_submit and needs_fee and not has_paid then
      raise exception 'Publish fee required for this category before review.';
    end if;

    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and not has_paid and next_status = 'draft';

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
      awaiting_publish_fee=next_awaiting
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

commit;
