-- Conversion Test 5: allow FREE basic submits while Test 4 fee remains on in production.
-- When directory_publish_fee_tiers_enabled() is true, the save gate no longer requires a
-- publish fee before review (free listings). Featured Profile still uses draft +
-- awaiting_publish_fee via the app when the owner chooses the €19 add-on.
--
-- Defaults FALSE so Test 4 is unchanged until you flip this with the app switch.
-- Production flip (after code deploy + 20261229000001 columns migration):
--   1. Set DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled = true
--      and/or DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=true
--   2. Replace this function body to `select true;` (or run an update migration)
-- Rollback to Test 4: set both app switch AND this function back to false.

begin;

create or replace function public.directory_publish_fee_tiers_enabled()
returns boolean
language sql
immutable
parallel safe
as $$
  select false;
$$;

comment on function public.directory_publish_fee_tiers_enabled() is
  'Conversion Test 5: when true, free basic listing submits are allowed even if directory_publish_fee_test_enabled() is true. Mirror TS DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled / DIRECTORY_PUBLISH_FEE_TIERS_ENABLED. Default false preserves Test 4.';

-- Test 4 path unchanged when tiers_enabled is false.
-- Test 5 path: fee test may stay on, but categories do not require a publish fee.
create or replace function public.directory_category_requires_publish_fee(p_category text)
returns boolean
language sql
immutable
parallel safe
as $$
  select public.directory_publish_fee_test_enabled()
    and not public.directory_publish_fee_tiers_enabled()
    and public.directory_category_is_publish_fee_gated_label(p_category);
$$;

revoke all on function public.directory_publish_fee_tiers_enabled() from public, anon;
grant execute on function public.directory_publish_fee_tiers_enabled() to authenticated, service_role;
revoke all on function public.directory_category_requires_publish_fee(text) from public, anon;
grant execute on function public.directory_category_requires_publish_fee(text) to authenticated, service_role;

commit;
