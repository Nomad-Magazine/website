begin;

-- One-time Verified 2027 post-confirm upsell (€39).
-- Active paid rows grant a public badge + 6 months of priority placement
-- below Sponsored/Featured and above unverified/stale listings.

create table public.directory_verified_orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.directory_managed_listings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_session_id text not null unique,
  payment_intent text,
  amount integer not null check (amount > 0),
  currency text not null default 'eur',
  status text not null check (status in ('paid', 'refunded', 'lapsed')),
  verified_until timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index directory_verified_orders_listing on public.directory_verified_orders(listing_id);
create index directory_verified_orders_user on public.directory_verified_orders(user_id);
create index directory_verified_orders_active
  on public.directory_verified_orders(listing_id, verified_until)
  where status = 'paid';

-- At most one paid Verified order per listing (expired rows are marked lapsed before repurchase).
create unique index directory_verified_orders_one_active_per_listing
  on public.directory_verified_orders(listing_id)
  where status = 'paid';

alter table public.directory_verified_orders enable row level security;
revoke all on public.directory_verified_orders from anon, authenticated;
grant select on public.directory_verified_orders to authenticated;

create policy "Owners and admins read verified orders" on public.directory_verified_orders
for select to authenticated
using (user_id = (select auth.uid()) or (select public.directory_is_admin()));

-- Public IDs for active Verified placements (legacy_id when present, else managed uuid text).
create or replace function public.directory_public_active_verified()
returns table(listing_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(l.legacy_id, l.id::text)
  from public.directory_verified_orders o
  join public.directory_managed_listings l on l.id = o.listing_id
  where o.status = 'paid'
    and o.verified_until > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved';
$$;

revoke all on function public.directory_public_active_verified() from public;
grant execute on function public.directory_public_active_verified() to anon, authenticated;

comment on table public.directory_verified_orders is
  'One-time Verified 2027 purchases (€39). Active paid rows show a Verified badge and get priority sort for verified_until.';

comment on function public.directory_public_active_verified() is
  'Public listing ids (legacy or managed) with an active Verified 2027 placement.';

commit;
