begin;

-- Cap listing descriptions at 300 characters (trimmed). Other listing fields keep the
-- existing 4000-character ceiling. Existing longer descriptions stay readable until
-- the owner edits and shortens them before saving.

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
    if length(result->>'description') > 300 then raise exception 'Keep the description under 300 characters'; end if;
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

commit;
