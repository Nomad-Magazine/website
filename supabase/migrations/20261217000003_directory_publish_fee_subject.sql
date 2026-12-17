-- Grandfather pre-launch listings: only brand-new gated creates are fee subjects.
-- Also re-grants service_role on directory_save_listing (matches production).

begin;

alter table public.directory_managed_listings
  add column if not exists publish_fee_subject boolean not null default false;

comment on column public.directory_managed_listings.publish_fee_subject is
  'True only when this listing was created under the publish-fee test in a gated category. Pre-launch rows stay false and are never charged.';

-- Fee already satisfied once (paid or refunded) — reject+refund resubmits are free.
create or replace function public.directory_listing_has_satisfied_publish_fee(p_listing_id uuid)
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
      and status in ('paid', 'refunded')
  );
$$;

revoke all on function public.directory_listing_has_satisfied_publish_fee(uuid) from public, anon;
grant execute on function public.directory_listing_has_satisfied_publish_fee(uuid) to authenticated, service_role;

-- Keep paid-only helper for call sites that need an active paid order.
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
  satisfied boolean := false;
  needs_fee boolean := false;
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
    -- Only brand-new gated creates (while the test is on) become fee subjects.
    subject := public.directory_category_requires_publish_fee(category);
    needs_fee := subject;
    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;
    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and not p_submit;
    insert into public.directory_managed_listings(
      owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in,
      boost_plan, awaiting_publish_fee, publish_fee_subject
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
      subject
    )
    returning id into result;
  else
    select publish_fee_subject
      into subject
      from public.directory_managed_listings
      where id = p_id and owner_id = auth.uid();
    if not found then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;

    -- Never flip publish_fee_subject to true on update (grandfathers pre-launch rows).
    satisfied := public.directory_listing_has_satisfied_publish_fee(p_id);
    -- Subject + gated category + unpaid/unsatisfied → fee required.
    -- Switching away to a free category allows submit; switching back still requires fee.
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
