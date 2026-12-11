-- Add newsletter opt-in flag to directory submissions
-- This field tracks whether the submitter opted in to the newsletter during form submission

begin;

alter table public.directory_managed_listings
  add column if not exists newsletter_opt_in boolean default false;

comment on column public.directory_managed_listings.newsletter_opt_in is 'Private: whether submitter opted in to newsletter, never shown publicly';

-- Drop old function signature to avoid ambiguous overload
drop function if exists public.directory_save_listing(uuid, jsonb, boolean, integer, text, text);

-- Recreate directory_save_listing with newsletter_opt_in parameter
create function public.directory_save_listing(
  p_id uuid,
  p_payload jsonb,
  p_submit boolean default false,
  p_version integer default 0,
  p_contact_first_name text default '',
  p_contact_last_name text default '',
  p_newsletter_opt_in boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid; clean jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  clean := public.directory_clean_payload('listing', p_payload);
  if clean->>'image' like 'storage://%' and not exists(
    select 1 from storage.objects where bucket_id='directory-owner-logos' and name=substring(clean->>'image' from 11)
      and (storage.foldername(name))[1]=auth.uid()::text
  ) then raise exception 'Logo unavailable'; end if;
  if p_id is null then
    if (select count(*) from public.directory_managed_listings where owner_id = auth.uid()) >= 25 then raise exception 'Listing limit reached. Contact support.'; end if;
    insert into public.directory_managed_listings(owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in)
    values(auth.uid(), clean, case when p_submit then 'pending' else 'draft' end, trim(coalesce(p_contact_first_name, '')), trim(coalesce(p_contact_last_name, '')), coalesce(p_newsletter_opt_in, false))
    returning id into result;
  else
    update public.directory_managed_listings set draft=clean, status=case when p_submit then 'pending' else 'draft' end,
      version=version+1, review_notes='', updated_at=now(),
      contact_first_name=coalesce(nullif(trim(p_contact_first_name), ''), contact_first_name),
      contact_last_name=coalesce(nullif(trim(p_contact_last_name), ''), contact_last_name),
      newsletter_opt_in=coalesce(p_newsletter_opt_in, newsletter_opt_in)
    where id=p_id and owner_id=auth.uid() and version=p_version returning id into result;
    if result is null then raise exception 'Listing unavailable or changed in another tab. Reload and try again.'; end if;
  end if;
  return result;
end;
$$;

-- Grant execute on new signature (same as original grant)
revoke all on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean) from public, anon;
grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean) to authenticated;

commit;
