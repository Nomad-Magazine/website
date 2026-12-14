begin;

-- Waitlist for Sponsored Boost spots. Owners opt in when sold out; we email them once when a spot opens.
create table if not exists public.directory_boost_waitlist (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.directory_managed_listings(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  preferred_plan text not null check (preferred_plan in ('monthly', 'yearly')),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (listing_id)
);

create index if not exists directory_boost_waitlist_pending
  on public.directory_boost_waitlist (created_at)
  where notified_at is null;

create index if not exists directory_boost_waitlist_owner
  on public.directory_boost_waitlist (owner_id);

alter table public.directory_boost_waitlist enable row level security;
revoke all on public.directory_boost_waitlist from anon, authenticated;

-- Owners can read their own waitlist rows (console / future UI); inserts go through service role APIs.
grant select on public.directory_boost_waitlist to authenticated;

drop policy if exists "Owners select own boost waitlist" on public.directory_boost_waitlist;
create policy "Owners select own boost waitlist" on public.directory_boost_waitlist
for select to authenticated
using (owner_id = (select auth.uid()));

commit;
