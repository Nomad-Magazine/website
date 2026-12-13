-- Persist the Boost plan chosen on /nomad-directory-add/ Step 4.
-- Plan slugs match the wizard radios: free | monthly | yearly.

begin;

alter table public.directory_managed_listings
  add column if not exists boost_plan text not null default 'free';

alter table public.directory_managed_listings
  drop constraint if exists directory_managed_listings_boost_plan_check;

alter table public.directory_managed_listings
  add constraint directory_managed_listings_boost_plan_check
  check (boost_plan in ('free', 'monthly', 'yearly'));

comment on column public.directory_managed_listings.boost_plan is
  'Private: Boost plan slug chosen at submission (free|monthly|yearly); not charged here';

-- Drop previous signatures so PostgREST keeps a single unambiguous overload.
drop function if exists public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean);
drop function if exists public.directory_save_listing(uuid, jsonb, boolean, integer, text, text);
-- Remove the short-lived authenticated attach RPC if a prior revision of this migration created it.
drop function if exists public.directory_attach_legacy_id(uuid, text);

-- p_boost_plan defaults to null so console edits that omit it preserve the stored plan.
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
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if plan is not null and plan not in ('free', 'monthly', 'yearly') then
    raise exception 'Invalid boost plan.';
  end if;
  clean := public.directory_clean_payload('listing', p_payload);
  if clean->>'image' like 'storage://%' and not exists(
    select 1 from storage.objects where bucket_id='directory-owner-logos' and name=substring(clean->>'image' from 11)
      and (storage.foldername(name))[1]=auth.uid()::text
  ) then raise exception 'Logo unavailable'; end if;
  if p_id is null then
    if (select count(*) from public.directory_managed_listings where owner_id = auth.uid()) >= 25 then
      raise exception 'Listing limit reached. Contact support.';
    end if;
    insert into public.directory_managed_listings(
      owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in, boost_plan
    )
    values(
      auth.uid(),
      clean,
      case when p_submit then 'pending' else 'draft' end,
      trim(coalesce(p_contact_first_name, '')),
      trim(coalesce(p_contact_last_name, '')),
      coalesce(p_newsletter_opt_in, false),
      coalesce(plan, 'free')
    )
    returning id into result;
  else
    update public.directory_managed_listings set
      draft=clean,
      status=case when p_submit then 'pending' else 'draft' end,
      version=version+1,
      review_notes='',
      updated_at=now(),
      contact_first_name=coalesce(nullif(trim(p_contact_first_name), ''), contact_first_name),
      contact_last_name=coalesce(nullif(trim(p_contact_last_name), ''), contact_last_name),
      newsletter_opt_in=coalesce(p_newsletter_opt_in, newsletter_opt_in),
      boost_plan=coalesce(plan, boost_plan)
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
grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) to authenticated;

-- legacy_id attachment after SmartSuite create is service-role only (direct table update from the Worker).
-- Do not expose an authenticated RPC that could re-point another company's SmartSuite id.

commit;
