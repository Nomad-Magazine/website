-- Test 1: one-time publish fee for new listings in crowded categories.
-- Unpaid gated submissions stay draft (awaiting_publish_fee) and never enter the admin pending queue.

begin;

alter table public.directory_managed_listings
  add column if not exists awaiting_publish_fee boolean not null default false;

comment on column public.directory_managed_listings.awaiting_publish_fee is
  'True when a new gated-category listing was saved as draft and still needs the one-time publish fee before pending review.';

create table if not exists public.directory_publish_fee_orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.directory_managed_listings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_session_id text not null unique,
  payment_intent text,
  amount integer not null check (amount > 0),
  currency text not null default 'eur',
  category text not null,
  status text not null check (status in ('paid', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists directory_publish_fee_orders_listing
  on public.directory_publish_fee_orders(listing_id);
create index if not exists directory_publish_fee_orders_user
  on public.directory_publish_fee_orders(user_id);
create index if not exists directory_publish_fee_orders_status
  on public.directory_publish_fee_orders(status);

-- At most one paid (non-refunded) publish fee per listing.
create unique index if not exists directory_publish_fee_orders_one_paid_per_listing
  on public.directory_publish_fee_orders(listing_id)
  where status = 'paid';

alter table public.directory_publish_fee_orders enable row level security;
revoke all on public.directory_publish_fee_orders from anon, authenticated;
grant select on public.directory_publish_fee_orders to authenticated;

create policy "Owners and admins read publish fee orders" on public.directory_publish_fee_orders
for select to authenticated
using (user_id = (select auth.uid()) or (select public.directory_is_admin()));

commit;
