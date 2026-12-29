-- One-time publish-fee recovery email marker (Bento transactional).
-- Idempotent: at most one recovery email per listing.
-- Stripe/checkout nudges set publish_fee_last_unpaid_at + reason; cron sends after ~1h.

begin;

alter table public.directory_managed_listings
  add column if not exists publish_fee_recovery_emailed_at timestamptz,
  add column if not exists publish_fee_last_unpaid_at timestamptz,
  add column if not exists publish_fee_last_unpaid_reason text;

alter table public.directory_managed_listings
  drop constraint if exists directory_managed_listings_publish_fee_last_unpaid_reason_check;

alter table public.directory_managed_listings
  add constraint directory_managed_listings_publish_fee_last_unpaid_reason_check
  check (
    publish_fee_last_unpaid_reason is null
    or publish_fee_last_unpaid_reason in ('failed', 'expired', 'checkout_started')
  );

comment on column public.directory_managed_listings.publish_fee_recovery_emailed_at is
  'When the automatic unpaid publish-fee recovery email was sent via Bento. Null means not yet emailed.';

comment on column public.directory_managed_listings.publish_fee_last_unpaid_at is
  'Latest unpaid nudge (Stripe failure/expiry or Checkout start). Cron waits ~1h from max(created_at, this) before emailing.';

comment on column public.directory_managed_listings.publish_fee_last_unpaid_reason is
  'Why the unpaid nudge happened: failed (Stripe payment failed), expired (Checkout expired), or checkout_started (buyer opened Checkout again).';

create index if not exists directory_managed_listings_publish_fee_recovery_pending
  on public.directory_managed_listings (created_at desc)
  where status = 'draft'
    and awaiting_publish_fee = true
    and publish_fee_recovery_emailed_at is null;

commit;
