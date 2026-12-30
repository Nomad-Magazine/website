-- Expose publish/create timestamps for directory default sort (partners first, then newest).
-- Return type change requires drop + recreate.
drop function if exists public.directory_public_listings();

create function public.directory_public_listings()
returns table(id text, payload jsonb, published_at timestamptz, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(l.legacy_id, l.id::text),
    l.published,
    l.published_at,
    l.created_at
  from public.directory_managed_listings l
  where l.published is not null
    and not l.owner_hidden
  order by l.created_at;
$$;

revoke all on function public.directory_public_listings() from public;
grant execute on function public.directory_public_listings() to anon, authenticated;
