begin;

create table if not exists public.directory_owner_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid references public.directory_managed_listings(id) on delete set null,
  type text not null,
  title text not null,
  body text not null default '',
  link text not null default '/console/',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists directory_owner_notifications_user_created
  on public.directory_owner_notifications (user_id, created_at desc);

create index if not exists directory_owner_notifications_user_unread
  on public.directory_owner_notifications (user_id)
  where read_at is null;

alter table public.directory_owner_notifications enable row level security;
revoke all on public.directory_owner_notifications from anon, authenticated;
grant select on public.directory_owner_notifications to authenticated;
grant update (read_at) on public.directory_owner_notifications to authenticated;

drop policy if exists "Owners select own notifications" on public.directory_owner_notifications;
create policy "Owners select own notifications" on public.directory_owner_notifications
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Owners update own notifications" on public.directory_owner_notifications;
create policy "Owners update own notifications" on public.directory_owner_notifications
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create or replace function public.directory_owner_notifications_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.listing_id is distinct from old.listing_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.link is distinct from old.link
    or new.created_at is distinct from old.created_at
  then
    raise exception 'directory_owner_notifications: only read_at may be updated';
  end if;
  return new;
end;
$$;

drop trigger if exists directory_owner_notifications_guard_update on public.directory_owner_notifications;
create trigger directory_owner_notifications_guard_update
before update on public.directory_owner_notifications
for each row
execute function public.directory_owner_notifications_guard_update();

commit;
