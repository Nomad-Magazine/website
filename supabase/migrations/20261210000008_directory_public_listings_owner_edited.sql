begin;

-- Fix List #47: let the site tell claimed-but-unedited listings apart from owner-approved edits.
-- A claim copies the SmartSuite listing with published_at = created_at (same transaction);
-- an admin approval later sets published_at to the approval time.
drop function if exists public.directory_public_listings();
create function public.directory_public_listings() returns table(id text, payload jsonb, owner_edited boolean)
language sql stable security definer set search_path = '' as $$
  select
    coalesce(l.legacy_id, l.id::text),
    l.published,
    (l.legacy_id is null or l.published_at is distinct from l.created_at)
  from public.directory_managed_listings l
  where l.published is not null
  order by l.created_at;
$$;
revoke all on function public.directory_public_listings() from public;
grant execute on function public.directory_public_listings() to anon, authenticated;

commit;
