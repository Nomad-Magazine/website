begin;

-- Owner self-serve hide: keep published jsonb (votes/details intact) and exclude from public RPCs.
alter table public.directory_managed_listings
  add column if not exists owner_hidden boolean not null default false;

comment on column public.directory_managed_listings.owner_hidden is
  'Owner hid the listing from the public directory. published jsonb is kept so Show again needs no re-review.';

create index if not exists directory_managed_listings_owner_hidden
  on public.directory_managed_listings (owner_hidden)
  where owner_hidden = true;

-- Hide or restore visibility. Ownership + optimistic concurrency enforced server-side.
create or replace function public.directory_set_listing_hidden(
  p_id uuid,
  p_hidden boolean,
  p_version integer default 0
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if p_hidden then
    update public.directory_managed_listings
    set owner_hidden = true,
        updated_at = now(),
        version = version + 1
    where id = p_id
      and owner_id = auth.uid()
      and version = p_version
      and published is not null
      and owner_hidden = false;
  else
    update public.directory_managed_listings
    set owner_hidden = false,
        updated_at = now(),
        version = version + 1
    where id = p_id
      and owner_id = auth.uid()
      and version = p_version
      and published is not null
      and owner_hidden = true;
  end if;

  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'Listing unavailable, already updated, or not eligible for this action. Reload and try again.';
  end if;
end;
$$;

revoke all on function public.directory_set_listing_hidden(uuid, boolean, integer) from public, anon;
grant execute on function public.directory_set_listing_hidden(uuid, boolean, integer) to authenticated;

-- Public directory: exclude owner-hidden listings (published jsonb may still be set).
create or replace function public.directory_public_listings()
returns table(id text, payload jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(l.legacy_id, l.id::text), l.published
  from public.directory_managed_listings l
  where l.published is not null
    and not l.owner_hidden
  order by l.created_at;
$$;

create or replace function public.directory_public_updates()
returns table(id uuid, listing_id text, listing_title text, payload jsonb, published_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(l.legacy_id, l.id::text), l.published->>'title', p.published, p.published_at
  from public.directory_owner_posts p
  join public.directory_managed_listings l on l.id = p.listing_id
  where p.kind = 'update'
    and p.published is not null
    and l.published is not null
    and not l.owner_hidden
  order by p.published_at desc
  limit 100;
$$;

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
    and l.status = 'approved';
$$;

-- Request-time exclusion from the bundled SmartSuite cache (sf4ad525dd may still be true until CI sync).
create or replace function public.directory_owner_hidden_listing_ids()
returns table(listing_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(l.legacy_id, l.id::text)
  from public.directory_managed_listings l
  where l.owner_hidden;
$$;

revoke all on function public.directory_public_listings(), public.directory_public_updates() from public;
grant execute on function public.directory_public_listings(), public.directory_public_updates() to anon, authenticated;

revoke all on function public.directory_public_active_sponsorships() from public;
grant execute on function public.directory_public_active_sponsorships() to anon, authenticated;

revoke all on function public.directory_owner_hidden_listing_ids() from public;
grant execute on function public.directory_owner_hidden_listing_ids() to anon, authenticated;

commit;
