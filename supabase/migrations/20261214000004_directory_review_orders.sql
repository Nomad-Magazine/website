begin;

create table public.directory_review_orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.directory_managed_listings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  offer text not null check (offer in ('review_bundle', 'review_page')),
  stripe_session_id text not null unique,
  payment_intent text,
  amount integer not null check (amount > 0),
  currency text not null default 'eur',
  status text not null check (status in ('paid', 'awaiting_approval', 'awaiting_spot', 'refunded')),
  featured_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index directory_review_orders_listing on public.directory_review_orders(listing_id);
create index directory_review_orders_user on public.directory_review_orders(user_id);
create index directory_review_orders_status on public.directory_review_orders(status, featured_until);
create unique index directory_review_orders_one_active_per_listing
  on public.directory_review_orders(listing_id)
  where status <> 'refunded';

alter table public.directory_review_orders enable row level security;
revoke all on public.directory_review_orders from anon, authenticated;
grant select on public.directory_review_orders to authenticated;

create policy "Owners and admins read review orders" on public.directory_review_orders
for select to authenticated
using (user_id = (select auth.uid()) or (select public.directory_is_admin()));

-- Sponsored IDs for spotlight: Boost subscriptions + active one-time Featured months from review bundle.
-- Starts from 20261214000001 (owner_hidden) and unions review_bundle Featured placements.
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
    and l.status = 'approved'

  union

  select coalesce(l.legacy_id, l.id::text)
  from public.directory_review_orders o
  join public.directory_managed_listings l on l.id = o.listing_id
  where o.offer = 'review_bundle'
    and o.status = 'paid'
    and o.featured_until is not null
    and o.featured_until > now()
    and l.published is not null
    and not l.owner_hidden
    and l.status = 'approved';
$$;

revoke all on function public.directory_public_active_sponsorships() from public;
grant execute on function public.directory_public_active_sponsorships() to anon, authenticated;

commit;
