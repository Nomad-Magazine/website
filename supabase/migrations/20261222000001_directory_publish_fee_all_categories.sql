-- Conversion Test 4: expand publish fee to ALL directory categories for new submissions.
-- Roll back after ~7 days: set directory_publish_fee_all_categories() to return false
-- (mirrors TS DIRECTORY_PUBLISH_FEE_CONFIG.allCategories / PUBLISH_FEE_ALL_CATEGORIES).
-- Original crowded set preserved: eSim, TravelTech, Software, App.

begin;

-- One-line SQL toggle mirroring TS allCategories (default true for Test 4).
create or replace function public.directory_publish_fee_all_categories()
returns boolean
language sql
immutable
parallel safe
as $$
  select true;
$$;

comment on function public.directory_publish_fee_all_categories() is
  'Conversion Test 4: when true, every non-empty category requires the publish fee. Set false to restore eSim/TravelTech/Software/App only.';

create or replace function public.directory_category_is_publish_fee_gated_label(p_category text)
returns boolean
language sql
immutable
parallel safe
as $$
  select case
    when nullif(btrim(coalesce(p_category, '')), '') is null then false
    when public.directory_publish_fee_all_categories() then true
    -- Original Test 1 crowded set (rollback target):
    else nullif(btrim(coalesce(p_category, '')), '') in ('eSim', 'TravelTech', 'Software', 'App')
  end;
$$;

revoke all on function public.directory_publish_fee_all_categories() from public, anon;
grant execute on function public.directory_publish_fee_all_categories() to authenticated, service_role;
revoke all on function public.directory_category_is_publish_fee_gated_label(text) from public, anon;
grant execute on function public.directory_category_is_publish_fee_gated_label(text) to authenticated, service_role;

commit;
