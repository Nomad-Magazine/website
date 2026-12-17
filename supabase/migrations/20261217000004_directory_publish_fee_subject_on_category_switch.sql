-- Settings + launch_at (stamped when fee is first enabled — see 000005).
-- Hardens directory_publish_fee_settings (RLS, no anon/authenticated grants).
-- save_listing is fully replaced in 000005.

begin;

-- launch_at stays null until the fee switch is first turned on (000005 ensure).
create table if not exists public.directory_publish_fee_settings (
  id integer primary key default 1 check (id = 1),
  launch_at timestamptz
);

insert into public.directory_publish_fee_settings (id, launch_at)
values (1, null)
on conflict (id) do nothing;

comment on table public.directory_publish_fee_settings is
  'Publish-fee launch cutoff. launch_at is null until the fee is first enabled; then stamped once. Only SECURITY DEFINER functions may read it.';

alter table public.directory_publish_fee_settings enable row level security;
revoke all on table public.directory_publish_fee_settings from public, anon, authenticated;

create or replace function public.directory_publish_fee_launch_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select launch_at from public.directory_publish_fee_settings where id = 1;
$$;

revoke all on function public.directory_publish_fee_launch_at() from public, anon;
grant execute on function public.directory_publish_fee_launch_at() to authenticated, service_role;

commit;
