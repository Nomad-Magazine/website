# GA4 custom dimensions for directory add-listing (Conversion Test 5)

Register these **event-scoped** custom dimensions in GA4 Admin → Custom definitions so the parameters below are usable in Explorations and reports. Do not change GA4 property settings from this repo.

| Dimension name | Event parameter | Scope | Notes |
|----------------|-----------------|-------|--------|
| Form variant | `form_variant` | Event | `multi_step` or `single_page` (A/B layout) |
| Step name | `step_name` | Event | Wizard step id (`business`, `featured`, `boost`, …) |
| Step number | `step_number` | Event | 1-based index in the active variant |
| Publish tier | `publish_tier` | Event | `basic` (free) or `featured_profile` |
| Upgrade source | `upgrade_source` | Event | `add_flow_upsell`, `confirmation`, `console`, `email_approval` |
| Fee scope | `fee_scope` | Event | Test 4 only: `all_categories` / `gated_categories` |
| Boost plan | `boost_plan` | Event | `free` / `monthly` / `yearly` (Spotlight) |
| Profile complete | `profile_complete` | Event | `true`/`false` after Featured form save |
| Error type | `error_type` | Event | e.g. `validation_step` |

## Key Test 5 events

- `directory_add_featured_upsell_shown`
- `directory_add_featured_upgrade_clicked` (+ `upgrade_source`)
- `directory_add_featured_declined` (+ `upgrade_source`)
- `directory_add_featured_checkout` (+ `upgrade_source`)
- `directory_add_featured_profile_form_view`
- `directory_add_featured_profile_saved`
- `directory_add_submitted` (free path has no publish fee)

Email upgrade links use query params: `upgrade=featured`, `upgrade_source=email_approval`, plus `utm_source=email`, `utm_medium=approval`, `utm_campaign=featured_profile`.

## Production setup order (Test 5)

Order matters — free submits fail if the app switch is on before the DB gate:

1. Deploy with `DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled = false` (default) — behaves like Test 4 / main.
2. Apply `supabase/migrations/20261229000001_directory_publish_fee_tiers.sql` (Featured columns + tables).
3. Apply `supabase/migrations/20261229000002_directory_publish_fee_tiers_gate.sql` (`directory_publish_fee_tiers_enabled()` defaults **false**).
4. Flip the **DB** switch: replace `directory_publish_fee_tiers_enabled()` body to `select true;` (allows free `p_submit` while Test 4 fee test stays on).
5. Flip the **app** switch: `DIRECTORY_PUBLISH_FEE_CONFIG.tiersEnabled = true` and/or `DIRECTORY_PUBLISH_FEE_TIERS_ENABLED=true`.
6. Optional: `DIRECTORY_FEATURED_PROFILE_PRICE_ID` (€19). Unset → inline `price_data`.

**Rollback to Test 4:** set app switch false **and** `directory_publish_fee_tiers_enabled()` back to `select false;`. With Test 5 off, code must not SELECT `publish_tier`.

**Refund note:** admin reject refunds Featured / publish-fee orders only for **new** (never-published) listings. Post-publish upgrades are not refunded on a later rejection — UI copy says “new listing”.
