begin;

-- Console-only partnership feed for Nomad Directory members (barter + affiliate invites).
-- Extends existing clean/save/review RPCs; never revokes prior grants.
-- Not a public board: feed is authenticated members only via directory_member_partnerships().

alter table public.directory_owner_posts
  drop constraint if exists directory_owner_posts_kind_check;

alter table public.directory_owner_posts
  add constraint directory_owner_posts_kind_check
  check (kind in ('update', 'affiliate', 'partnership'));

comment on table public.directory_owner_posts is
  'Owner posts: public updates, private affiliate programmes, and member-only partnership invites (barter/affiliate) after admin approval.';

-- Reject contact channels in partnership copy (intros carry contact privately).
create or replace function public.directory_partnership_rejects_contact(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    p_value ~* '[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}'
    or p_value ~* '(telegram|t\.me/|whatsapp|wa\.me/|@[a-z0-9_]{3,})'
    or p_value ~ '(\+?[0-9][\d\s().\-]{6,}[0-9])';
$$;

revoke all on function public.directory_partnership_rejects_contact(text) from public, anon, authenticated;

create or replace function public.directory_clean_payload(p_kind text, p_payload jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare result jsonb := '{}'::jsonb; field text; fields text[]; value text; invite_type text;
begin
  if jsonb_typeof(p_payload) <> 'object' or p_payload is null then raise exception 'Invalid form data'; end if;
  fields := case p_kind
    when 'listing' then array['title','description','website','category','location','special_offer','image']
    when 'update' then array['title','body','url']
    when 'affiliate' then array['program_url','network','commission','cookie_window','countries','terms','contact_email']
    when 'partnership' then array['type','headline','offer','looking_for','commission','url']
    else null end;
  if fields is null then raise exception 'Invalid submission type'; end if;
  foreach field in array fields loop
    if p_payload ? field and jsonb_typeof(p_payload->field) <> 'string' then raise exception 'Invalid field: %', field; end if;
    value := trim(coalesce(p_payload->>field, ''));
    if length(value) > 4000 then raise exception 'Field too long: %', field; end if;
    result := result || jsonb_build_object(field, value);
  end loop;
  if p_kind in ('listing','update') and (length(result->>'title') < 2 or length(result->>'title') > 120) then raise exception 'Title must be 2–120 characters'; end if;
  if p_kind = 'listing' then
    if length(result->>'category') < 2 then raise exception 'Choose a category'; end if;
    if result->>'website' !~ '^https://[a-zA-Z0-9][^[:space:]]+$' then raise exception 'Enter a valid HTTPS website URL'; end if;
    if result->>'image' <> '' and result->>'image' !~ '^(https://[a-zA-Z0-9][^[:space:]]+|/images/[a-zA-Z0-9/_-]+|storage://[a-f0-9/-]+)\.webp$' then raise exception 'Logo must be a WebP image'; end if;
  elsif p_kind = 'update' then
    if length(result->>'body') < 20 then raise exception 'Update must be at least 20 characters'; end if;
    if result->>'url' <> '' and result->>'url' !~ '^https://[a-zA-Z0-9][^[:space:]]+$' then raise exception 'Use an HTTPS link'; end if;
  elsif p_kind = 'affiliate' then
    if result->>'program_url' !~ '^https://[a-zA-Z0-9][^[:space:]]+$' then raise exception 'Enter the HTTPS affiliate programme URL'; end if;
    if length(result->>'commission') < 2 or length(result->>'terms') < 20 then raise exception 'Provide commission details and programme terms'; end if;
    if result->>'contact_email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Provide a contact email'; end if;
  else
    invite_type := result->>'type';
    if invite_type not in ('barter', 'affiliate') then raise exception 'Choose barter or affiliate'; end if;
    if length(result->>'headline') < 10 or length(result->>'headline') > 90 then raise exception 'Headline must be 10–90 characters'; end if;
    if length(result->>'offer') < 20 or length(result->>'offer') > 600 then raise exception 'Offer must be 20–600 characters'; end if;
    if public.directory_partnership_rejects_contact(result->>'headline')
      or public.directory_partnership_rejects_contact(result->>'offer') then
      raise exception 'Leave contact details out of the post. Replies come through the intro form.';
    end if;
    if invite_type = 'barter' then
      if length(result->>'looking_for') < 20 or length(result->>'looking_for') > 400 then
        raise exception 'Say what you are looking for (20–400 characters)';
      end if;
      if public.directory_partnership_rejects_contact(result->>'looking_for') then
        raise exception 'Leave contact details out of the post. Replies come through the intro form.';
      end if;
      result := result || jsonb_build_object('commission', '');
    else
      if length(result->>'commission') < 2 or length(result->>'commission') > 120 then
        raise exception 'Commission must be 2–120 characters';
      end if;
      result := result || jsonb_build_object('looking_for', '');
    end if;
    if result->>'url' <> '' and result->>'url' !~ '^https://[a-zA-Z0-9][^[:space:]]+$' then
      raise exception 'Use an HTTPS link';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.directory_clean_payload(text, jsonb) from public, anon, authenticated;

-- Member = owns at least one published listing; admins always count as members.
create or replace function public.directory_is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.directory_is_admin()
    or (
      auth.uid() is not null
      and exists (
        select 1
        from public.directory_managed_listings
        where owner_id = auth.uid()
          and published is not null
      )
    );
$$;

revoke all on function public.directory_is_member() from public, anon;
grant execute on function public.directory_is_member() to authenticated;

create or replace function public.directory_save_post(
  p_id uuid,
  p_listing_id uuid,
  p_kind text,
  p_payload jsonb,
  p_submit boolean default false,
  p_version integer default 0
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result uuid;
  clean jsonb;
  live_count integer;
  invite_type text;
begin
  if auth.uid() is null
    or not exists (
      select 1 from public.directory_managed_listings
      where id = p_listing_id and owner_id = auth.uid()
    ) then
    raise exception 'Listing unavailable';
  end if;
  if p_kind not in ('update', 'affiliate', 'partnership') then raise exception 'Invalid submission type'; end if;

  -- Partnership invites are for Nomad Directory members (published listing) only; admins exempt.
  if p_kind = 'partnership' and not public.directory_is_admin() then
    if not exists (
      select 1
      from public.directory_managed_listings
      where owner_id = auth.uid()
        and published is not null
    ) then
      raise exception 'Partnership invites are for Nomad Directory members. Publish a listing first.';
    end if;
  end if;

  clean := public.directory_clean_payload(p_kind, p_payload);

  if p_kind = 'partnership' and p_submit then
    invite_type := clean->>'type';
    select count(*) into live_count
    from public.directory_owner_posts p
    where p.listing_id = p_listing_id
      and p.kind = 'partnership'
      and (p_id is null or p.id <> p_id)
      and (
        p.status = 'pending'
        or (
          p.status = 'approved'
          and p.published_at is not null
          and p.published_at > now() - interval '90 days'
        )
      )
      and coalesce(
        case when p.status = 'approved' then p.published->>'type' else p.draft->>'type' end,
        p.draft->>'type'
      ) = invite_type;
    if live_count > 0 then
      raise exception 'You already have a live % partnership invite for this listing. Withdraw or wait for it to expire first.', invite_type;
    end if;
  end if;

  if p_id is null then
    if (
      select count(*)
      from public.directory_owner_posts
      where owner_id = auth.uid() and created_at > now() - interval '1 day'
    ) >= 20 then
      raise exception 'Daily submission limit reached';
    end if;
    insert into public.directory_owner_posts(owner_id, listing_id, kind, draft, status)
    values (
      auth.uid(),
      p_listing_id,
      p_kind,
      clean,
      case when p_submit then 'pending' else 'draft' end
    )
    returning id into result;
  else
    update public.directory_owner_posts
    set draft = clean,
        status = case when p_submit then 'pending' else 'draft' end,
        version = version + 1,
        review_notes = '',
        updated_at = now()
    where id = p_id
      and owner_id = auth.uid()
      and listing_id = p_listing_id
      and kind = p_kind
      and version = p_version
    returning id into result;
    if result is null then
      raise exception 'Submission unavailable or changed in another tab. Reload and try again.';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.directory_save_post(uuid, uuid, text, jsonb, boolean, integer) from public, anon;
grant execute on function public.directory_save_post(uuid, uuid, text, jsonb, boolean, integer) to authenticated;

create or replace function public.directory_review(
  p_kind text,
  p_id uuid,
  p_approve boolean,
  p_notes text,
  p_version integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.directory_is_admin() then raise exception 'Reviewer access required'; end if;
  if length(p_notes) > 2000 then raise exception 'Review note too long'; end if;
  if p_kind = 'listing' then
    update public.directory_managed_listings
    set status = case when p_approve then 'approved' else 'rejected' end,
        published = case when p_approve then draft else published end,
        published_at = case when p_approve then now() else published_at end,
        review_notes = p_notes,
        updated_at = now(),
        version = version + 1
    where id = p_id and status = 'pending' and version = p_version;
  elsif p_kind in ('update', 'affiliate', 'partnership') then
    if p_approve and p_kind in ('update', 'partnership') and not exists (
      select 1
      from public.directory_owner_posts p
      join public.directory_managed_listings l on l.id = p.listing_id
      where p.id = p_id and l.published is not null
    ) then
      raise exception 'Approve the listing before publishing its %',
        case when p_kind = 'partnership' then 'partnership invite' else 'updates' end;
    end if;
    update public.directory_owner_posts
    set status = case when p_approve then 'approved' else 'rejected' end,
        published = case
          when p_approve and kind in ('update', 'partnership') then draft
          else published
        end,
        published_at = case when p_approve then now() else published_at end,
        review_notes = p_notes,
        updated_at = now(),
        version = version + 1
    where id = p_id and kind = p_kind and status = 'pending' and version = p_version;
  else
    raise exception 'Invalid review type';
  end if;
  if not found then
    raise exception 'Submission already reviewed or changed. Reload the review queue.';
  end if;
end;
$$;

revoke all on function public.directory_review(text, uuid, boolean, text, integer) from public, anon;
grant execute on function public.directory_review(text, uuid, boolean, text, integer) to authenticated;

-- Member feed: approved, unexpired partnership posts. Empty for non-members. No anon access.
create or replace function public.directory_member_partnerships()
returns table(
  id uuid,
  listing_id text,
  listing_title text,
  category text,
  image text,
  payload jsonb,
  published_at timestamptz,
  expires_at timestamptz,
  is_own boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    coalesce(l.legacy_id, l.id::text),
    l.published->>'title',
    coalesce(l.published->>'category', ''),
    coalesce(l.published->>'image', ''),
    p.published,
    p.published_at,
    p.published_at + interval '90 days',
    p.owner_id = auth.uid()
  from public.directory_owner_posts p
  join public.directory_managed_listings l on l.id = p.listing_id
  where public.directory_is_member()
    and p.kind = 'partnership'
    and p.status = 'approved'
    and p.published is not null
    and p.published_at is not null
    and p.published_at > now() - interval '90 days'
    and l.published is not null
    and not l.owner_hidden
  order by p.published_at desc
  limit 200;
$$;

revoke all on function public.directory_member_partnerships() from public, anon;
grant execute on function public.directory_member_partnerships() to authenticated;

create table if not exists public.directory_partnership_intros (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.directory_owner_posts(id) on delete cascade,
  requester_name text not null,
  requester_email text not null,
  requester_company text not null default '',
  message text not null,
  ip_hash text not null,
  created_at timestamptz not null default now(),
  constraint directory_partnership_intros_name_len check (char_length(requester_name) between 2 and 120),
  constraint directory_partnership_intros_email_len check (char_length(requester_email) between 3 and 254),
  constraint directory_partnership_intros_company_len check (char_length(requester_company) <= 200),
  constraint directory_partnership_intros_message_len check (char_length(message) between 20 and 1000)
);

-- Optional: bind intros to the signed-in member who requested them.
alter table public.directory_partnership_intros
  add column if not exists requester_user_id uuid references auth.users(id) on delete set null;

create index if not exists directory_partnership_intros_post
  on public.directory_partnership_intros(post_id, created_at desc);
create index if not exists directory_partnership_intros_ip_day
  on public.directory_partnership_intros(ip_hash, created_at desc);
create index if not exists directory_partnership_intros_email_post
  on public.directory_partnership_intros(lower(requester_email), post_id);
create index if not exists directory_partnership_intros_user_day
  on public.directory_partnership_intros(requester_user_id, created_at desc);

alter table public.directory_partnership_intros enable row level security;
revoke all on public.directory_partnership_intros from anon, authenticated;
grant select on public.directory_partnership_intros to authenticated;

drop policy if exists "Owners and admins read partnership intros" on public.directory_partnership_intros;
create policy "Owners and admins read partnership intros"
  on public.directory_partnership_intros
  for select
  to authenticated
  using (
    (select public.directory_is_admin())
    or exists (
      select 1
      from public.directory_owner_posts p
      where p.id = post_id and p.owner_id = (select auth.uid())
    )
  );

-- service_role needs full access for the Worker intro API (insert + cap checks).
grant select, insert on public.directory_partnership_intros to service_role;

comment on table public.directory_partnership_intros is
  'Private intro requests for member partnership invites. Insert via service role only; owners/admins may select.';

-- Per-member "last seen" cursor for unread partnership feed badges.
create table if not exists public.directory_partnership_reads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.directory_partnership_reads enable row level security;
revoke all on public.directory_partnership_reads from anon, authenticated;
grant select on public.directory_partnership_reads to authenticated;
grant select, insert, update on public.directory_partnership_reads to service_role;

drop policy if exists "Members read own partnership cursor" on public.directory_partnership_reads;
create policy "Members read own partnership cursor"
  on public.directory_partnership_reads
  for select
  to authenticated
  using (user_id = (select auth.uid()));

comment on table public.directory_partnership_reads is
  'Per-member last-seen timestamp for the console partnership feed unread badge.';

create or replace function public.directory_partnership_unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.directory_is_member() then 0
    else (
      select count(*)::integer
      from public.directory_owner_posts p
      join public.directory_managed_listings l on l.id = p.listing_id
      left join public.directory_partnership_reads r
        on r.user_id = auth.uid()
      where p.kind = 'partnership'
        and p.status = 'approved'
        and p.published is not null
        and p.published_at is not null
        and p.published_at > now() - interval '90 days'
        and l.published is not null
        and not l.owner_hidden
        and p.owner_id <> auth.uid()
        and (r.last_seen_at is null or p.published_at > r.last_seen_at)
    )
  end;
$$;

revoke all on function public.directory_partnership_unread_count() from public, anon;
grant execute on function public.directory_partnership_unread_count() to authenticated;

create or replace function public.directory_partnership_mark_seen()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.directory_is_member() then
    return;
  end if;
  insert into public.directory_partnership_reads(user_id, last_seen_at)
  values (auth.uid(), now())
  on conflict (user_id) do update
    set last_seen_at = excluded.last_seen_at;
end;
$$;

revoke all on function public.directory_partnership_mark_seen() from public, anon;
grant execute on function public.directory_partnership_mark_seen() to authenticated;

commit;
