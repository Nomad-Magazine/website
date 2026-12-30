-- Stable "first published / first added" timestamp for directory default sort.
-- published_at remains the latest approval time (used by other features) and is still
-- overwritten on every directory_review listing approval. first_published_at is set once
-- and never bumped by later edit approvals.

alter table public.directory_managed_listings
  add column if not exists first_published_at timestamptz;

comment on column public.directory_managed_listings.first_published_at is
  'First time this managed listing became published. Set once; never updated on later edit approvals. published_at remains latest approval time.';

-- Prefer created_at over current published_at for backfill: published_at is often an edit-approval bump.
update public.directory_managed_listings
set first_published_at = created_at
where published is not null
  and first_published_at is null
  and created_at is not null;

create or replace function public.directory_listings_preserve_first_published()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.first_published_at is not null then
    new.first_published_at := old.first_published_at;
    return new;
  end if;

  if new.published is not null and new.first_published_at is null then
    new.first_published_at := coalesce(new.published_at, new.created_at, now());
  end if;

  return new;
end;
$$;

drop trigger if exists directory_listings_preserve_first_published on public.directory_managed_listings;
create trigger directory_listings_preserve_first_published
  before insert or update on public.directory_managed_listings
  for each row
  execute function public.directory_listings_preserve_first_published();

-- Expose first_published_at for public directory sort (return type change → drop + recreate).
drop function if exists public.directory_public_listings();

create function public.directory_public_listings()
returns table(
  id text,
  payload jsonb,
  published_at timestamptz,
  created_at timestamptz,
  first_published_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(l.legacy_id, l.id::text),
    l.published,
    l.published_at,
    l.created_at,
    l.first_published_at
  from public.directory_managed_listings l
  where l.published is not null
    and not l.owner_hidden
  order by l.created_at;
$$;

revoke all on function public.directory_public_listings() from public;
grant execute on function public.directory_public_listings() to anon, authenticated;
