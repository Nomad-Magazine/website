-- Site testimonials: public submissions moderated in /console/admin/testimonials/
begin;

create table if not exists public.site_testimonials (
  id uuid primary key default gen_random_uuid(),
  author_name text not null,
  author_role text not null default '',
  company_name text not null default '',
  author_url text not null default '',
  quote text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  submitter_ip_hash text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint site_testimonials_author_name_len check (char_length(btrim(author_name)) between 2 and 120),
  constraint site_testimonials_author_role_len check (char_length(author_role) <= 160),
  constraint site_testimonials_company_name_len check (char_length(company_name) <= 160),
  constraint site_testimonials_author_url_len check (char_length(author_url) <= 500),
  constraint site_testimonials_quote_len check (char_length(btrim(quote)) between 40 and 2000)
);

create index if not exists site_testimonials_status_created_idx
  on public.site_testimonials (status, created_at desc);

create index if not exists site_testimonials_ip_created_idx
  on public.site_testimonials (submitter_ip_hash, created_at desc)
  where submitter_ip_hash is not null;

alter table public.site_testimonials enable row level security;

revoke all on public.site_testimonials from public, anon, authenticated;
grant select, update, delete on public.site_testimonials to authenticated;
grant select, insert, update, delete on public.site_testimonials to service_role;

-- Admins can read every row for moderation.
create policy site_testimonials_admin_select on public.site_testimonials
  for select to authenticated
  using ((select public.directory_is_admin()));

-- Admins can approve / reject / edit / unpublish.
create policy site_testimonials_admin_update on public.site_testimonials
  for update to authenticated
  using ((select public.directory_is_admin()))
  with check ((select public.directory_is_admin()));

-- Admins can hard-delete spam or withdrawn quotes.
create policy site_testimonials_admin_delete on public.site_testimonials
  for delete to authenticated
  using ((select public.directory_is_admin()));

-- Public may only see approved testimonials (no IP hash / reviewer metadata).
create or replace function public.site_testimonials_approved()
returns table (
  id uuid,
  author_name text,
  author_role text,
  company_name text,
  author_url text,
  quote text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id,
    t.author_name,
    t.author_role,
    t.company_name,
    t.author_url,
    t.quote,
    t.created_at
  from public.site_testimonials t
  where t.status = 'approved'
  order by t.created_at desc
  limit 100;
$$;

revoke all on function public.site_testimonials_approved() from public, anon, authenticated;
grant execute on function public.site_testimonials_approved() to anon, authenticated, service_role;

comment on table public.site_testimonials is
  'Reader testimonials submitted on /add-testimonials/. Inserts via service role API; public reads approved rows only through site_testimonials_approved().';

commit;
