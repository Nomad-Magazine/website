-- Optional owner-uploaded website screenshot on directory listings (payload.screenshot).
-- Stored as storage://…/*.webp in the directory-owner-logos bucket (same as logos).
-- Empty = use automatic CI capture; unchanged stored values bypass format re-validation.
-- New values must be storage:// WebP uploads; non-storage values are never rendered publicly.
-- DO NOT apply to production from this agent — ship via PR / normal migrate process.
--
-- Apply (after merge, with explicit confirmation):
--   bunx supabase db push
-- Then regenerate types if needed:
--   bunx supabase gen types typescript --project-id kmsroigetiipulnosooy > src/types/supabase.ts

begin;

create or replace function public.directory_clean_payload(p_kind text, p_payload jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare result jsonb := '{}'::jsonb; field text; fields text[]; value text; invite_type text;
begin
  if jsonb_typeof(p_payload) <> 'object' or p_payload is null then raise exception 'Invalid form data'; end if;
  fields := case p_kind
    when 'listing' then array['title','description','website','category','location','special_offer','image','screenshot']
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
    -- New/changed logos must already be WebP (client converts) on https, /images, or storage:// paths we write.
    -- Legacy non-WebP URLs are only kept via directory_save_listing's unchanged-image bypass.
    if result->>'image' <> '' and result->>'image' !~ '^(https://[a-zA-Z0-9][^[:space:]]+\.webp|/images/[a-zA-Z0-9/_-]+\.webp|storage://[a-zA-Z0-9/_-]+\.webp)$' then
      raise exception 'Enter a valid logo image (PNG, JPG or WebP).';
    end if;
    -- New/changed screenshots must be WebP files uploaded to our own storage (storage://<owner>/<uuid>.webp).
    -- External https or /images paths are rejected so public cards never load third-party images.
    -- Unchanged stored values are only kept via directory_save_listing's unchanged-screenshot bypass.
    if result->>'screenshot' <> '' and result->>'screenshot' !~ '^storage://[a-zA-Z0-9/_-]+\.webp$' then
      raise exception 'Enter a valid website screenshot (PNG, JPG or WebP).';
    end if;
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

create or replace function public.directory_save_listing(
  p_id uuid,
  p_payload jsonb,
  p_submit boolean default false,
  p_version integer default 0,
  p_contact_first_name text default '',
  p_contact_last_name text default '',
  p_newsletter_opt_in boolean default false,
  p_boost_plan text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
  clean jsonb;
  payload_for_clean jsonb := p_payload;
  preserve_image text := null;
  preserve_screenshot text := null;
  incoming_image text := trim(coalesce(p_payload->>'image', ''));
  incoming_screenshot text := trim(coalesce(p_payload->>'screenshot', ''));
  prev_draft_image text := '';
  prev_published_image text := '';
  prev_draft_screenshot text := '';
  prev_published_screenshot text := '';
  plan text := nullif(btrim(lower(coalesce(p_boost_plan, ''))), '');
  category text;
  subject boolean := false;
  grandfathered boolean := false;
  satisfied boolean := false;
  needs_fee boolean := false;
  next_status text;
  next_awaiting boolean := false;
  row_published boolean := false;
  row_created_at timestamptz;
  stored_category text;
  fee_on boolean := public.directory_publish_fee_test_enabled();
  launch_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if plan is not null and plan not in ('free', 'monthly', 'yearly') then
    raise exception 'Invalid boost plan.';
  end if;

  -- Unchanged existing logos / screenshots must never be re-validated or block saving.
  if p_id is not null and (incoming_image <> '' or incoming_screenshot <> '') then
    select
      coalesce(draft->>'image', ''),
      coalesce(published->>'image', ''),
      coalesce(draft->>'screenshot', ''),
      coalesce(published->>'screenshot', '')
      into prev_draft_image, prev_published_image, prev_draft_screenshot, prev_published_screenshot
    from public.directory_managed_listings
    where id = p_id and owner_id = auth.uid();
    if found then
      if incoming_image <> '' and (incoming_image = prev_draft_image or incoming_image = prev_published_image) then
        payload_for_clean := payload_for_clean || jsonb_build_object('image', '');
        preserve_image := incoming_image;
      end if;
      if incoming_screenshot <> '' and (incoming_screenshot = prev_draft_screenshot or incoming_screenshot = prev_published_screenshot) then
        payload_for_clean := payload_for_clean || jsonb_build_object('screenshot', '');
        preserve_screenshot := incoming_screenshot;
      end if;
    end if;
  end if;

  clean := public.directory_clean_payload('listing', payload_for_clean);
  if preserve_image is not null then
    clean := clean || jsonb_build_object('image', preserve_image);
  end if;
  if preserve_screenshot is not null then
    clean := clean || jsonb_build_object('screenshot', preserve_screenshot);
  end if;

  category := nullif(btrim(coalesce(clean->>'category', '')), '');
  if clean->>'image' like 'storage://%' and not exists(
    select 1 from storage.objects where bucket_id='directory-owner-logos' and name=substring(clean->>'image' from 11)
      and (storage.foldername(name))[1]=auth.uid()::text
  ) then raise exception 'Logo unavailable'; end if;
  if clean->>'screenshot' like 'storage://%' and not exists(
    select 1 from storage.objects where bucket_id='directory-owner-logos' and name=substring(clean->>'screenshot' from 11)
      and (storage.foldername(name))[1]=auth.uid()::text
  ) then raise exception 'Screenshot unavailable'; end if;
  -- A non-storage screenshot can only survive through the unchanged bypass above (legacy value);
  -- the site never renders non-storage screenshots, so it cannot point public cards at external URLs.
  if clean->>'screenshot' <> '' and clean->>'screenshot' not like 'storage://%' and clean->>'screenshot' is distinct from preserve_screenshot then
    raise exception 'Screenshot unavailable';
  end if;

  -- Stamp launch + grandfather existing rows the first time the fee is on.
  launch_at := public.directory_publish_fee_ensure_launch_at();

  if p_id is null then
    if (select count(*) from public.directory_managed_listings where owner_id = auth.uid()) >= 25 then
      raise exception 'Listing limit reached. Contact support.';
    end if;
    subject := public.directory_category_requires_publish_fee(category);
    -- Submitted while the fee is off → forever exempt from becoming a subject.
    grandfathered := p_submit and not fee_on;
    needs_fee := subject;
    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;
    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and not p_submit;
    insert into public.directory_managed_listings(
      owner_id, draft, status, contact_first_name, contact_last_name, newsletter_opt_in,
      boost_plan, awaiting_publish_fee, publish_fee_subject, publish_fee_grandfathered
    )
    values(
      auth.uid(),
      clean,
      next_status,
      trim(coalesce(p_contact_first_name, '')),
      trim(coalesce(p_contact_last_name, '')),
      coalesce(p_newsletter_opt_in, false),
      coalesce(plan, 'free'),
      next_awaiting,
      subject,
      grandfathered
    )
    returning id into result;
  else
    select
      publish_fee_subject,
      publish_fee_grandfathered,
      (published is not null),
      created_at,
      nullif(btrim(coalesce(
        draft->>'category',
        published->>'category',
        ''
      )), '')
    into subject, grandfathered, row_published, row_created_at, stored_category
    from public.directory_managed_listings
    where id = p_id and owner_id = auth.uid();
    if not found then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;

    -- Re-read grandfathered after ensure_launch_at may have flipped existing rows.
    select publish_fee_grandfathered into grandfathered
    from public.directory_managed_listings
    where id = p_id and owner_id = auth.uid();

    if p_submit and not fee_on then
      grandfathered := true;
    end if;

    -- Post-enable: unpublished listing whose stored category was free, moving into gated → subject.
    -- Exempt: grandfathered, already subject, published/legacy, created before launch_at,
    -- or already submitted in a gated category (stored label is gated).
    if (not subject)
      and (not grandfathered)
      and public.directory_category_requires_publish_fee(category)
      and not row_published
      and not public.directory_category_is_publish_fee_gated_label(stored_category)
      and row_created_at is not null
      and launch_at is not null
      and row_created_at >= launch_at
    then
      subject := true;
    end if;

    satisfied := public.directory_listing_has_satisfied_publish_fee(p_id);
    needs_fee := subject
      and public.directory_category_requires_publish_fee(category)
      and not satisfied;

    if p_submit and needs_fee then
      raise exception 'Publish fee required for this category before review.';
    end if;

    next_status := case when p_submit then 'pending' else 'draft' end;
    next_awaiting := needs_fee and next_status = 'draft';

    update public.directory_managed_listings set
      draft=clean,
      status=next_status,
      version=version+1,
      review_notes='',
      updated_at=now(),
      contact_first_name=coalesce(nullif(trim(p_contact_first_name), ''), contact_first_name),
      contact_last_name=coalesce(nullif(trim(p_contact_last_name), ''), contact_last_name),
      newsletter_opt_in=coalesce(p_newsletter_opt_in, newsletter_opt_in),
      boost_plan=coalesce(plan, boost_plan),
      awaiting_publish_fee=next_awaiting,
      publish_fee_subject=subject,
      publish_fee_grandfathered=grandfathered
    where id=p_id and owner_id=auth.uid() and version=p_version
    returning id into result;
    if result is null then
      raise exception 'Listing unavailable or changed in another tab. Reload and try again.';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) from public, anon;
grant execute on function public.directory_save_listing(uuid, jsonb, boolean, integer, text, text, boolean, text) to authenticated, service_role;

commit;
